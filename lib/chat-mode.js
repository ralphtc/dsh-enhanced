// Chat pins DSH read-only permissions and refuses escalation. Independent tools
// can still save results or interact with external services.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { dshHomePath } from "@deepseek-ai/dsh-home-paths";

export const CHAT_TITLE = "Chat";
const KNOB_EVENTS = new Set(["sandbox/mode", "approval/policy", "permission/preset"]);
const ESCALATION = /^escalate sandbox to /;

export const CHAT_INSTRUCTIONS = `# Chat

Use Chat for questions and discussion. Commands and file edits run with read-only permissions. Chat declines permission upgrades automatically, even when the message says the user rejected them, so do not request them. Prefer commands that print results. For project changes, suggest opening a Work conversation.

Tools that manage their own output can still save files or change external state. Pass attachments directly to those tools by their own path. Temporary files written by a command are not visible to them. Respect the user's instructions.

(This file is yours to edit. DSH Enhanced creates it only when it is missing.)
`;

/** The Chat folder, created with its instructions file when missing. */
export function ensureChatHome(home = dshHomePath("chat")) {
	mkdirSync(home, { recursive: true, mode: 0o700 });
	const instructions = join(home, "AGENTS.md");
	try {
		writeFileSync(instructions, CHAT_INSTRUCTIONS, { mode: 0o600, flag: "wx" });
	} catch (error) {
		if (error.code !== "EEXIST") throw error;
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
function safeRealpath(path) { try { return realpathSync(path); } catch { return resolve(path); } }

/**
 * Mount Chat mode on the host context.
 * @param ctx - the plugin context.
 * @param options.home - the Chat folder (default <DSH_HOME>/chat).
 * @returns `{ home, isChatPath, isChatSession }`.
 */
export function registerChatMode(ctx, { home: requested } = {}) {
	const home = ensureChatHome(requested);
	const isChatPath = chatPathTest(home);
	const isChatSession = session => isChatPath(session?.header?.cwd);
	const state = { home, isChatPath, isChatSession, workspaceId: undefined };

	// Wider sandbox requests are refused without asking anyone.
	if (typeof ctx.on === "function") ctx.effect(() => ctx.on("approval/request", (request, next) =>
		isChatSession(request?.agent?.session) && ESCALATION.test(request.reason ?? "") ? "rejected" : next(), { prepend: true }), "dsh-enhanced chat escalation refusal");

	// The permission selection reads Read only, and goes back to it when changed.
	let pin = () => {};
	ctx.inject?.(["sessions"], scope => {
		pin = session => {
			if (!isChatSession(session)) return;
			try {
				const presets = scope.get("permissionPresets");
				if (presets?.names?.includes("read-only")) { if (presets.current(session) !== "read-only") presets.set(session, "read-only"); return; }
				const policy = scope.get("sandboxPolicy");
				if (policy && policy.overrideOf(session) !== "read-only") session.append("sandbox/mode", { mode: "read-only" });
			} catch (error) { ctx.logger?.warn?.("dsh-enhanced: could not pin a Chat session to read-only: " + error.message); }
		};
		const later = session => queueMicrotask(() => pin(session));
		scope.effect(() => scope.on("session/created", later), "dsh-enhanced chat sessions");
		scope.effect(() => scope.on("session/event", (session, event) => { if (KNOB_EVENTS.has(event?.type)) later(session); }), "dsh-enhanced chat permission lock");
		for (const session of scope.sessions.list?.() ?? []) later(session);
		scope.effect(() => () => { pin = () => {}; }, "dsh-enhanced chat permission pin");
	});

	// And synchronously before every tool call, so a call made right after the
	// selection changed still runs read-only. The guard never denies a call.
	ctx.inject?.(["tools"], scope => {
		scope.effect(() => scope.tools.guard(execution => { pin(execution.agent?.session); return undefined; }), "dsh-enhanced chat read-only guard");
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
