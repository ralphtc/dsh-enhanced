import { appendPluginRecord } from "@deepseek-ai/dsh-session-store";
import { bindUiPreferences } from "../lib/ui-preferences.js";
import { registerTaskQuality } from "../lib/task-quality.js";
// Real native loop, compaction and adapter; inference is a deterministic in-memory oracle.
// Never contacts a model, host session, sensor, or GPU.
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
import Tools from "@deepseek-ai/dsh-tools";
import * as NativeToolRegistry from "@deepseek-ai/dsh-tool-registry-native";
import Prompt from "@deepseek-ai/dsh-system-prompt";
import Commands from "@deepseek-ai/dsh-commands";
import Jobs from "@deepseek-ai/dsh-jobs-local";
import SessionController from "@deepseek-ai/dsh-api-session-controller";
import Typert from "@deepseek-ai/dsh-typert-registry";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai/models";
import Engine, { nativePressure } from "../lib/compaction.js";
import { bindPreferences } from "../lib/compaction-preferences.js";
import { registerUserWords, userWords, messageCounts, composeUserWords, USER_WORDS_SOURCE, USER_WORDS_MAX_CHARS } from "../lib/user-words.js";

// Unit: which words count as the user's own.
const reply = (answers, questions = []) => ({ type: "user/message", data: { source: { kind: "user-question-reply" }, content: [{ type: "text", text: JSON.stringify({ kind: "answer_to_pending_question", questions, answers }) }] } });
assert.equal(userWords({ type: "user/message", data: { source: { kind: "user" }, content: [{ type: "text", text: " Always use Native. " }, { type: "image" }] } }), "Always use Native.");
assert.equal(userWords(reply([{ id: "a", selected: ["Approve"] }])), "");
assert.equal(userWords(reply([{ id: "a", selected: [], custom: "Use 20 skills" }], [{ id: "a", header: "Skills" }])), '(answering "Skills") Use 20 skills');
assert.equal(userWords({ type: "user/message", data: { source: { kind: "user-question-reply" }, content: [{ type: "text", text: "not json" }] } }), "");
for (const kind of ["agent-instructions", "compact-checkpoint", "runtime-context", USER_WORDS_SOURCE]) assert.equal(userWords({ type: "user/message", data: { source: { kind }, content: [{ type: "text", text: "x" }] } }), "");
const fake = (texts, visible) => {
	const events = texts.map((text, seq) => ({ seq, time: Date.UTC(2026, 10, 2, 12, seq), type: "user/message", data: { source: { kind: "user" }, content: [{ type: "text", text }] } }));
	return { seq: events.length, eventAt: seq => events[seq], surface: { nodes: visible } };
};
assert.equal(composeUserWords(fake(["a", "b"], [0, 1])), undefined);
{
	const events=[{type:"user/message",data:{source:{kind:"user"},content:[{type:"text",text:"original"}]}},
		...Array(4000).fill({type:"tool/result",data:{}}),{type:"user/message",data:{source:{kind:USER_WORDS_SOURCE,through:0}}}];
	let reads=0;
	const session={seq:events.length,eventAt:i=>{reads++;return events[i]},surface:{nodes:Array.from({length:4001},(_,i)=>i+1)}};
	assert.equal(composeUserWords(session),undefined);
	reads=0;
	assert.equal(composeUserWords(session),undefined);
	assert.equal(reads,0);
	session.surface.nodes.pop();
	assert.match(composeUserWords(session).content[0].text,/original/);
	session.surface.nodes.push(0);
	assert.equal(composeUserWords(session),undefined);
}
// Three ~626-character lines against a 1300-character bound: only the oldest goes.
const bounded = composeUserWords(fake(["a".repeat(600), "b".repeat(600), "c".repeat(600), "visible"], [3]), 1300).content[0].text;
assert(bounded.includes("(1 earliest messages omitted for length.)") && !bounded.includes("aaaa") && bounded.includes("[2026-11-02 12:01 UTC] bbbb") && !bounded.includes("visible"));
{
	const original = "First requirement" + "🐙".repeat(2500) + "Final correction";
	assert(composeUserWords(fake([original], [])).content[0].text.includes(original));
	const notice = composeUserWords(fake([original], []),24000,false).content[0].text;
	const body = notice.split(" UTC] ")[1].split("\n\nCounted")[0];
	assert(body.startsWith("First requirement") && body.endsWith("Final correction"));
	assert.match(body, /middle omitted/);
	assert(body.length <= 2000 && body.isWellFormed());
	const short = composeUserWords(fake([original], []), 140);
	assert(short.content[0].text.split("\n\n")[1].length <= 140);
	assert.equal(composeUserWords(fake([original], []), 10), undefined);
	const exact = "x".repeat(2000);
	assert(composeUserWords(fake([exact], [])).content[0].text.includes(exact));
}
{
	const long = composeUserWords(fake(["old", "new", "z".repeat(5000)], []), 2200);
	assert.match(long.content[0].text, /Messages with a middle section omitted: 1/);
	assert.doesNotMatch(long.content[0].text, /verbatim|authoritative record/);
	assert.equal(composeUserWords(fake(["a".repeat(600),"b".repeat(600),"c".repeat(600)], []),1300).source.summary, "Restored 2 earlier messages after compaction");
	// Large pastes share the space. The short rule from the start of the chat stays whole.
	const pastes = Array.from({ length: 13 }, (_, i) => "Part " + i + " " + "p".repeat(100000));
	const shared = composeUserWords(fake(["Finish every reply with DONE.", ...pastes, "Use tabs."], [])).content[0].text;
	assert(shared.includes("UTC] Finish every reply with DONE.\n") && shared.includes("UTC] Use tabs."));
	assert.doesNotMatch(shared, /omitted for length/); assert.match(shared, /Messages with a middle section omitted: 13\./);
	for (let i = 0; i < 13; i++) assert(shared.includes("] Part " + i + " p"));
	assert(shared.length <= USER_WORDS_MAX_CHARS + 400 && shared.length > USER_WORDS_MAX_CHARS * .9);
	// Too many to share: the newest stay and the note says how many are missing.
	const crowd = composeUserWords(fake(Array.from({ length: 60 }, (_, i) => "Item " + i + " " + "q".repeat(3000)), [])).content[0].text;
	assert.match(crowd, /\(\d+ earliest messages omitted for length\.\)/); assert(crowd.includes("] Item 59 ") && !crowd.includes("] Item 0 "));
	assert(crowd.length <= USER_WORDS_MAX_CHARS + 400);
	const variants = ["A","a","x  y","x y"];
	assert.match(messageCounts(fake(variants,[])), /No exact text repeats/);
	const repeats = Array.from({length:7}, (_,i) => "sample " + i);
	const summary = messageCounts(fake([...repeats,...repeats,repeats[0]],[]));
	assert.match(summary, /Distinct texts repeated: 7\. Additional occurrences: 8/);
	assert.doesNotMatch(summary,/sample|only these/);
}
{
	// DSH can quote recent messages inside its checkpoint. Exact quotes stay in view.
	const said = (seq, text) => ({ seq, type: "user/message", data: { source: { kind: "user" }, content: [{ type: "text", text }] } });
	const checkpoint = (seq, quote) => ({ seq, type: "user/message", data: { source: { kind: "compact-checkpoint" }, content: [
		{ type: "text", text: "Checkpoint.\n\n<summary>" }, { type: "text", text: "Work so far." },
		{ type: "text", text: "</summary>\n\n<recent-messages>\n" + quote + "\n</recent-messages>" }] } });
	const session = (events, nodes) => ({ seq: events.length, eventAt: seq => events[seq], surface: { nodes } });
	const events = [said(0, "Use metric units."), said(1, "Keep the header"), said(2, "Look at this"),
		checkpoint(3, "[User] Keep the header\n\n[Assistant] Sure.\n\n[User] Look at this\n[image: a.png]")];
	const partial = composeUserWords(session(events, [3])).content[0].text;
	assert(partial.includes("Use metric units.") && !partial.includes("Keep the header") && !partial.includes("Look at this"));
	assert.equal(composeUserWords(session([events[1], events[2], { ...events[3], seq: 2 }].map((event, seq) => ({ ...event, seq })), [2])), undefined);
	// Once that checkpoint is itself replaced, its quotes are gone and the words return.
	const later = composeUserWords(session([...events, checkpoint(4, "[Assistant] Done.")], [4])).content[0].text;
	for (const text of ["Use metric units.", "Keep the header", "Look at this"]) assert(later.includes(text));
	// A longer message that merely starts the same is a different message.
	const longer = [said(0, "Keep the header"), checkpoint(1, "[User] Keep the header out of the export.")];
	assert.match(composeUserWords(session(longer, [1])).content[0].text, /Keep the header/);
	// The same tags typed by the user are the user's words, not a checkpoint.
	for (const kind of ["runtime-context", "agent-instructions", "other-plugin", undefined]) {
		const sample = checkpoint(1, "[User] Alpha rule");
		sample.data.source = { kind };
		assert.match(composeUserWords(session([said(0, "Alpha rule"), sample], [1])).content[0].text, /Alpha rule/);
	}
	const typed = [said(0, "Alpha rule"), said(1, "<recent-messages>\n[User] Alpha rule\n</recent-messages>")];
	assert.match(composeUserWords(session(typed, [1])).content[0].text, /Alpha rule/);
}
console.log("PASS words still quoted in a visible checkpoint are not restored a second time");
console.log("PASS only the user's own text and typed answers are kept, oldest first out when over the bound, each message clipped");

const target = { provider: "user-words-fixture", model: "local-oracle" };
const model = { ...target, id: target.model, name: target.model, api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 180000, maxTokens: 40000,
	reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const calls = [], plans = [], warnings = [];
const provider = createProvider({ id: target.provider, baseUrl: model.baseUrl, models: [model],
	auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } },
	api: { stream() { throw Error("Unexpected provider method"); }, streamSimple(model, context, options) {
		// Native compaction asks for a checkpoint as many times as it needs; answer those itself.
		const last = context.messages.at(-1)?.content;
		const lastText = typeof last === "string" ? last : (last ?? []).map(block => block.text ?? "").join("");
		const summary = lastText.includes("CONTEXT CHECKPOINT COMPACTION") || lastText.startsWith("You are now acting as a compaction engine");
		const plan = summary ? { text: "Summary: the user wants applications filled in." } : plans.shift(); assert(plan, "unexpected model request");
		if (!summary) calls.push({ plan, context, options });
		return { async *[Symbol.asyncIterator]() {
			const content = [{ type: "text", text: plan.text ?? "Done." }];
			const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, content, stopReason: plan.limit ? "length" : "stop", timestamp: Date.now(),
				usage: { input: plan.input ?? 1000, output: plan.output ?? 100, cacheRead: 0, cacheWrite: 0, totalTokens: (plan.input ?? 1000) + (plan.output ?? 100), cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			yield { type: "text_start", contentIndex: 0, partial: message };
			yield { type: "text_delta", contentIndex: 0, delta: content[0].text, partial: message };
			yield { type: "text_end", contentIndex: 0, content: content[0].text, partial: message };
			options.signal.throwIfAborted();
			yield { type: "done", reason: message.stopReason, message };
		} };
	} } });
const profiles = new Map([[target.provider, { piProvider: provider, modelErrors: new Map(), configuredMaxTokens: new Map([[target.model, 40000]]), streamIdleTimeoutMs: 10000 }]]);
const adapter = new PiAiAdapter({ profiles: () => profiles, resolveApiKey: async () => "fixture" });
const ctx = new Context(), fibers = [], handles = [];
const log = { info() {}, debug() {}, warn(line) { warnings.push(line); }, error(line) { warnings.push(line); } };
ctx.reflect.provide("logger", Object.assign(() => log, log));
const mount = async (plugin, config) => { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); };
const user = text => createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text }] });
const settle = async agent => { await agent.whenIdle(); await new Promise(r => setTimeout(r, 30)); await agent.whenIdle(); };
const events = agent => Array.from({ length: agent.session.seq }, (_, seq) => agent.session.eventAt(seq));
const sent = call => JSON.stringify(call.context.messages);
const unbind = bindPreferences({ read: () => ({ enabled: true, ceilingPercent: 90 }), async write() {} });
try {
	for (const plugin of [Sessions, SessionData, Projections, SessionQuery, Llm, Meter, Agents, Tools, NativeToolRegistry, Prompt, Commands, Jobs, Typert]) await mount(plugin);
	ctx.llm.registerAdapter([target.provider], adapter);
	ctx.reflect.provide("agentDefaultModel", { currentSelection: () => target, async saveSelection() {} });
	ctx.reflect.provide("attachments", { imageLimits: { maxImages: 10, maxImageBytes: 1000000, maxTotalImageBytes: 10000000 } });
	ctx.reflect.provide("fileUploads", { registerAgentResolver() { return () => {}; } });
	ctx.reflect.provide("fs", {}); ctx.reflect.provide("remoteAccess", { allows: () => true });
	ctx.reflect.provide("typertGateway", { getPendingRemoteEvents: () => [] });
	ctx.reflect.provide("workspaceRegistry", { archivedSessionIds: [], pinnedSessionIds: [], list: () => [] });
	await mount(Engine, { thresholdRatio: nativePressure ? .7 : .9, headroomTokens: 4096, maxTokens: 16384 });
	await mount(Loop); await mount(SessionController);
	registerUserWords(ctx);
	registerTaskQuality(ctx, appendPluginRecord);
	const handle = await ctx.agents.create({ sessionId: "rules", agentOptions: { ...target, maxTokens: 40000 } }); handles.push(handle);
	const agent = handle.agent;
	const rule = "Always set every language to Native, English included.";
	// A realistic first turn: the rule plus enough work that summarizing it saves space.
	plans.push({ text: "Noted. " + "Filled the profile section. ".repeat(400) }); agent.followup(user(rule)); await settle(agent);
	assert(!sent(calls.at(-1)).includes("The user's own messages"));
	console.log("PASS nothing is added before a compaction has replaced any user message");

	// Grow the context past DSH's threshold (its own token meter) so it compacts natively.
	const compactAndAsk = async (ask, answer) => {
		const before = events(agent).filter(e => e.type === "compaction/summary").length;
		plans.push({ text: "Earlier completed work. ".repeat(15000), output: 100000 }); agent.followup(user("Build a substantial history")); await settle(agent);
		plans.push({ text: "More work. ".repeat(5000), input: 101000, output: 40000 }); agent.followup(user("Keep going")); await settle(agent);
		plans.push({ text: answer }); agent.followup(user(ask)); await settle(agent);
		assert(events(agent).filter(e => e.type === "compaction/summary").length > before, "the history must compact natively");
		assert.equal(calls.at(-1).plan.text, answer);
		return calls.at(-1);
	};
	const criteria = async input => (await ctx.commands.execute(agent, "/criteria" + input, [], new AbortController().signal)).result;
	assert.equal((await criteria(" set Preserve the footer")).kind, "success");
	assert.equal((await criteria(" exclude External assets")).kind, "success");
	agent.session.append("todo/write", { todos: [{ content: "Inspect export", status: "pending" }] });
	const first = await compactAndAsk("Fill in the next form.", "Filled with Native for every language.");
	assert.equal(sent(first).split(rule).length - 1, 1);
	const restored = events(agent).filter(e => e.type === "user/message" && e.data.source.kind === USER_WORDS_SOURCE);
	for (const asked of ["Build a substantial history", "Keep going"]) assert.equal(sent(first).split(asked).length - 1, 1, asked + " reaches the model once");
	assert.equal(restored.length, 1); assert(restored[0].data.content[0].text.length <= USER_WORDS_MAX_CHARS + 400);
	plans.push({ text: "Next one done." }); agent.followup(user("And the next.")); await settle(agent);
	assert.equal(events(agent).filter(e => e.type === "user/message" && e.data.source.kind === USER_WORDS_SOURCE).length, 1);
	console.log("PASS after a real compaction the user's earlier rule reaches the model verbatim, once, and is not repeated while still visible");

	const second = await compactAndAsk("Fill in another form.", "Done again.");
	assert.match(sent(second), /Preserve the footer/);
	assert.match(sent(second), /External assets/);
	assert.match(sent(second), /Inspect export/);
	assert.equal((await criteria(" clear")).kind, "success");
	assert.doesNotMatch((await criteria("")).text, /Preserve the footer|External assets/);
	assert.equal(sent(second).split(rule).length - 1, 1);
	assert.equal(sent(second).split("The user's own messages from earlier").length - 1, 1);
	console.log("PASS a later compaction restores the words again from the log, never nesting an earlier restore inside the new one");

	const correction = "Correction: keep the language fields empty.";
	assert.equal((await criteria(" set Keep the new layout")).kind, "success");
	plans.push({ text: "Noted." }); agent.followup(user(correction)); await settle(agent);
	for (let i=0; i<5; i++) {
		const text = sent(await compactAndAsk("Continue section "+i, "Section done."));
		for (const marker of [rule, correction, "Keep the new layout", "The user's own messages from earlier"])
			assert.equal(text.split(marker).length-1, 1, marker);
		assert.doesNotMatch(text, /Preserve the footer|External assets/);
	}
	const disable = bindUiPreferences({
		read: () => ({ quality:{tasks:false, evidence:false, restore:false, reminders:false} }),
		readFeatures: () => ({ restoreMessages:false })
	});
	try {
		const before = agent.session.seq;
		await compactAndAsk("Continue with reminders disabled", "Done.");
		const notices = events(agent).slice(before).filter(e => e.type === "user/message" &&
			[USER_WORDS_SOURCE, "dsh-enhanced-task-review"].includes(e.data.source.kind));
		assert.equal(notices.length, 0);
	} finally { disable(); }
	console.log("PASS eight native cycles respect corrections, pin replacement and disabled reminders");
} finally {
	unbind(); for (const handle of handles.reverse()) await handle.dispose(); for (const fiber of fibers.reverse()) await fiber.dispose();
}
