// Edit hints, project checks, undo and /review through the real DSH loop, file tools, sandboxed
// shell, subagent manager and signed-in web routes. The model is scripted; no GPU or network is used.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bootNativeWebHost } from "./native-web-host.mjs";

const work = realpathSync(mkdtempSync(join(tmpdir(), "dshe-work-")));
const put = (path, data) => { mkdirSync(dirname(join(work, path)), { recursive: true }); writeFileSync(join(work, path), data); };
const read = path => readFileSync(join(work, path), "utf8");
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "init.defaultBranch=main", ...args], { cwd: work, encoding: "utf8" });
put(".gitignore", "node_modules/\n"); put("tsconfig.json", "{}");
put("src/a.ts", "export function total(items: number[]) {\n\tlet sum = 0;\n\tfor (const item of items) sum += item;\n\treturn sum;\n}\n");
// Stands in for the project's own compiler. It also tries to write, which the sandbox must stop.
put("node_modules/typescript/bin/tsc", `const fs=require("fs");try{fs.writeFileSync("escaped.txt","x")}catch{}let n=0;for(const f of fs.readdirSync("src"))fs.readFileSync("src/"+f,"utf8").split("\\n").forEach((l,i)=>{if(l.includes("BAD")){n++;console.log("src/"+f+"("+(i+1)+",1): error TS2322: "+l.trim())}});process.exit(n?2:0)`);
git("init", "-q"); git("add", "."); git("commit", "-qm", "start");

const host = await bootNativeWebHost(), { ctx, imp } = host;
const D = "@deepseek-ai/", fibers = [], handles = [];
const mount = async (name, config, pick = module => module.default ?? module) => { const fiber = ctx.plugin(pick(await imp(D + name)), config); fibers.push(fiber); await fiber.await(); };
const { createUserMessage } = await imp(D + "dsh-llm"), { PiAiAdapter } = await imp(D + "dsh-llm-pi-ai");
const { createProvider } = await import("@earendil-works/pi-ai/models");

// Each session plays its own script; a session without one just answers.
const target = { provider: "work-oracle", model: "fixture" }, scripts = { main: [], reviewer: [] }, requests = [];
const model = { ...target, id: target.model, name: target.model, api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 200000, maxTokens: 32768, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const textOf = message => typeof message.content === "string" ? message.content : message.content.filter(b => b.type === "text").map(b => b.text).join("\n");
const provider = createProvider({ id: target.provider, baseUrl: model.baseUrl, models: [model], auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } }, api: {
	stream() { throw Error("Unexpected provider method"); },
	streamSimple(m, context) {
		const who = context.messages.some(message => message.role === "user" && textOf(message).includes("You are a reviewer with read-only access")) ? "reviewer" : "main";
		requests.push({ who, messages: structuredClone(context.messages) });
		const next = scripts[who].shift() ?? "Done.", call = typeof next === "object" ? next : null;
		const content = call ? [{ type: "toolCall", id: "call-" + requests.length, name: call.name, arguments: call.arguments }] : [{ type: "text", text: next }];
		const message = { role: "assistant", api: m.api, provider: m.provider, model: m.id, content, stopReason: call ? "toolUse" : "stop", timestamp: Date.now(), usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		return { async *[Symbol.asyncIterator]() {
			if (call) { yield { type: "toolcall_start", contentIndex: 0, partial: message }; yield { type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial: message }; }
			else { yield { type: "text_start", contentIndex: 0, partial: message }; yield { type: "text_delta", contentIndex: 0, delta: next, partial: message }; yield { type: "text_end", contentIndex: 0, content: next, partial: message }; }
			yield { type: "done", reason: message.stopReason, message };
		} };
	}
} });
const adapter = new PiAiAdapter({ profiles: () => new Map([[target.provider, { piProvider: provider, modelErrors: new Map(), configuredMaxTokens: new Map([[target.model, 32768]]), streamIdleTimeoutMs: 10000 }]]), resolveApiKey: async () => "fixture" });
const events = session => Array.from({ length: session.seq }, (_, n) => session.eventAt(n));
const messageOf = event => event.data.message ?? event.data;
const user = text => createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text }] });
const until = async (test, label) => { for (let i = 0; i < 400; i++) { const value = await test(); if (value) return value; await new Promise(done => setTimeout(done, 25)); } throw Error("Timed out: " + label); };

try {
	for (const name of ["dsh-session-store", "dsh-session-data-persisted", "dsh-session-projection", "dsh-llm", "dsh-token-meter", "dsh-agent", "dsh-tools", "dsh-tool-registry-native", "dsh-system-prompt", "dsh-commands", "dsh-jobs-local"]) await mount(name);
	await mount("dsh-session-persistence-jsonl", { root: join(work, "..", "dshe-sessions-" + process.pid), compression: "zstd" });
	await mount("dsh-sandbox-policy", { mode: "workspace-write", workspaceRoot: work });
	await mount("dsh-fs-sandbox", { cwd: work });
	await mount("dsh-working-directory", { defaultDirectory: work });
	await mount("dsh-subprocess-local", {}); await mount("dsh-sandbox-local", {}); await mount("dsh-bash-sandbox", { cwd: work });
	await mount("dsh-user-approval", {});
	await mount("dsh-tool-fs", { read: true, readImage: false, write: true, edit: true, applyPatch: true });
	await mount("dsh-shell-env"); await mount("dsh-tool-bash", {});
	await mount("dsh-agent-loop"); await mount("dsh-subagent", {}); await mount("dsh-subagent-spawn-in-process", {});
	ctx.llm.registerAdapter([target.provider], adapter);
	const { registerEditHints } = await import("../lib/edit-hints.js"), { registerProjectChecks } = await import("../lib/project-checks.js");
	const { registerTurnUndo } = await import("../lib/turn-undo.js"), { registerReviewCommand } = await import("../lib/review.js");
	const sendJson = (res, status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
	const readBody = async req => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks); };
	fibers.push(ctx.plugin({ name: "work-under-test", inject: ["tools", "webServer", "fs", "workingDirectory", "shell", "agents", "commands", "subagents"], apply(scope) {
		registerEditHints(scope); registerProjectChecks(scope); registerTurnUndo(scope, { sendJson, readBody, root: join(work, "..", "dshe-undo-" + process.pid) }); registerReviewCommand(scope);
	} }));
	await fibers.at(-1).await();
	const handle = await ctx.agents.create({ sessionId: "work-main", cwd: work, sessionMeta: { cwd: work }, agentOptions: { ...target, maxTokens: 32768 } });
	handles.push(handle);
	const { agent } = handle;
	const turn = async (...script) => { scripts.main.push(...script); const from = agent.session.seq; agent.followup(user("go")); await agent.whenIdle(); return events(agent.session).slice(from); };
	const results = list => list.filter(event => event.type === "tool/result").map(event => textOf(event.data.message));

	// Failed edits show the real text.
	const edit = (before, after) => ({ name: "edit", arguments: { file_path: join(work, "src/a.ts"), old_string: before, new_string: after } });
	const patch = body => ({ name: "apply_patch", arguments: { input: `*** Begin Patch\n*** Update File: ${join(work, "src/a.ts")}\n@@\n${body}\n*** End Patch` } });
	const failed = results(await turn({ name: "read", arguments: { file_path: join(work, "src/a.ts") } }, edit("  let sum = 0;\n  for (const item of items) sum += item;", "x"), edit("sum", "total"), patch("-\tlet sum = 1;\n+\tlet sum = 2;")));
	assert.match(failed[1], /Closest text in the file, lines 2–3 \(only spacing/, failed[1]);
	assert.match(failed[2], /old_string starts at lines 2, 3, 4/, failed[2]);
	assert.match(failed[3], /Closest text in the file, lines 2–2/, failed[3]);
	console.log("PASS failed edits and patches show the closest text");

	// A new type error reaches the agent before it finishes; the compiler cannot write.
	const first = await turn(edit("\treturn sum;", "\treturn sum; // BAD"), "Finished.", "Expected; leaving it.");
	const steered = first.filter(event => event.type === "user/message" && messageOf(event).source?.kind === "dsh-enhanced-project-checks");
	assert.equal(steered.length, 1, JSON.stringify(results(first)));
	assert.match(textOf(messageOf(steered[0])), /src\/a\.ts:4 tsc TS2322/); assert.equal(existsSync(join(work, "escaped.txt")), false);
	assert.equal(first.at(-1).data.reason?.kind ?? first.findLast(event => event.type === "turn/end").data.reason.kind, "completed");
	console.log("PASS new project errors are reported once, from a read-only run");

	// Shell and file-tool changes of one turn undo and redo through the signed-in route.
	const second = await turn({ name: "bash", arguments: { command: "printf shell > made.txt; printf more >> src/a.ts", description: "change" } }, { name: "write", arguments: { file_path: join(work, "src/b.ts"), content: "new\n" } });
	assert.ok(existsSync(join(work, "made.txt")), JSON.stringify(results(second)));
	const cookie = await host.signIn(), headers = { cookie, "x-dsh-enhanced": "1", origin: host.origin, "sec-fetch-site": "same-origin" };
	const listing = async () => (await (await fetch(host.origin + "/dsh-enhanced/undo?session=work-main", { headers })).json()).turns;
	const post = async body => { const res = await fetch(host.origin + "/dsh-enhanced/undo", { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };
	assert.equal((await fetch(host.origin + "/dsh-enhanced/undo?session=work-main")).status, 401);
	const turns = await listing(), last = turns.at(-1);
	assert.deepEqual(last.files.map(file => [file.path, file.kind]), [["made.txt", "created"], ["src/a.ts", "edited"], ["src/b.ts", "created"]]);
	const undone = await post({ session: "work-main", turn: last.turn, action: "undo" });
	assert.equal(undone.status, 200, JSON.stringify(undone.body)); assert.equal(undone.body.done.length, 3);
	assert.equal(existsSync(join(work, "made.txt")), false); assert.match(read("src/a.ts"), /BAD/); assert.doesNotMatch(read("src/a.ts"), /more/);
	const noted = await turn("ok");
	assert.ok(requests.at(-1).messages.some(message => message.role === "user" && /undid these file changes from turn/.test(textOf(message))), "the agent is told");
	assert.ok(noted.length); assert.equal((await post({ session: "work-main", turn: last.turn, action: "redo", files: [0] })).body.done.length, 1);
	assert.equal(read("made.txt"), "shell"); assert.equal((await post({ session: "work-main", turn: 999, action: "undo" })).status, 404);
	assert.equal((await post({ session: "../x", turn: 1, action: "undo" })).status, 400);
	console.log("PASS one turn's shell and tool changes undo and redo, and the agent is told");

	let offered;
	ctx.on("agent/pre-step", ({ agent: stepping }, next) => {
		if (stepping !== agent) offered = ctx.tools.getAll(stepping).map(tool => tool.name).toSorted();
		return next();
	});
	// The reviewer reads, cannot write or leave the sandbox, and reports to the same chat.
	scripts.reviewer.push({ name: "write", arguments: { file_path: join(work, "src/a.ts"), content: "owned" } }, { name: "bash", arguments: { command: "echo x > src/a.ts; git log --oneline | head -1", description: "try" } },
		{ name: "bash", arguments: { command: "touch y", description: "try", sandbox_permissions: "danger-full-access", justification: "x" } }, "1. high src/a.ts:4 wrong total");
	const before = read("src/a.ts"), started = await ctx.commands.execute(agent, "/review check totals", [], new AbortController().signal).catch(error => ({ error }));
	const outcome = started?.result ?? started;
	assert.equal(outcome?.kind, "success", outcome?.text ?? String(outcome?.error?.stack ?? JSON.stringify(started)));
	await until(() => events(agent.session).some(event => event.type === "user/message" && messageOf(event).source?.kind === "dsh-enhanced-review"), "review result");
	await agent.whenIdle();
	const report = events(agent.session).find(event => event.type === "user/message" && messageOf(event).source?.kind === "dsh-enhanced-review");
	assert.match(textOf(messageOf(report)), /uncommitted changes[\s\S]*1\. high src\/a\.ts:4 wrong total/);
	const reviews = requests.filter(request => request.who === "reviewer");
	assert.deepEqual(offered, ["bash", "read"]); assert.match(reviews[0].messages.map(textOf).join("\n"), /check totals[\s\S]*made\.txt[\s\S]*<diff>[\s\S]*BAD/);
	const replies = reviews.at(-1).messages.filter(message => message.role === "toolResult").map(textOf);
	assert.equal(replies.length, 3); assert.match(replies[2], /cannot leave the read-only sandbox/);
	assert.equal(read("src/a.ts"), before); assert.equal(existsSync(join(work, "y")), false);
	console.log("PASS /review stays read-only and reports to the chat");
} finally {
	for (const handle of handles) await handle.dispose?.();
	for (const fiber of fibers.reverse()) await fiber.dispose?.();
	await host.dispose();
	for (const path of [work, join(work, "..", "dshe-undo-" + process.pid), join(work, "..", "dshe-sessions-" + process.pid)]) rmSync(path, { recursive: true, force: true });
}
