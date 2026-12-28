// The per-model subagent limit through the real DSH loop, subagent manager, workflow engine and
// signed-in web route. The model is scripted; no GPU or network is used.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootNativeWebHost } from "./native-web-host.mjs";

const work = realpathSync(mkdtempSync(join(tmpdir(), "dshe-limits-"))), sessions = join(work, "..", "dshe-limit-sessions-" + process.pid);
const host = await bootNativeWebHost(), { ctx, imp } = host;
const D = "@deepseek-ai/", fibers = [], handles = [];
const mount = async (name, config) => { const module = await imp(D + name), fiber = ctx.plugin(module.default ?? module, config); fibers.push(fiber); await fiber.await(); };
const { createUserMessage } = await imp(D + "dsh-llm"), { PiAiAdapter } = await imp(D + "dsh-llm-pi-ai");
const { createProvider } = await import("@earendil-works/pi-ai/models");

const provider = "limit-oracle", A = { provider, model: "model-a" }, B = { provider, model: "model-b" };
const row = id => ({ provider, id, name: id.toUpperCase(), api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 200000, maxTokens: 32768, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
const models = [row(A.model), row(B.model)];
const textOf = message => typeof message.content === "string" ? message.content : message.content.filter(b => b.type === "text").map(b => b.text).join("\n");
// The adapter may declare tools in one list or as changes along the conversation.
const offered = context => { const names = new Set((context.tools ?? []).map(tool => tool.name)); for (const message of context.messages) { for (const tool of message.toolsAdded ?? []) names.add(tool.name); for (const tool of message.toolsRemoved ?? []) names.delete(tool.name); } return [...names]; };
const script = [], requests = []; let working = 0, peak = 0, finish = [];
const oracle = createProvider({ id: provider, baseUrl: models[0].baseUrl, models, auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } }, api: {
	stream() { throw Error("Unexpected provider method"); },
	streamSimple(m, context, options) {
		const child = context.messages.some(message => message.role === "user" && textOf(message).includes("CHILD TASK"));
		if (!child) requests.push({ model: m.id, tools: offered(context), system: [context.systemPrompt ?? "", ...context.messages.filter(message => message.role === "system").map(textOf)].join("\n"), messages: structuredClone(context.messages) });
		const next = child ? "Child done." : script.shift() ?? "Done.", calls = Array.isArray(next) ? next : null;
		const content = calls ? calls.map((call, i) => ({ type: "toolCall", id: `call-${requests.length}-${i}`, name: call.name, arguments: call.arguments })) : [{ type: "text", text: next }];
		const message = { role: "assistant", api: m.api, provider: m.provider, model: m.id, content, stopReason: calls ? "toolUse" : "stop", timestamp: Date.now(), usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		return { async *[Symbol.asyncIterator]() {
			if (child) {
				peak = Math.max(peak, ++working);
				try { await new Promise((resolve, reject) => { finish.push(resolve); options.signal?.addEventListener("abort", () => reject(options.signal.reason), { once: true }); }); } finally { working--; }
			}
			for (const [contentIndex, block] of content.entries()) {
				if (calls) { yield { type: "toolcall_start", contentIndex, partial: message }; yield { type: "toolcall_end", contentIndex, toolCall: block, partial: message }; }
				else { yield { type: "text_start", contentIndex, partial: message }; yield { type: "text_delta", contentIndex, delta: next, partial: message }; yield { type: "text_end", contentIndex, content: next, partial: message }; }
			}
			yield { type: "done", reason: message.stopReason, message };
		} };
	}
} });
const adapter = new PiAiAdapter({ profiles: () => new Map([[provider, { piProvider: oracle, modelErrors: new Map(), configuredMaxTokens: new Map(models.map(m => [m.id, 32768])), streamIdleTimeoutMs: 60000 }]]), resolveApiKey: async () => "fixture" });
const events = session => Array.from({ length: session.seq }, (_, n) => session.eventAt(n));
const until = async (test, label) => { for (let i = 0; i < 400; i++) { const value = await test(); if (value) return value; await new Promise(done => setTimeout(done, 25)); } throw Error("Timed out: " + label); };
const pause = ms => new Promise(done => setTimeout(done, ms));

try {
	for (const name of ["dsh-session-store", "dsh-session-data-persisted", "dsh-session-projection", "dsh-storage", "dsh-storage-json", "dsh-storage-domain", "dsh-llm", "dsh-token-meter", "dsh-agent", "dsh-tools", "dsh-tool-registry-native", "dsh-system-prompt", "dsh-commands", "dsh-jobs-local"]) await mount(name, { "dsh-storage-json": { root: join(work, "storage") }, "dsh-storage-domain": { backend: "json" } }[name]);
	await mount("dsh-session-persistence-jsonl", { root: sessions, compression: "zstd" });
	await mount("dsh-sandbox-policy", { mode: "workspace-write", workspaceRoot: work });
	await mount("dsh-fs-sandbox", { cwd: work });
	await mount("dsh-working-directory", { defaultDirectory: work });
	await mount("dsh-subprocess-local", {}); await mount("dsh-sandbox-local", {});
	await mount("dsh-agent-loop"); await mount("dsh-subagent", {}); await mount("dsh-subagent-spawn-in-process", {});
	await mount("dsh-tool-subagent", { provider: "spawn", toolName: "subagent" });
	let workflows = true;
	try { require.resolve("@deepseek-ai/dsh-workflow-ptc"); } catch (error) {
		if (error.code !== "MODULE_NOT_FOUND") throw error;
		workflows = false;
	}
	if (workflows) {
		await mount("dsh-ptc-runtime-node", {}); await mount("dsh-workflow-ptc", { provider: "spawn" }); await mount("dsh-tool-workflow", {});
	}
	ctx.llm.registerAdapter([provider], adapter);
	const { registerSubagentLimits, SubagentLimits } = await import("../lib/subagent-limits.js");
	const sendJson = (res, status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
	const readBody = async req => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks); };
	const plugin = { name: "limits-under-test", inject: ["webServer"], apply(scope) { registerSubagentLimits(scope, { sendJson, readBody }); } };
	let mounted = ctx.plugin(plugin); fibers.push(mounted); await mounted.await();

	const cookie = await host.signIn(), headers = { cookie, "x-dsh-enhanced": "1", origin: host.origin, "sec-fetch-site": "same-origin", "content-type": "application/json" };
	const url = host.origin + "/dsh-enhanced/subagent-limits";
	const get = async () => (await fetch(url, { headers })).json();
	await until(async () => (await fetch(url, { headers })).status === 200, "route");
	const set = async (target, enabled, max) => { const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ ...target, enabled, max }) }); const body = await res.json(); assert.equal(res.status, 200, JSON.stringify(body)); return body; };
	const handle = await ctx.agents.create({ sessionId: "limit-main", cwd: work, sessionMeta: { cwd: work }, agentOptions: { ...A, maxTokens: 32768 } });
	handles.push(handle);
	const { agent } = handle;
	const say = () => agent.followup(createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text: "go" }] }));
	const turn = async (...steps) => { script.push(...steps); const from = agent.session.seq; say(); await agent.whenIdle(); return events(agent.session).slice(from); };
	const results = list => list.filter(event => event.type === "tool/result").map(event => textOf(event.data.message));
	const spawn = n => Array.from({ length: n }, (_, i) => ({ name: "subagent", arguments: { description: "job " + i, prompt: "CHILD TASK " + i } }));
	const workflow = n => [{ name: "workflow", arguments: { script: `return await parallel(${JSON.stringify(Array.from({ length: n }, (_, i) => "CHILD TASK w" + i))}.map(p => () => agent(p)));`, meta: { name: "fan-out", description: "test" } } }];
	const children = () => ctx.agents.list().filter(other => other.session.header.origin === "subagent");
	const drain = async () => { for (let i = 0; i < 400 && (children().length || agent.phase?.kind === "running"); i++) { finish.splice(0).forEach(go => go()); await pause(25); } await agent.whenIdle(); assert.equal(children().length, 0); };
	const told = () => requests.at(-1).messages.filter(message => message.role === "user").map(textOf).flatMap(text => text.match(/Maximum number of agents[^\n]*/g) ?? []);

	// Nothing saved: DSH's own behaviour and no added text.
	const untouched = results(await turn(spawn(3)));
	assert.equal(untouched.filter(text => /Not started/.test(text)).length, 0, untouched.join("\n")); assert.deepEqual(told(), []);
	assert.match(requests.at(-1).system, /limit of all the subagents is 8\./); const stock = requests.at(-1).system;
	await drain();
	assert.deepEqual((await get()).providers, [{ id: provider, name: (await get()).providers[0].name, models: [{ id: "model-a", name: "MODEL-A" }, { id: "model-b", name: "MODEL-B" }] }]);
	console.log("PASS an unset model keeps DSH's behaviour");

	// Several starts in one reply cannot slip past the maximum.
	await set(A, true, 3); peak = 0;
	const batch = results(await turn(spawn(4)));
	assert.equal(batch.length, 4); assert.equal(batch.filter(text => /Not started: agents running, including the main agent: 3\. Maximum: 3\./.test(text)).length, 2, batch.join("\n"));
	assert.deepEqual(told(), ["Maximum number of agents running at once with the current model, including the main agent: 3."]);
	const advice = () => requests.at(-1).messages.filter(message => /Start independent delegations/.test(textOf(message)));
	assert.equal(advice().length, 1, "DSH's delegation advice is not repeated because of the limit");
	assert.equal(children().length, 2); assert.equal(peak, 2);
	await drain();
	const again = results(await turn(spawn(1))); assert.doesNotMatch(again[0], /Not started/, "a finished agent frees its place"); await drain();
	console.log("PASS the maximum holds for a batch and frees up afterwards");

	// A setting changed mid-chat is told once, and only its new value counts.
	await set(A, true, 4); await turn("ok"); assert.equal(told().at(-1), "Maximum number of agents running at once with the current model, including the main agent: 4.");
	const count = told().length; await turn("ok"); assert.equal(told().length, count, "an unchanged number is not repeated");
	assert.equal(requests.at(-1).system, stock, "a new number leaves the instructions, and so the prompt cache, alone");
	// A new chat starts with a single number: this model's.
	const fresh = await ctx.agents.create({ sessionId: "limit-fresh", cwd: work, sessionMeta: { cwd: work }, agentOptions: { ...A, maxTokens: 32768 } }); handles.push(fresh);
	const greet = async () => { fresh.agent.followup(createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text: "go" }] })); await fresh.agent.whenIdle(); };
	const numbered = stock.replace("limit of all the subagents is 8.", "limit of all agents, including the main agent, is 4.");
	await greet(); assert.equal(requests.at(-1).system, numbered); assert.deepEqual(told(), [], "a new chat needs no extra line");
	await greet(); assert.equal(advice().length, 1); assert.deepEqual(told(), []);
	// A model without its own setting is still told its number after a switch.
	fresh.agent.model.select(B); await greet(); assert.equal(told().at(-1), "Maximum number of agents running at once with the current model, including the main agent: 9."); assert.equal(advice().length, 1);
	fresh.agent.model.select(A); await greet(); await greet(); assert.equal(told().at(-1), "Maximum number of agents running at once with the current model, including the main agent: 4."); assert.equal(told().length, 2); assert.equal(requests.at(-1).system, numbered);
	// A model that is off, or on with a maximum of 1, gets no tools, no delegation advice and no line in a new chat.
	for (const [sessionId, enabled, max] of [["limit-alone", false, null], ["limit-one", true, 1]]) {
		await set(B, enabled, max);
		const alone = await ctx.agents.create({ sessionId, cwd: work, sessionMeta: { cwd: work }, agentOptions: { ...B, maxTokens: 32768 } }); handles.push(alone);
		alone.agent.followup(createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text: "go" }] })); await alone.agent.whenIdle();
		assert.deepEqual(told(), []); assert.equal(advice().length, 0); assert.deepEqual(requests.at(-1).tools.filter(name => /subagent|workflow/.test(name)), []);
	}
	// The other model has its own number, and the switch itself brings it.
	await set(B, false, null); agent.model.select(B); await turn("ok");
	assert.equal(requests.at(-1).model, "model-b"); assert.equal(told().at(-1), "Maximum number of agents running at once with the current model, including the main agent: 1.");
	assert.deepEqual(requests.at(-1).tools.filter(name => /subagent|workflow/.test(name)), []);
	for (const [enabled, max] of [[true, 1], [false, null]]) { // Off and a maximum of 1 both refuse a start the model tries anyway.
		await set(B, enabled, max); await turn("ok"); assert.deepEqual(requests.at(-1).tools.filter(name => /subagent|workflow/.test(name)), []);
		const refused = results(await turn(spawn(1), ...(workflows ? [workflow(1)] : []))); assert.equal(refused.length, workflows ? 2 : 1); assert.equal(children().length, 0); assert.ok(refused.every(text => /Not started|[Uu]nknown|not available/.test(text)), refused.join("\n"));
	}
	agent.model.select(A); await turn("ok");
	assert.equal(told().at(-1), "Maximum number of agents running at once with the current model, including the main agent: 4."); assert.ok(requests.at(-1).tools.includes("subagent") && requests.at(-1).tools.includes("workflow") === workflows);
	console.log("PASS a model switch and a changed setting both reach the agent");

	if (workflows) {
		// A workflow's agents take turns instead of failing.
		await set(A, true, 3); peak = 0; script.push(workflow(5)); const from = agent.session.seq; say();
		await until(() => working === 2, "first workflow agents"); await pause(200); assert.equal(working, 2);
		await drain();
		const flow = results(events(agent.session).slice(from)); assert.equal(peak, 2); assert.equal(flow[0].match(/Child done\./g)?.length, 5, flow.join("\n"));
		console.log("PASS workflow agents wait for a free place");

		// Stopping the turn releases the agents still waiting.
		script.push(workflow(4)); say(); await until(() => working === 2, "workflow to stop"); agent.cancel({ kind: "user" }); await agent.whenIdle(); await until(() => children().length === 0, "stopped agents"); script.length = 0;
		// So does closing the chat they belong to.
		{
			const other = await ctx.agents.create({ sessionId: "limit-closed", cwd: work, sessionMeta: { cwd: work }, agentOptions: { ...A, maxTokens: 32768 } });
			script.push(workflow(4)); other.agent.followup(createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text: "go" }] }));
			await until(() => working === 2, "workflow to close"); await other.dispose(); await until(() => children().length === 0 && working === 0, "closed agents"); script.length = 0; finish.length = 0;
		}
		// Turning it off while a workflow runs lets running agents finish and starts no more.
		peak = 0; script.push(workflow(4)); const mid = agent.session.seq; say(); await until(() => working === 2, "workflow before off"); await set(A, false, null); await drain();
		assert.equal(events(agent.session).slice(mid).filter(event => event.type === "tool/result").length, 1); assert.equal(peak, 2);
		console.log("PASS stop and off leave nothing waiting");
	} else await set(A, false, null);

	// The user's own actions have no calling agent and are not limited by the model's setting.
	const own = await ctx.subagents.startActivation({ provider: "spawn", label: "mine", parent: agent, delivery: "caller", signal: new AbortController().signal, prompt: [{ type: "text", text: "CHILD TASK mine" }] });
	assert.equal(children().length, 1); await until(() => finish.length, "own agent"); finish.splice(0).forEach(go => go()); await own.result; await until(() => !children().length, "own agent end");
	console.log("PASS the user's own agents still start");

	// What a chat was told is read back from its log, up to the last compaction, which starts it afresh.
	{
		const text = "Advice. The concurrency limit of all agents, including the main agent, is 4. More.", section = { name: "tool:subagent", contentIndex: 0 };
		const said = { type: "system/message", data: { message: { source: { sections: [section], reset: true }, content: [{ text }] } } }, line = { type: "user/message", data: { source: { sections: [{ name: "dsh-enhanced:agent-limit" }] } } };
		const log = list => ({ seq: list.length, eventAt: n => list[n] }), limits = new SubagentLimits({ subagents: { maxActiveSubagents: 8 } }, () => [{ ...A, enabled: true, max: 3 }]);
		const sentence = "The concurrency limit of all agents, including the main agent, is 4.";
		assert.deepEqual(limits.known(log([said, line])), { sentence, told: true }); assert.deepEqual(limits.known(log([said, line, { type: "compaction/summary" }])), { sentence: "", told: false });
		const chat = log([said]), stockText = "Advice. The concurrency limit of all the subagents is 8. More.", prompt = () => limits.instructions({ sections: [{ name: "tool:subagent", text: stockText }] }, { session: chat, modelSelection: A }).sections[0].text;
		assert.equal(prompt(), text, "a running chat keeps its sentence"); limits.observe(chat, { type: "compaction/summary" }); assert.equal(prompt(), text.replace("4", "3"), "a compacted chat gets the current number");
		assert.equal(limits.instructions({ sections: [{ name: "tool:subagent", text: "Reworded without a number." }] }, { modelSelection: A }).sections[0].text, "Reworded without a number."); assert.equal(limits.stated, false);
	}
	console.log("PASS a chat's own record decides what it still has to be told");

	// Route rules, reset, and a clean unload.
	assert.equal((await fetch(url)).status, 401);
	for (const body of [{ ...A, enabled: true, max: 0 }, { ...A, enabled: true, max: 1.5 }, { ...A, enabled: true }, { ...A, enabled: true, max: 2, extra: 1 }]) assert.equal((await fetch(url, { method: "POST", headers, body: JSON.stringify(body) })).status, 400);
	assert.equal((await fetch(url, { method: "POST", headers: { ...headers, "x-dsh-enhanced": "0" }, body: "{}" })).status, 403);
	assert.deepEqual((await get()).saved, [{ ...B, enabled: false, max: null }, { ...A, enabled: false, max: null }]);
	await mounted.dispose(); assert.ok(ctx.tools.getAll(agent).some(tool => tool.name === "subagent"), "unloading gives the tools back");
	mounted = ctx.plugin(plugin); fibers.push(mounted); await mounted.await(); await until(async () => (await fetch(url, { headers })).status === 200, "route again");
	assert.ok(!ctx.tools.getAll(agent).some(tool => tool.name === "subagent"), "saved settings return after a reload");
	await set(A, true, null); assert.deepEqual((await set(B, true, null)).saved, []); await turn("ok"); assert.ok(requests.at(-1).tools.includes("subagent"));
	console.log("PASS validation, reset and reload");
} finally {
	finish.forEach(go => go());
	for (const handle of handles) await handle.dispose?.();
	for (const fiber of fibers.reverse()) await fiber.dispose?.();
	await host.dispose();
	for (const path of [work, sessions]) rmSync(path, { recursive: true, force: true });
}
