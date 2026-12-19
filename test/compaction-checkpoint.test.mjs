// Exercise native checkpoint transactions with a synthetic large-window provider.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Context } from "@deepseek-ai/cordis";
import Sessions from "@deepseek-ai/dsh-session-store";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import Projections from "@deepseek-ai/dsh-session-projection";
import Llm, { createUserMessage, createAssistantMessage } from "@deepseek-ai/dsh-llm";
import Meter from "@deepseek-ai/dsh-token-meter";
import Agents from "@deepseek-ai/dsh-agent";
import Tools from "@deepseek-ai/dsh-tools";
import Prompt from "@deepseek-ai/dsh-system-prompt";
import Commands from "@deepseek-ai/dsh-commands";
import Jobs from "@deepseek-ai/dsh-jobs-local";
import Loop from "@deepseek-ai/dsh-agent-loop";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai/models";
import { buildBaseOptions } from "@earendil-works/pi-ai/api/simple-options";
import Engine, { compactionRegistry, compactionThreshold } from "../lib/compaction.js";
import { bindPreferences } from "../lib/compaction-preferences.js";
import {
	CHECKPOINT_PREAMBLE, SUMMARY_OPEN_TAG, SUMMARY_CLOSE_TAG, checkpointEffort, firstTarget, framedTokens, framingTokens,
	pressureSpanBound, retryableFailure, shorterTarget, spanCost
} from "../lib/compaction-checkpoint.js";

const require = createRequire(import.meta.url);

/* ── the copied framing still matches the installed DSH ─────────────────── */
{
	const source = readFileSync(require.resolve("@deepseek-ai/dsh-compaction-basic"), "utf8");
	for (const text of [CHECKPOINT_PREAMBLE, SUMMARY_OPEN_TAG, SUMMARY_CLOSE_TAG]) assert(source.includes(JSON.stringify(text)), `DSH framing changed: ${text.slice(0, 40)}`);
	assert(source.includes("text: `${CHECKPOINT_PREAMBLE}\\n\\n${SUMMARY_OPEN_TAG}`"), "DSH framing layout changed");
	assert(source.includes("if (framedSummaryTokenCount >= prepared.shadowedRouteTokenCount)"), "DSH's native size guard changed");
	console.log("PASS the copied checkpoint framing and size guard match the installed DSH");
}

/* ── pure policy ────────────────────────────────────────────────────────── */
{
	const efforts = ["off", "low", "medium", "high", "xhigh"];
	assert.equal(checkpointEffort(efforts), "low");
	assert.equal(checkpointEffort(efforts, true), "off");
	assert.equal(checkpointEffort(["off", "low", "high", "xhigh"].map(id => ({ id }))), "low");
	assert.equal(checkpointEffort(["off", "high"]), "high");
	assert.equal(checkpointEffort(["off", "high"], true), "off");
	assert.equal(checkpointEffort(undefined), undefined, "a route without efforts keeps the provider default");
	assert.equal(firstTarget(3068, 100, 16384), 1483);
	assert.equal(firstTarget(400_000, 100, 16384), 8192, "half the cap stays free for thinking");
	assert.equal(firstTarget(300, 100, 16384), 256);
	assert.equal(shorterTarget(1483, 3000), 741);
	assert.equal(shorterTarget(1483, 900), 450);
	assert.equal(retryableFailure(Object.assign(new Error("summarization truncated at the token cap (incomplete checkpoint)"), { code: "MAX_TOKENS" })), "truncated");
	assert.equal(retryableFailure(new Error("summarization produced no text summary content")), "empty");
	assert.equal(retryableFailure(new Error("503 server_error")), null);
	console.log("PASS checkpoint policy: low thinking first, one step lower on retry, span-relative targets");
}

const target = { provider: "sample-provider", model: "sample-model" };
const WINDOW = 245760, REPLY_CAP = 80000;
const model = {
	id: target.model, name: "sample-model", provider: target.provider, api: "openai-completions", baseUrl: "https://invalid.invalid",
	contextWindow: WINDOW, maxTokens: REPLY_CAP, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	reasoning: true, thinkingLevelMap: { off: "none", minimal: null, low: "low", medium: "medium", high: "high", xhigh: "xhigh" }
};
const calls = [], script = [], gates = [];
const lastText = context => { const last = context.messages.at(-1); return typeof last.content === "string" ? last.content : last.content.map(b => b.text ?? "").join(""); };
const provider = createProvider({ id: target.provider, baseUrl: model.baseUrl,
	auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } }, models: [model],
	api: { stream() { throw Error("Unexpected inference"); }, streamSimple(m, context, options) {
		const step = script.shift() ?? { kind: "text", chars: 400 };
		const call = { effort: options.reasoning ?? "off", cap: buildBaseOptions(m, context, options, "fixture").maxTokens, instruction: lastText(context),
			messages: context.messages.length, kind: step.kind };
		const budget = /under (\d+) characters/.exec(call.instruction);
		call.budgetChars = budget ? Number(budget[1]) : undefined;
		calls.push(call);
		return { async *[Symbol.asyncIterator]() {
			if (step.kind === "hold") await new Promise((resolve, reject) => {
				gates.push(resolve);
				options.signal?.addEventListener("abort", () => reject(options.signal.reason), { once: true });
			});
			options.signal?.throwIfAborted();
			const thinking = { type: "thinking", thinking: "Planning the checkpoint." };
			const text = step.kind === "text" || step.kind === "hold" ? "## Primary Request and Intent\n- " + "k".repeat(Math.max(1, step.chars - 34)) : undefined;
			const content = step.kind === "text" || step.kind === "hold" ? [thinking, { type: "text", text }] : [thinking];
			const reason = step.kind === "truncated" ? "length" : "stop";
			const message = { role: "assistant", api: m.api, provider: m.provider, model: m.id, content, stopReason: reason, timestamp: Date.now(),
				usage: { input: 20000, output: 1000, cacheRead: 0, cacheWrite: 0, totalTokens: 21000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			yield { type: "thinking_start", contentIndex: 0, partial: message };
			yield { type: "thinking_delta", contentIndex: 0, delta: thinking.thinking, partial: message };
			yield { type: "thinking_end", contentIndex: 0, content: thinking.thinking, partial: message };
			if (text !== undefined) {
				yield { type: "text_start", contentIndex: 1, partial: message };
				yield { type: "text_delta", contentIndex: 1, delta: text, partial: message };
				yield { type: "text_end", contentIndex: 1, content: text, partial: message };
			}
			yield { type: "done", reason, message };
		} };
	} } });
const profiles = new Map([[target.provider, { piProvider: provider, modelErrors: new Map(), configuredMaxTokens: new Map([[model.id, REPLY_CAP]]), streamIdleTimeoutMs: 10000 }]]);
const adapter = new PiAiAdapter({ profiles: () => profiles, resolveApiKey: async () => "fixture" });

const ctx = new Context(), fibers = [], handles = [], warnings = [];
const log = { info() {}, debug() {}, warn(line) { warnings.push(line); }, error(line) { warnings.push(line); } };
ctx.reflect.provide("logger", Object.assign(() => log, log));
async function mount(plugin, config) { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); }
let prefs = { enabled: true, ceilingPercent: 90 };
const unbind = bindPreferences({ read: () => prefs, async write(next) { prefs = next; } });
const user = text => createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text }] });
const assistant = text => createAssistantMessage({ source: target, content: [{ type: "text", text }] });
const events = session => Array.from({ length: session.seq }, (_, seq) => session.eventAt(seq));
const charsFor = tokens => (tokens - 8) * 4; // one text block: 4 block + 4 role tokens

/**
 * The session state behind each failure: the previous checkpoint is the only
 * span left in front of a large retained tail (the generated big-ben.html),
 * the meter measures past the 161,664-token threshold, and the provider's last
 * prompt was far smaller (code prices high under the 4-chars-per-token
 * heuristic).
 * @param spanTokens - the failed compaction's span ("... >= N" in its error).
 * @param providerPrompt - the provider's last reported prompt tokens.
 */
let sessionCount = 0;
async function failureSession(spanTokens, { providerPrompt = 116774, lastOutput = 1528 } = {}) {
	const handle = await ctx.agents.create({ sessionId: `replay-${++sessionCount}`, agentOptions: { ...target, maxTokens: REPLY_CAP, reasoningEffort: "xhigh" } });
	handles.push(handle);
	const agent = handle.agent, session = agent.session;
	session.append("request/header", { header: { config: { ...target, reasoningEffort: "xhigh", maxTokens: REPLY_CAP } }, reason: "initial" });
	session.append("request/context", { ...target, contextWindow: WINDOW });
	session.append("turn/start", { turn: 1 });
	session.append("user/message", user("Prior checkpoint. " + "c".repeat(charsFor(spanTokens) - 18)), { surfaceOp: "append" });
	const steps = [
		{ text: "h".repeat(160_500 * 4), usage: { inputTokens: 33, cacheReadTokens: 77013, outputTokens: 60914 } },
		{ text: "a".repeat(2000), usage: { inputTokens: 81165, outputTokens: 30791 } },
		{ text: "b".repeat(2000), usage: { inputTokens: 112041, outputTokens: 4851 } },
		{ text: "d".repeat(2000), usage: { inputTokens: providerPrompt, outputTokens: lastOutput } }
	];
	steps.forEach((step, index) => {
		session.append("step/start", { turn: 1, step: index + 1 });
		if (index > 0) session.append("user/message", user("Continue. " + "u".repeat(390)), { surfaceOp: "append" });
		session.append("assistant/message", { turn: 1, step: index + 1, message: assistant(step.text), usage: step.usage, stream: [] }, { surfaceOp: "append" });
		session.append("step/end", { turn: 1, step: index + 1 });
	});
	return agent;
}
const run = (agent, signal = new AbortController().signal) => {
	const nodes = agent.session.surface.nodes;
	return ctx.compaction.compactRegion(nodes[0], nodes[0], agent, signal);
};

try {
	for (const plugin of [Sessions, SessionData, Projections, Llm, Meter, Agents, Tools, Prompt, Commands, Jobs]) await mount(plugin);
	ctx.llm.registerAdapter([target.provider], adapter);
	await mount(Engine, { auto: false, thresholdRatio: 0.90, headroomTokens: 4096, maxTokens: 16384,
		smart: { enabled: true, margin: 1.5, minReserveTokens: 4096, windowSteps: 8, maxScanEvents: 512 } });
	await mount(Loop);
	const engine = ctx.compaction, meter = ctx.tokenMeter;
	const framing = framingTokens(meter);
	assert(framing > 50 && framing < 150, `framing ${framing}`);

	// Compaction must preserve the configured route limits.
	const info = await ctx.llm.resolveModelInfo(target.provider, target.model);
	assert.equal(info.context.contextWindow, WINDOW);
	assert.deepEqual(info.reasoning.efforts.map(e => e.id), ["off", "low", "medium", "high", "xhigh"]);
	assert.equal(engine.config.thresholdRatio, 0.9);
	assert.equal(engine.config.maxTokens, 16384);
	assert.equal(compactionThreshold(WINDOW, 0.9, 4096, REPLY_CAP), 161664);

	/* The measured state of the failures: over threshold, a one-node span. */
	{
		const agent = await failureSession(3068);
		const measurement = meter.measure(agent.session);
		assert(measurement.totalTokens >= 161664, `measured ${measurement.totalTokens}`);
		const retain = Math.floor((WINDOW - REPLY_CAP) * 0.16);
		assert.equal(pressureSpanBound(agent.session, measurement, retain), 3068, "only the previous checkpoint is compactable");
		const span = spanCost(agent.session, meter, { messages: [agent.session.deriveEventMessage(agent.session.eventAt(agent.session.surface.nodes[0]))] });
		assert.deepEqual([span.tokens, span.exact], [3068, true], "the hook prices the span exactly as DSH's guard does");
		console.log(`PASS failure state reproduced: ${measurement.totalTokens} measured tokens >= 161664, span 3068 tokens`);
	}

	/* 1–3. Oversized (3068, 2873, 1247): one shorter retry commits one smaller checkpoint. */
	for (const spanTokens of [3068, 2873, 1247]) {
		const agent = await failureSession(spanTokens);
		const session = agent.session, before = [...session.surface.nodes];
		calls.length = 0;
		// The failed candidates were at least as large as their spans.
		script.push({ kind: "text", chars: charsFor(spanTokens) }, { kind: "text", chars: Math.floor(charsFor(spanTokens) * 0.3) });
		const result = await run(agent);
		assert.equal(calls.length, 2, "exactly one corrective retry");
		assert.deepEqual(calls.map(c => c.effort), ["low", "low"], "checkpoint requests use low thinking");
		assert(calls[1].budgetChars < calls[0].budgetChars, "the retry asks for a shorter checkpoint");
		assert.equal(calls[0].budgetChars, firstTarget(spanTokens, framing, 16384) * 4);
		assert(calls.every(c => c.cap === 16384), "summary cap unchanged where the window has room");
		const summaries = events(session).filter(e => e.type === "compaction/summary");
		assert.equal(summaries.length, 1, "one durable summary");
		assert.equal(result.summarySeq, summaries[0].seq);
		assert.equal(session.surface.nodes.length, before.length, "one node replaced by one checkpoint");
		const checkpoint = session.eventAt(session.surface.nodes[0]);
		assert.notEqual(checkpoint.seq, before[0]);
		const framed = meter.estimateMessage(checkpoint.data);
		assert(framed < spanTokens, `checkpoint ${framed} < span ${spanTokens}`);
		assert.equal(framed, framedTokens(meter, summaries[0].data.summary));
		assert.deepEqual(session.surface.nodes.slice(1), before.slice(1), "the retained tail is untouched");
		assert.equal(events(session).filter(e => e.type === "compaction/end").at(-1).data.error, undefined);
		console.log(`PASS oversized ${spanTokens}-token span: first candidate rejected in the hook, retry commits one ${framed}-token checkpoint`);
	}

	/* 4. Truncated at the cap: retry once with lower reasoning. */
	{
		const agent = await failureSession(3060);
		calls.length = 0;
		script.push({ kind: "truncated" }, { kind: "text", chars: 3000 });
		await run(agent);
		assert.deepEqual(calls.map(c => c.effort), ["low", "off"], "the retry lowers reasoning");
		assert.equal(calls[1].budgetChars, calls[0].budgetChars, "same length target");
		assert.equal(events(agent.session).filter(e => e.type === "compaction/summary").length, 1);
		console.log("PASS truncated summary: one retry at lower reasoning commits one checkpoint");
	}

	/* 5. Empty summary (reasoning only): retry once with lower reasoning. */
	{
		const agent = await failureSession(1400);
		calls.length = 0;
		script.push({ kind: "empty" }, { kind: "text", chars: 1200 });
		await run(agent);
		assert.deepEqual(calls.map(c => c.effort), ["low", "off"]);
		assert.equal(events(agent.session).filter(e => e.type === "compaction/summary").length, 1);
		console.log("PASS empty summary: one retry at lower reasoning commits one checkpoint");
	}

	/* A failed retry preserves the original history. */
	for (const [label, steps] of [["oversized twice", [{ kind: "text", chars: charsFor(3068) }, { kind: "text", chars: charsFor(3068) }]],
		["truncated then empty", [{ kind: "truncated" }, { kind: "empty" }]],
		["empty then oversized", [{ kind: "empty" }, { kind: "text", chars: charsFor(2873) }]]]) {
		const agent = await failureSession(label.includes("then oversized") ? 2873 : 3068);
		const session = agent.session, before = [...session.surface.nodes], seqBefore = session.seq;
		calls.length = 0;
		script.push(...steps);
		await assert.rejects(run(agent), /checkpoint retry failed/);
		assert.equal(calls.length, 2, `${label}: never a second retry`);
		assert.deepEqual([...session.surface.nodes], before, `${label}: history preserved`);
		const added = events(session).slice(seqBefore);
		assert.deepEqual(added.map(e => e.type), ["compaction/start", "compaction/end"]);
		assert.match(added[1].data.error, /checkpoint retry failed/);
		console.log(`PASS ${label}: the compaction closes with an error and the original history stays`);
	}

	/* Unrelated provider errors and cancellation are never retried. */
	{
		const agent = await failureSession(3068);
		const before = [...agent.session.surface.nodes];
		calls.length = 0;
		script.push({ kind: "hold" });
		const controller = new AbortController();
		const pending = run(agent, controller.signal);
		for (let i = 0; i < 200 && gates.length === 0; i++) await new Promise(r => setTimeout(r, 5));
		assert.equal(gates.length, 1);
		controller.abort(new Error("user stopped the turn"));
		await assert.rejects(pending);
		gates.length = 0;
		assert.equal(calls.length, 1, "cancellation is honoured without a retry");
		assert.deepEqual([...agent.session.surface.nodes], before);
		assert.equal(engine.checkpointCalls.size, 0, "no checkpoint plan outlives its call");
		console.log("PASS cancellation during the checkpoint call stops at once and keeps the history");
	}

	/* Automatic pressure on these sessions: a span this small is deferred while the request fits. */
	{
		const before = { ...compactionRegistry.metrics };
		// DSH's tool-result pruner runs first (a recorder here: these sessions hold no tool results).
		const pruned = [];
		ctx.reflect.provide("toolResultPruner", { pruneSession(session) { pruned.push(String(session.id)); } });
		for (const spanTokens of [3068, 2873, 1247]) {
			const agent = await failureSession(spanTokens);
			const surface = [...agent.session.surface.nodes], seq = agent.session.seq;
			calls.length = 0;
			assert.equal(await engine.compactIfNeeded(agent, "pressure", new AbortController().signal), null);
			assert.equal(calls.length, 0, "no model call for a span that cannot pay for a checkpoint");
			assert.deepEqual([...agent.session.surface.nodes], surface);
			assert.equal(agent.session.seq, seq, "nothing appended");
			const decision = compactionRegistry.decisions.get(String(agent.session.id));
			assert(decision.totalTokens >= 161664, `measured ${decision.totalTokens}`);
			assert.equal(decision.action, "deferred-small-span");
			assert.equal(decision.spanTokens, spanTokens);
			assert(decision.occupancyTokens < 130000, `provider-confirmed occupancy ${decision.occupancyTokens}`);
			assert.equal(decision.pruned, true);
			assert.equal(pruned.filter(id => id === String(agent.session.id)).length, 1, "native pruning runs once before deferring");
		}
		assert.equal(compactionRegistry.metrics.smallSpanDeferrals - before.smallSpanDeferrals, 3);
		// Without room (provider confirms a full prompt), DSH compacts as before,
		// through the budgeted hook.
		const full = await failureSession(3068, { providerPrompt: 165000 });
		calls.length = 0;
		script.push({ kind: "text", chars: 3000 }, { kind: "text", chars: 1500 });
		await engine.compactIfNeeded(full, "pressure", new AbortController().signal).catch(() => null);
		assert.equal(compactionRegistry.decisions.get(String(full.session.id)).action, "delegated-small-span");
		assert(calls.length >= 1 && calls.every(c => c.effort === "low"));
		assert(events(full.session).some(e => e.type === "compaction/summary"), "the stock engine compacted the span");
		// The last reply counts at the provider's output figure: 40,000 output
		// tokens behind 2,000 characters of text leave no room either.
		const long = await failureSession(3068, { providerPrompt: 125000, lastOutput: 40000 });
		calls.length = 0;
		script.push({ kind: "text", chars: 3000 }, { kind: "text", chars: 1500 });
		await engine.compactIfNeeded(long, "pressure", new AbortController().signal).catch(() => null);
		assert.equal(compactionRegistry.decisions.get(String(long.session.id)).action, "delegated-small-span");
		assert(compactionRegistry.decisions.get(String(long.session.id)).occupancyTokens > 160000);
		// Provider-confirmed overflow recovery is not gated.
		const overflow = await failureSession(3068);
		calls.length = 0;
		script.push({ kind: "text", chars: 6000 });
		const recovered = await engine.compactIfNeeded(overflow, "context-overflow", new AbortController().signal);
		assert(recovered !== null && calls.length === 1, "overflow recovery still compacts");
		console.log("PASS pressure on a small span defers while the request fits; full context and overflow recovery still compact");
	}

	/* Ordinary replies keep their settings. */
	{
		const agent = await failureSession(3068);
		calls.length = 0;
		script.push({ kind: "text", chars: 200 }, { kind: "text", chars: 200 });
		const messages = [{ role: "user", content: [{ type: "text", text: "Write the next section." }] }];
		for await (const _ of ctx.llm.stream({ ...target, reasoningEffort: "xhigh", maxTokens: REPLY_CAP, messages, sessionId: agent.session.id })) void _;
		// Another plugin's compaction-purpose call that this engine does not own.
		for await (const _ of ctx.llm.stream({ ...target, maxTokens: 4000, messages, sessionId: agent.session.id, purpose: "compaction", signal: new AbortController().signal })) void _;
		assert.deepEqual(calls.map(c => [c.effort, c.cap, c.instruction]), [
			["xhigh", REPLY_CAP, "Write the next section."],
			["off", 4000, "Write the next section."]
		], "requests the engine does not own pass through unchanged");
		console.log("PASS ordinary replies keep xhigh reasoning and the 80,000-token cap; foreign calls are untouched");
	}

	assert.equal(engine.checkpointCalls.size, 0);
	assert.deepEqual(warnings.filter(w => !/compaction/.test(w)), []);
} finally {
	unbind();
	for (const handle of handles.reverse()) await handle[Symbol.asyncDispose]?.().catch(() => {});
	for (const fiber of fibers.reverse()) await fiber.dispose();
}
