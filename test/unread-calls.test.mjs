// An answer that is really a broken tool call: recognised for any model's notation, and asked for once more in DSH's
// real agent loop. The model is a script; nothing contacts a server.
import assert from "node:assert/strict";
import { Context } from "@deepseek-ai/cordis";
import Sessions from "@deepseek-ai/dsh-session-store";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import Projections from "@deepseek-ai/dsh-session-projection";
import SessionQuery from "@deepseek-ai/dsh-session-query";
import Llm, { createUserMessage } from "@deepseek-ai/dsh-llm";
import Meter from "@deepseek-ai/dsh-token-meter";
import Agents from "@deepseek-ai/dsh-agent";
import Loop from "@deepseek-ai/dsh-agent-loop";
import Tools, { defineTool } from "@deepseek-ai/dsh-tools";
import * as NativeToolRegistry from "@deepseek-ai/dsh-tool-registry-native";
import Prompt from "@deepseek-ai/dsh-system-prompt";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai/models";
import { bindUiPreferences } from "../lib/ui-preferences.js";
import { registerUnreadCalls, unreadCall, UNREAD_CALL_SOURCE } from "../lib/unread-calls.js";

const names = ["browser_preview", "write", "shell_exec", "look"];
const BROKEN = '[TOOL_CALLS]browser_preview[ARGS]{"path": "preview/stress.html", "assets_dir": "preview", "size": "}[TOOL_CALLS]browser_preview[ARGS]{"}';
for (const [text, tool] of [
	[BROKEN, "browser_preview"],
	["I'll check it now." + BROKEN, "browser_preview"],
	['shell_exec[ARGS]{"command": "ls"}', "shell_exec"],
	["Now I write the file.\n\n<tool_call>\n<function=write>\n<parameter=path>\na.md\n</parameter>\n<parameter=content>\n```js\nlet a = `b`;\n</parameter>\n</function>\n</tool_call>\n", "write"],
	['<tool_call>\n{"name": "shell_exec", "arguments": {"command": "ls}\n</tool_call>', "shell_exec"],
	['<|DSML|invoke name="write">\n<|DSML|parameter name="path">a</|DSML|parameter>', "write"],
	["```sh\nls\n```\n" + BROKEN, "browser_preview"],
]) assert.equal(unreadCall(text, names), tool, text);
for (const text of [
	"All done: 100 objects render in 0.4 s.", "", "I used browser_preview and write (see above).",
	"The log shows `" + BROKEN + "`", "The log shows:\n```\n" + BROKEN + "\n```", BROKEN + "\n\nThat text means the call was cut off.",
	'[TOOL_CALLS]unknown_tool[ARGS]{"a": 1}', "[look](https://example.com/{id})", "<b>write</b>", '<input name="write">', '{"name": "write"}', "See [1] write {x}",
]) assert.equal(unreadCall(text, names), undefined, text);
assert.equal(unreadCall(BROKEN, []), undefined);
console.log("PASS a broken call is recognised in several notations; explanations, code and ordinary answers are not");

const target = { provider: "unread-fixture", model: "script" };
const model = { ...target, id: target.model, name: target.model, api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 180000, maxTokens: 40000,
	reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const plans = [], calls = [], warnings = []; let runs = 0;
const provider = createProvider({ id: target.provider, baseUrl: model.baseUrl, models: [model],
	auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } },
	api: { stream() { throw Error("Unexpected provider method"); }, streamSimple(_model, context) {
		const plan = plans.shift(); assert(plan, "unexpected model request");
		calls.push(context);
		return { async *[Symbol.asyncIterator]() {
			const content = plan.tool ? [{ type: "toolCall", id: "call-" + calls.length, name: "look", arguments: {} }] : [{ type: "text", text: plan }];
			const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, content, stopReason: plan.tool ? "toolUse" : "stop", timestamp: Date.now(),
				usage: { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 1100, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			if (plan.tool) { yield { type: "toolcall_start", contentIndex: 0, partial: message }; yield { type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial: message }; }
			else { yield { type: "text_start", contentIndex: 0, partial: message }; yield { type: "text_delta", contentIndex: 0, delta: plan, partial: message }; yield { type: "text_end", contentIndex: 0, content: plan, partial: message }; }
			yield { type: "done", reason: message.stopReason, message };
		} };
	} } });
const adapter = new PiAiAdapter({ profiles: () => new Map([[target.provider, { piProvider: provider, modelErrors: new Map(), configuredMaxTokens: new Map([[target.model, 40000]]), streamIdleTimeoutMs: 10000 }]]), resolveApiKey: async () => "fixture" });
const ctx = new Context(), fibers = [];
const log = { info() {}, debug() {}, warn(line) { warnings.push(line); }, error(line) { warnings.push(line); } };
ctx.reflect.provide("logger", Object.assign(() => log, log));
const mount = async (plugin, config) => { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); };
try {
	for (const plugin of [Sessions, SessionData, Projections, SessionQuery, Llm, Meter, Agents, Tools, NativeToolRegistry, Prompt]) await mount(plugin);
	ctx.llm.registerAdapter([target.provider], adapter);
	await mount(Loop);
	registerUnreadCalls(ctx);
	ctx.tools.register(defineTool({ name: "look", description: "In-memory fixture", parameters: {}, output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] }, async execute() { runs++; return "seen"; } }));
	const broken = '[TOOL_CALLS]look[ARGS]{"size": "}[TOOL_CALLS]look[ARGS]{"}';
	/** One turn on the given replies: how often the agent was asked, and how the turn ended. */
	const turn = async (id, ...replies) => {
		const handle = await ctx.agents.create({ sessionId: id, agentOptions: { ...target, maxTokens: 40000 } }), { agent } = handle;
		plans.push(...replies); calls.length = runs = 0;
		agent.followup(createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text: "Check the page" }] }));
		await agent.whenIdle(); await new Promise((r) => setTimeout(r, 30)); await agent.whenIdle();
		const events = Array.from({ length: agent.session.seq }, (_, seq) => agent.session.eventAt(seq));
		assert.equal(plans.length, 0, "every reply was asked for: " + warnings.slice(-2).join("\n"));
		assert.equal(events.findLast((e) => e.type === "turn/end").data.reason.kind, "completed");
		assert.equal(events.filter((e) => e.type === "turn/end").length, 1, "all within the user's one turn");
		const asked = events.filter((e) => e.type === "user/message" && e.data.source.kind === UNREAD_CALL_SOURCE).length;
		await handle.dispose?.();
		return { asked, runs, requests: calls.length };
	};
	assert.deepEqual(await turn("ordinary", { tool: true }, "All fine."), { asked: 0, runs: 1, requests: 2 });
	assert.deepEqual(await turn("broken", { tool: true }, broken, { tool: true }, "All fine."), { asked: 1, runs: 2, requests: 4 });
	assert.match(JSON.stringify(calls[2].messages.at(-1)), /could not be read, so nothing was run/, "the model is told what happened");
	assert.deepEqual(await turn("twice in a row", broken, broken), { asked: 1, runs: 0, requests: 2 });
	assert.deepEqual(await turn("again later", broken, { tool: true }, broken, { tool: true }, "Done."), { asked: 2, runs: 2, requests: 5 });
	const release = bindUiPreferences({ read: () => ({}), readFeatures: () => ({ brokenCalls: false }) });
	assert.deepEqual(await turn("switched off", broken), { asked: 0, runs: 0, requests: 1 }); release();
	assert.deepEqual(warnings, []);
	console.log("PASS a turn ending in a broken call goes on once, runs the repeated call, and stops if that is broken too");
} finally { for (const fiber of fibers.reverse()) await fiber.dispose?.(); }
