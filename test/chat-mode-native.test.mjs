// Chat conversations on the real DSH session, workspace, sandbox-policy, approval,
// permission-preset, working-directory, tools and local sandbox services. Runs real
// confined commands in DSH's own sandbox; never contacts a model or the network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, readFile, writeFile, symlink, mkdir, lstat, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Context } from "@deepseek-ai/cordis";
import SessionStore from "@deepseek-ai/dsh-session-store";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import { createSession } from "./support/session-data.mjs";
import Projections from "@deepseek-ai/dsh-session-projection";
import * as Persistence from "@deepseek-ai/dsh-session-persistence-jsonl";
import Storage from "@deepseek-ai/dsh-storage";
import * as StorageJson from "@deepseek-ai/dsh-storage-json";
import * as StorageDomain from "@deepseek-ai/dsh-storage-domain";
import Workspace from "@deepseek-ai/dsh-workspace";
import SandboxPolicy from "@deepseek-ai/dsh-sandbox-policy";
import Approval from "@deepseek-ai/dsh-user-approval";
import Presets from "@deepseek-ai/dsh-permission-presets";
import SandboxLocal from "@deepseek-ai/dsh-sandbox-local";
import Agents from "@deepseek-ai/dsh-agent";
import Tools from "@deepseek-ai/dsh-tools";
import * as NativeToolRegistry from "@deepseek-ai/dsh-tool-registry-native";
import WorkingDirectory from "@deepseek-ai/dsh-working-directory";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import { scopeTarget } from "@deepseek-ai/dsh-scope";
import { registerChatMode, ensureChatHome, chatPathTest, CHAT_INSTRUCTIONS, CHAT_TITLE } from "../lib/chat-mode.js";

// On Linux the host may grant the entire system /tmp directory to confined
// commands. Use a private fixture outside that shared scratch area.
const fixtureRoot = process.platform === "linux" ? homedir() : tmpdir();
const home = await mkdtemp(join(fixtureRoot, ".dsh-chat-mode-"));
const chatHome = join(home, "chat"), work = join(home, "work");
const ctx = new Context(), fibers = [], warnings = [];
const log = { info() {}, debug() {}, warn(line) { warnings.push(line); }, error(line) { warnings.push(line); } };
ctx.reflect.provide("logger", Object.assign(() => log, log));
const mount = async (plugin, config) => { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); return fiber; };
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
try {
	await mkdir(work);
	if (process.platform === "linux") {
		const isolated = join(home, "existing-link");
		await mkdir(isolated);
		const target = join(home, "missing-target");
		await symlink(target, join(isolated, "AGENTS.md"));
		ensureChatHome(isolated);
		await assert.rejects(lstat(target), {code: "ENOENT"});
	}
	// Unit: the folder test and the instructions file.
	const isChat = chatPathTest(ensureChatHome(chatHome));
	assert(isChat(chatHome) && isChat(join(chatHome, "notes")) && !isChat(chatHome + "-other") && !isChat(work) && !isChat(undefined) && !isChat(""));
	assert.equal(await readFile(join(chatHome, "AGENTS.md"), "utf8"), CHAT_INSTRUCTIONS);
	await writeFile(join(chatHome, "AGENTS.md"), "# Mine\n");
	ensureChatHome(chatHome);
	assert.equal(await readFile(join(chatHome, "AGENTS.md"), "utf8"), "# Mine\n", "the user's own instructions are kept");
	const fresh = join(home, "untouched");
	ensureChatHome(fresh);
	assert.equal(await readFile(join(fresh, "AGENTS.md"), "utf8"), CHAT_INSTRUCTIONS);
	const earlier = await readFile(new URL("./fixtures/chat-instructions-read-only.md", import.meta.url), "utf8");
	await writeFile(join(fresh, "AGENTS.md"), earlier);
	ensureChatHome(fresh);
	assert.equal(await readFile(join(fresh, "AGENTS.md"), "utf8"), CHAT_INSTRUCTIONS, "an unedited earlier text is brought up to date");
	await writeFile(join(fresh, "AGENTS.md"), earlier + "Mine\n");
	ensureChatHome(fresh);
	assert.equal(await readFile(join(fresh, "AGENTS.md"), "utf8"), earlier + "Mine\n");
	console.log("PASS the Chat folder is created once with editable instructions; only it and its subfolders count as Chat");

	await mount(SessionStore); await mount(SessionData); await mount(Projections); await mount(Agents); await mount(SystemPrompt, {}); await mount(Tools); await mount(NativeToolRegistry);
	await mount(Persistence, { root: join(home, "sessions") });
	await mount(Storage); await mount(StorageJson, { root: join(home, "storages") }); await mount(StorageDomain, { backend: "json" });
	await mount(Workspace);
	await mount(SandboxPolicy, { mode: "workspace-write", workspaceRoot: work });
	await mount(Approval, { policy: "ask" });
	ctx.reflect.provide("shell", { sandboxMode: "workspace-write" });
	await mount(Presets, { presets: {
		"read-only": { sandbox: "read-only", approval: "ask" },
		"workspace-write": { sandbox: "workspace-write", approval: "ask" },
		"danger-full-access": { sandbox: "danger-full-access", approval: "never" }
	}, defaultPreset: "workspace-write" });
	await mount(SandboxLocal);
	ctx.reflect.provide("fs", {
		resolve: async (path, { cwd = home } = {}) => resolve(cwd, path), processPath: path => path,
		stat: async path => { try { return { type: (await stat(path)).isDirectory() ? "directory" : "file" }; } catch { return undefined; } }
	});
	await mount(WorkingDirectory, { defaultDirectory: work });
	const notices = [];
	const agentOf = session => ({ session, inject: notice => notices.push(notice), ctx: { fiber: { assertActive() {} } } });
	const start = session => ctx.workingDirectory.ensure(agentOf(session));
	// A human answerer that would allow anything, mounted before Chat mode.
	ctx.on("approval/request", () => "allowed-once");
	const before = await createSession(ctx, "before-chat", { meta: { cwd: chatHome } });
	let state;
	const chatFiber = await mount({ name: "chat-fixture", apply(scope) { state = registerChatMode(scope, { home: chatHome }); } });
	// DSH registers the workspace asynchronously after persisting it.
	const deadline = performance.now() + 5000;
	while (!state.workspaceId && !warnings.length && performance.now() < deadline) await tick();
	assert.deepEqual(warnings, []);

	const chatWorkspace = ctx.workspaceRegistry.list().find(workspace => workspace.title === CHAT_TITLE);
	assert(chatWorkspace && state.isChatPath(chatWorkspace.path ?? ctx.workspaceRegistry.environments.mainDirectory(chatWorkspace.defaultEnvironmentId)) && state.workspaceId === chatWorkspace.id, "the Chat folder is registered as the Chat workspace");
	const chat = await createSession(ctx, "chat", { meta: { cwd: chatHome } });
	const other = await createSession(ctx, "work", { meta: { cwd: work } });
	await tick();
	const own = join(state.home, "chat");
	assert.equal(ctx.permissionPresets.current(chat), "read-only", "in the shared folder a chat cannot write");
	assert.equal(existsSync(own), false, "an unused chat leaves no folder");
	assert.equal(await start(chat), own);
	assert.equal(ctx.permissionPresets.current(chat), "workspace-write", "set before the first step, not after it");
	assert.equal(await start(before), join(state.home, "before-chat"), "a chat from an earlier version moves when it is used");
	assert.equal(ctx.permissionPresets.current(before), "workspace-write");
	assert.equal(await start(other), work); await tick();
	assert.equal(ctx.permissionPresets.current(other), "workspace-write", "Work sessions keep the user's default");
	await rm(own, { recursive: true });
	assert.equal(await start(chat), own, "a folder deleted by hand comes back");
	assert.equal(existsSync(own), true);
	const policy = ctx.sandboxPolicy.resolve({ session: chat });
	assert.deepEqual([policy.mode, policy.workspaceRoot], ["workspace-write", own]);
	assert.deepEqual(notices, [], "moving adds no message to the chat");
	console.log("PASS every chat works in its own folder, made on first use; Work sessions are untouched");

	const calls = session => ctx.tools.checkGuards({ callId: "c", rootCallId: "c", name: "bash", arguments: {}, agent: { session } });
	ctx.permissionPresets.set(chat, "danger-full-access");
	assert.equal(calls(chat), undefined, "the guard never denies a call");
	assert.equal(ctx.permissionPresets.current(chat), "workspace-write", "the guard pins before the call runs");
	ctx.permissionPresets.set(chat, "danger-full-access");
	await tick();
	assert.equal(ctx.permissionPresets.current(chat), "workspace-write", "the selection goes back");
	ctx.permissionPresets.set(other, "danger-full-access"); await tick();
	assert.equal(calls(other), undefined);
	assert.equal(ctx.permissionPresets.current(other), "danger-full-access", "the guard leaves Work sessions alone");
	// A fork copies its source's log, the folder included, and gets a folder of its own.
	const fork = await createSession(ctx, "fork", { meta: { cwd: chatHome } });
	fork.append("workspace-root/change", { cwd: own }); await tick();
	assert.equal(calls(fork), undefined);
	assert.equal(ctx.permissionPresets.current(fork), "read-only", "a fork cannot write in its source's folder");
	assert.equal(await start(fork), join(state.home, "fork"));
	assert.equal(ctx.permissionPresets.current(fork), "workspace-write");
	// Subagents share their chat's folder and nothing else.
	const subagent = async (id, cwd) => {
		const session = await createSession(ctx, id, { meta: { cwd: chatHome, origin: "subagent", parentSession: chat.id } });
		session.append("workspace-root/change", { cwd });
		assert.equal(await start(session), cwd);
		calls(session);
		return ctx.permissionPresets.current(session);
	};
	assert.equal(await subagent("sub", own), "workspace-write");
	assert.equal(await subagent("sub-elsewhere", work), "read-only");
	assert.equal(await subagent("sub-other-chat", join(state.home, "fork")), "read-only");
	console.log("PASS the permission follows the folder: forks get their own, subagents only their chat's");

	const ask = (session, reason) => ctx.waterfall(scopeTarget({ session }, { session }), "approval/request", { agent: { session }, toolName: "bash", reason }, () => "unavailable");
	assert.equal(await ask(chat, "escalate sandbox to danger-full-access: install a package"), "allowed-once");
	console.log("PASS a request for more than the folder reaches the user");

	const contexts = async session => (await ctx.systemPrompt.assemble({ agent: agentOf(session), signal: new AbortController().signal })).contexts.filter(entry => entry.name === "dsh-enhanced:chat").map(entry => entry.text).join("");
	assert.equal(await contexts(chat), "# Mine", "the user's instructions reach a chat in its own folder");
	assert.equal(await contexts(other), "");
	console.log("PASS chats keep the shared, editable instructions");

	if (process.platform === "linux") {
		const run = async (session, script) => {
			const confined = await ctx.sandbox.confine(["bash", "-c", script], ctx.sandboxPolicy.resolve({ session }));
			const result = spawnSync(confined.argv[0], confined.argv.slice(1), { encoding: "utf8" });
			return (result.stdout + result.stderr).trim();
		};
		const quoted = path => "'" + path.replaceAll("'", "'\\''") + "'";
		const written = async path => {
			await run(chat, `echo from-the-chat > ${quoted(path)}`);
			return (await readFile(path, "utf8").catch(() => "")).includes("from-the-chat");
		};
		assert.equal(await written(join(own, "table.csv")), true);
		for (const path of [join(state.home, "AGENTS.md"), join(state.home, "new"), join(state.home, "fork", "x"), join(work, "x"), join(home, "x")]) assert.equal(await written(path), false, path);
		console.log("PASS commands write in the chat's folder; other chats, the shared instructions, projects and the rest stay protected");
	}

	chatFiber.dispose(); await tick();
	ctx.permissionPresets.set(chat, "danger-full-access");
	assert.equal(ctx.tools.checkGuards({ callId: "c3", rootCallId: "c3", name: "bash", arguments: {}, agent: { session: chat } }), undefined);
	assert.equal(ctx.permissionPresets.current(chat), "danger-full-access", "unloading removes the guard and the pin");
	const late = await createSession(ctx, "late", { meta: { cwd: chatHome } });
	assert.equal(await start(late), state.home);
	console.log("PASS unloading leaves no guard, hook or pin behind");
	assert.deepEqual(warnings, []);
} finally {
	for (const fiber of fibers.reverse()) try { fiber.dispose(); } catch {}
	await rm(home, { recursive: true, force: true, maxRetries: 5 });
}
