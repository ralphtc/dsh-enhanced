// Every Chat conversation works in its own folder, <DSH_HOME>/chat/<session id>,
// and DSH's workspace-write sandbox confines its commands and file edits to it.
// Anything outside goes through DSH's normal approval question. Independent tools
// can still save results or interact with external services.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { dshHomePath } from "@deepseek-ai/dsh-home-paths";

export const CHAT_TITLE = "Chat";
const MOVE = "workspace-root/change";
const KNOB_EVENTS = new Set(["sandbox/mode", "approval/policy", "permission/preset", MOVE]);

export const CHAT_INSTRUCTIONS = `# Chat

Use Chat for questions and discussion. This conversation has its own folder, the current working directory. Save files there: copies of attachments, scripts, results for the user to download. The rest of the computer is read-only; a command that has to change something outside asks the user first. Keep files that later steps need in this folder, because temporary folders may last for one command only. For work on a project, suggest a Work conversation.

(This file is yours to edit and applies to every chat. DSH Enhanced creates it only when it is missing.)
`;

// Earlier default texts, by hash: a file nobody edited follows the current text.
const OLD_INSTRUCTIONS = new Set(["2a2f278c7fc730cc07391973776d478d2947ff8db3d211d366c2050cc908f1d2"]);

/** The Chat folder, created with its instructions file when missing. */
export function ensureChatHome(home = dshHomePath("chat")) {
	mkdirSync(home, { recursive: true, mode: 0o700 });
	const instructions = join(home, "AGENTS.md");
	try {
		writeFileSync(instructions, CHAT_INSTRUCTIONS, { mode: 0o600, flag: "wx" });
	} catch (error) {
		if (error.code !== "EEXIST") throw error;
		if (lstatSync(instructions).isFile() && OLD_INSTRUCTIONS.has(createHash("sha256").update(readFileSync(instructions)).digest("hex")))
			writeFileSync(instructions, CHAT_INSTRUCTIONS);
	}
	return realpathSync(home);
}

/** Whether a path is the Chat folder or inside it, by its spelling and its canonical form. */
export function chatPathTest(home) {
	const roots = [...new Set([resolve(home), safeRealpath(home)])];
	const inside = path => roots.some(root => path === root || path.startsWith(root + sep));
	const canonical = new Map();
	return path => {
		if (typeof path !== "string" || path === "") return false;
		if (inside(path)) return true;
		let hit = canonical.get(path);
		if (hit === undefined) {
			if (canonical.size >= 256) canonical.clear();
			canonical.set(path, hit = inside(safeRealpath(path)));
		}
		return hit;
	};
}
/** The folder of one conversation: its id is the folder's name, so an id that is not a plain name has none. */
function chatFolder(home, id) {
	id = String(id ?? "");
	return id && !id.startsWith(".") && basename(id) === id && !id.includes("\\") ? join(home, id) : undefined;
}
function safeRealpath(path) { try { return realpathSync(path); } catch { return resolve(path); } }

/**
 * Mount Chat mode on the host context.
 * @param ctx - the plugin context.
 * @param options.home - the Chat folder (default <DSH_HOME>/chat).
 * @returns `{ home, isChatPath, isChatSession, ownFolder, workspaceId }`; `ownFolder(header)` is the
 *   folder only that conversation writes in, undefined for Work and for subagents.
 */
export function registerChatMode(ctx, { home: requested } = {}) {
	const home = ensureChatHome(requested);
	const isChatPath = chatPathTest(home);
	const isChatSession = session => isChatPath(session?.header?.cwd);
	const ownFolder = header => isChatPath(header?.cwd) && header.origin !== "subagent" ? chatFolder(home, header.id) : undefined;
	const state = { home, isChatPath, isChatSession, ownFolder, workspaceId: undefined };
	const directoryOf = session => ctx.get("workingDirectory")?.get(session);

	// Where a session may write: its own folder, and for a subagent its parent's.
	const mayWrite = (session, depth = 0) => {
		const { origin, parentSession } = session.header;
		if (origin !== "subagent") {
			const folder = ownFolder(session.header);
			return folder !== undefined && directoryOf(session) === folder;
		}
		const parent = depth < 32 ? ctx.get("sessions")?.get(parentSession) : undefined;
		return parent !== undefined && directoryOf(session) === directoryOf(parent) && mayWrite(parent, depth + 1);
	};

	// The permission selection follows the folder, and goes back when changed.
	const pin = session => {
		if (!isChatSession(session)) return;
		try {
			const mode = mayWrite(session) ? "workspace-write" : "read-only";
			const presets = ctx.get("permissionPresets");
			if (presets?.names?.includes(mode)) { if (presets.current(session) !== mode) presets.set(session, mode); return; }
			const policy = ctx.get("sandboxPolicy");
			if (policy && policy.overrideOf(session) !== mode) session.append("sandbox/mode", { mode });
		} catch (error) { ctx.logger?.warn?.("dsh-enhanced: could not set a Chat session's permissions: " + error.message); }
	};

	ctx.inject?.(["sessions"], scope => {
		let live = true;
		const later = session => queueMicrotask(() => { if (live) pin(session); });
		scope.effect(() => () => { live = false; }, "dsh-enhanced chat permission pin");
		scope.effect(() => scope.on("session/created", later), "dsh-enhanced chat sessions");
		scope.effect(() => scope.on("session/event", (session, event) => { if (KNOB_EVENTS.has(event?.type)) later(session); }), "dsh-enhanced chat permission lock");
		for (const session of scope.sessions.list?.() ?? []) later(session);
	});

	// DSH validates a session's directory before its first step and before every
	// tool call. A chat still in the shared folder, such as a new one, a fork or
	// one from an earlier version, moves to its own then. DSH names the current
	// directory to the model by itself, so the move adds no message to the chat.
	if (typeof ctx.on === "function") ctx.effect(() => ctx.on("working-directory/access", (request, next) => {
		const session = request?.agent?.session, folder = ownFolder(session?.header);
		if (request.path === null && folder) {
			try {
				mkdirSync(folder, { recursive: true, mode: 0o700 });
				if (directoryOf(session) !== folder) session.append(MOVE, { cwd: folder });
				pin(session);
			} catch (error) { ctx.logger?.warn?.("dsh-enhanced: a chat stays read-only, its folder is unavailable: " + error.message); }
		}
		return next();
	}, { prepend: true }), "dsh-enhanced chat folders");

	// And synchronously before every tool call, so a call made right after the
	// selection changed still runs confined. The guard never denies a call.
	ctx.inject?.(["tools"], scope => {
		scope.effect(() => scope.tools.guard(execution => { pin(execution.agent?.session); return undefined; }), "dsh-enhanced chat permission guard");
	});

	// DSH reads AGENTS.md from the working directory, which is now one level down.
	ctx.inject?.(["systemPrompt"], scope => {
		scope.effect(() => scope.systemPrompt.context({
			name: "dsh-enhanced:chat",
			order: scope.systemPrompt.getContextOrder("WORKING_DIRECTORY") + 1,
			interpolate: false,
			text: ({ agent }) => {
				if (!isChatSession(agent?.session)) return "";
				try { return readFileSync(join(home, "AGENTS.md"), "utf8").trim(); } catch { return ""; }
			}
		}), "dsh-enhanced chat instructions");
	});

	// The Chat folder is a workspace named Chat, first in the sidebar when added.
	ctx.inject?.(["workspaceRegistry"], scope => {
		scope.effect(() => {
			const registry = scope.workspaceRegistry;
			const existing = registry.list().find(workspace => {
				if (workspace.defaultEnvironmentId === undefined) return isChatPath(workspace.path);
				return isChatPath(registry.environments.mainDirectory(workspace.defaultEnvironmentId));
			});
			if (existing) { state.workspaceId = existing.id; return; }
			registry.create(home, CHAT_TITLE).then(workspace => { state.workspaceId = workspace.id; },
				error => ctx.logger?.warn?.("dsh-enhanced: could not add the Chat workspace: " + error.message));
		}, "dsh-enhanced chat workspace");
	});

	return state;
}
