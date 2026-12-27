// Chat conversations on the real DSH session, workspace, sandbox-policy, approval,
// permission-preset, tools and local sandbox services. Runs real confined
// commands in DSH's own read-only sandbox; never contacts a model or the network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, readFile, writeFile, symlink, mkdir, lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import { scopeTarget } from "@deepseek-ai/dsh-scope";
import { registerChatMode, ensureChatHome, chatPathTest, CHAT_INSTRUCTIONS, CHAT_TITLE } from "../lib/chat-mode.js";

const home = await mkdtemp(join(tmpdir(), "dsh-chat-mode-"));
const chatHome = join(home, "chat"), work = join(home, "work");
const ctx = new Context(), fibers = [], warnings = [];
const log = { info() {}, debug() {}, warn(line) { warnings.push(line); }, error(line) { warnings.push(line); } };
ctx.reflect.provide("logger", Object.assign(() => log, log));
const mount = async (plugin, config) => { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); return fiber; };
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
try {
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
	console.log("PASS the Chat folder is created once with editable instructions; only it and its subfolders count as Chat");

	await mount(SessionStore); await mount(SessionData); await mount(Projections); await mount(Agents); await mount(SystemPrompt, {}); await mount(Tools);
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
	assert.equal(ctx.permissionPresets.current(before), "read-only", "a Chat session that existed before is pinned too");
	const chat = await createSession(ctx, "chat", { meta: { cwd: chatHome } });
	const other = await createSession(ctx, "work", { meta: { cwd: work } });
	await tick();
	assert.equal(ctx.permissionPresets.current(chat), "read-only");
	assert.equal(ctx.permissionPresets.current(other), "workspace-write", "Work sessions keep the user's default");
	assert.equal(ctx.sandboxPolicy.resolve({ session: chat }).mode, "read-only");
	// A tool call made right after the selection changed: the guard puts it
	// back synchronously and lets the call through, which then runs read-only.
	ctx.permissionPresets.set(chat, "danger-full-access");
	assert.equal(ctx.tools.checkGuards({ callId: "c1", rootCallId: "c1", name: "bash", arguments: {}, agent: { session: chat } }), undefined, "the guard never denies a call");
	assert.equal(ctx.permissionPresets.current(chat), "read-only", "the guard pins before the call runs");
	assert.equal(ctx.sandboxPolicy.resolve({ session: chat }).mode, "read-only", "so the call runs read-only");
	ctx.permissionPresets.set(chat, "danger-full-access");
	await tick();
	assert.equal(ctx.permissionPresets.current(chat), "read-only", "the selection goes back to Read only");
	ctx.permissionPresets.set(other, "danger-full-access"); await tick();
	assert.equal(ctx.permissionPresets.current(other), "danger-full-access");
	assert.equal(ctx.tools.checkGuards({ callId: "c2", rootCallId: "c2", name: "bash", arguments: {}, agent: { session: other } }), undefined);
	assert.equal(ctx.permissionPresets.current(other), "danger-full-access", "the guard leaves Work sessions alone");
	console.log("PASS Chat sessions run read-only whatever the selection says, before every tool call; Work sessions are untouched");

	const ask = (session, reason) => ctx.waterfall(scopeTarget({ session }, { session }), "approval/request", { agent: { session }, toolName: "bash", reason }, () => "unavailable");
	assert.equal(await ask(chat, "escalate sandbox to danger-full-access: install a package"), "rejected");
	assert.equal(await ask(chat, "run an approved tool"), "allowed-once", "other approvals still reach the user");
	assert.equal(await ask(other, "escalate sandbox to danger-full-access: install a package"), "allowed-once");
	console.log("PASS wider sandbox requests from Chat are refused before anyone is asked; other approvals are unchanged");

	if (process.platform === "linux") {
		const run = async (session, script) => {
			const confined = await ctx.sandbox.confine(["bash", "-c", script], ctx.sandboxPolicy.resolve({ session }));
			const result = spawnSync(confined.argv[0], confined.argv.slice(1), { encoding: "utf8" });
			return (result.stdout + result.stderr).trim();
		};
		const probe = join(home, "chat-probe");
		const quoted = path => "'" + path.replaceAll("'", "'\\''") + "'";
		const out = await run(chat, `touch ${quoted(probe)} 2>&1 && echo wrote || echo blocked; echo x > ${quoted(join(chatHome, "x"))} 2>&1 || echo blocked-home; echo y > ${quoted(join(tmpdir(), "chat-" + process.pid))} 2>&1 || echo blocked-tmp`);
		assert(out.includes("blocked") && out.includes("blocked-home") && out.includes("blocked-tmp") && !out.split("\n").includes("wrote"), out);
		console.log("PASS Chat commands run in DSH's own sandbox and cannot write anywhere");
	}

	chatFiber.dispose(); await tick();
	ctx.permissionPresets.set(chat, "danger-full-access");
	assert.equal(ctx.tools.checkGuards({ callId: "c3", rootCallId: "c3", name: "bash", arguments: {}, agent: { session: chat } }), undefined);
	assert.equal(ctx.permissionPresets.current(chat), "danger-full-access", "unloading removes the guard and the pin");
	console.log("PASS unloading leaves no guard, hook or pin behind");
	assert.deepEqual(warnings, []);
} finally {
	for (const fiber of fibers.reverse()) try { fiber.dispose(); } catch {}
	await rm(home, { recursive: true, force: true, maxRetries: 5 });
}
