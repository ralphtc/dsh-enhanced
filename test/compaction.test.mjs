// Exercise the pressure gate with synthetic sessions and a fake Cordis context.
import assert from "node:assert/strict";
import BasicCompactionEngineClass from "@deepseek-ai/dsh-compaction-basic";
import {
	SmartCompactionEngine,
	adaptiveReservation,
	compactionThreshold,
	collectOutputPeak,
	resolveSmartConfig,
	compactionRegistry,
	SMART_DEFAULTS,
	DECISIONS_CAP
} from "../lib/compaction.js";
import { __testing } from "../lib/compaction.js";
const { rememberDecision } = __testing;

/* ── fakes ──────────────────────────────────────────────────────────────── */

function makeSession({ outputs = [], headerMaxTokens = 30000, filler = 0, tailFiller = 0 } = {}) {
	const events = [];
	const push = (type, data) => {
		events.push({ type, data, seq: events.length });
		return events[events.length - 1];
	};
	push("system/message", {});
	if (filler > 0) for (let i = 0; i < filler; i += 1) push("user/message", {});
	for (const out of outputs) {
		push("user/message", {});
		push("assistant/message", {
			message: { source: { provider: "sample-provider", model: "sample-model" } },
			...(out === null ? {} : typeof out === "object" ? out : { usage: { outputTokens: out } })
		});
	}
	if (tailFiller > 0) for (let i = 0; i < tailFiller; i += 1) push("user/message", {});
	return {
		id: "session-test",
		get seq() { return events.length; },
		eventAt(s) { return events[Number(s)]; },
		requestHeader() { return { config: { provider: "sample-provider", model: "sample-model", maxTokens: headerMaxTokens } } },
		surface: { nodes: [], replaceGeneration: 0 }
	};
}

function makeCtx({ totalTokens = 0, contextWindow = 215000, defaultMaxTokens = 30000, infoError = null } = {}) {
	const calls = { measure: 0, resolveModelInfo: 0, super: 0 };
	const listeners = new Map();
	const ctx = {
		reflect: { provide() {} },
		effect: fn => fn(),
		on(event, fn) {
			const list = listeners.get(event) ?? [];
			list.push(fn);
			listeners.set(event, list);
		},
		logger: { info() {}, warn() {}, error() {}, debug() {} },
		waterfall: () => false,
		get: () => void 0,
		sessionProjections: { register: async () => ({ stateOf: () => undefined }) },
		tokenMeter: { measure: () => { calls.measure += 1; return { totalTokens, surfaceTokens: totalTokens, nodes: [] }; } },
		llm: {
			resolveModelInfo: async () => {
				calls.resolveModelInfo += 1;
				if (infoError) throw infoError;
				return { context: { contextWindow }, defaultMaxTokens };
			}
		}
	};
	return { ctx, calls, listeners };
}

const SMART = resolveSmartConfig(undefined); // defaults: margin 1.5, min 4096, window 8, scan 512
const BASE_CONFIG = {
	// These legacy gate tests isolate scheduling math with one observation;
	// the default four-sample warm-up is exercised in compaction-controls.
	smart: { minSamples: 1 },
	thresholdRatio: 0.85,
	maxTokens: 16384,
	modelPolicies: [{ provider: "sample-provider", model: "sample-model", headroomTokens: 4096 }]
};

/**
 * Build one engine and swap the stock compactIfNeeded on the prototype for
 * a spy, so delegation is observable without running the real backend.
 */
function makeEngine(config, ctxOpts, session) {
	const { ctx, calls } = makeCtx({ totalTokens: 0, ...ctxOpts });
	const engine = new SmartCompactionEngine(ctx, { ...config, smart: config.smart ?? true });
	const original = BasicCompactionEngineClass.prototype.compactIfNeeded;
	BasicCompactionEngineClass.prototype.compactIfNeeded = async (agent, trigger) => {
		calls.super += 1;
		return { trigger, sentinel: "stock" };
	};
	return { engine, calls, ctx, agent: { session }, restore: () => { BasicCompactionEngineClass.prototype.compactIfNeeded = original; } };
}

/* ── config ─────────────────────────────────────────────────────────────── */

assert.deepEqual(resolveSmartConfig(undefined), SMART_DEFAULTS);
assert.equal(resolveSmartConfig(true).enabled, true);
assert.equal(resolveSmartConfig(false).enabled, false);
assert.deepEqual(resolveSmartConfig({ margin: 2 }), { ...SMART_DEFAULTS, margin: 2 });
assert.throws(() => resolveSmartConfig({ noKey: 1 }), /unknown key/);
assert.throws(() => resolveSmartConfig("yes"), /object/);
assert.throws(() => resolveSmartConfig({ margin: 0.5 }), /margin/);
assert.throws(() => resolveSmartConfig({ windowSteps: 10, maxScanEvents: 5 }), /windowSteps/);
assert.throws(() => resolveSmartConfig({ enabled: 1 }), /boolean/);
for (const value of [undefined, true, false, {}]) assert(Object.isFrozen(resolveSmartConfig(value)));
console.log("ok 1  resolveSmartConfig validation");

/* ── adaptiveReservation ────────────────────────────────────────────────── */

assert.equal(adaptiveReservation(null, SMART, 30000), 30000); // no data -> stock reservation
assert.equal(adaptiveReservation(8000, SMART, 30000), 12000); // 8000 * 1.5
assert.equal(adaptiveReservation(100, SMART, 30000), 4096); // floored at minReserve
assert.equal(adaptiveReservation(0, SMART, 30000), 4096); // zero outputs still reserve the floor
assert.equal(adaptiveReservation(40000, SMART, 30000), 30000); // capped at the static cap
assert.equal(adaptiveReservation(8000, SMART, 0), 0); // nothing declared -> nothing reserved
assert.equal(adaptiveReservation(8000, { margin: 2, minReserveTokens: 8192 }, 30000), 16000);
assert.equal(adaptiveReservation(-5, SMART, 30000), 30000); // bad sample -> conservative
console.log("ok 2  adaptiveReservation clamping");

/* ── compactionThreshold (mirrors the stock formula) ────────────────────── */

// The live main route: W=215000, r=0.85, B=4096, O=30000 -> 180904.
assert.equal(compactionThreshold(215000, 0.85, 4096, 30000), 180904);
// Adaptive reservation 12000 lifts the trigger to the ratio cap 182750.
assert.equal(compactionThreshold(215000, 0.85, 4096, 12000), 182750);
// The DFlash2 route (W=180000): stock 145904 (81%); no reservation -> ratio cap 153000.
assert.equal(compactionThreshold(180000, 0.85, 4096, 30000), 145904);
assert.equal(compactionThreshold(180000, 0.85, 4096, 0), 153000);
console.log("ok 3  compactionThreshold matches the stock formula");

/* ── collectOutputPeak ──────────────────────────────────────────────────── */

assert.equal(collectOutputPeak(makeSession({ outputs: [] }), SMART), null); // nothing observed
assert.equal(collectOutputPeak(makeSession({ outputs: [null] }), SMART), null); // usage absent
assert.equal(collectOutputPeak(makeSession({ outputs: [1000, 8000, 2000, 5000] }), SMART), 8000); // recent peak
assert.equal(collectOutputPeak(makeSession({ outputs: [999, 1, 2, 3, 4, 5, 6, 7, 8, 9] }), SMART), 9); // window 8 excludes the OLDEST (999)
// maxScanEvents bound: samples buried beyond the scan window are invisible.
assert.equal(collectOutputPeak(makeSession({ outputs: [9000, 5000], tailFiller: 4000 }), SMART), null);
assert.equal(collectOutputPeak(makeSession({ outputs: [9000, 5000], tailFiller: 300 }), SMART), 9000);
assert.equal(collectOutputPeak(makeSession({ outputs: [9000, 5000, 2000] }), { ...SMART, maxScanEvents: 4 }), 5000);
// Missing/partial observations cannot pull stale small samples into the window.
assert.equal(collectOutputPeak(makeSession({ outputs: [100, null, 200] }), SMART), null);
assert.equal(collectOutputPeak(makeSession({ outputs: [100, { usage: { outputTokens: 50 }, interrupted: true }, 200] }), SMART), null);
const route = { provider: "sample-provider", model: "sample-model" };
const foreign = { message: { source: { provider: "other", model: "other-model" } }, usage: { outputTokens: 20000 } };
assert.equal(collectOutputPeak(makeSession({ outputs: [foreign, 1200, 1000] }), SMART, route), 1200);
assert.equal(collectOutputPeak(makeSession({ outputs: [1200, foreign] }), SMART, route), null);
const streamUsage = { stream: [
	{ type: "chunk", time: 1, chunk: { type: "usage", usage: { inputTokens: 5, outputTokens: 6000, reasoningTokens: 2000 } } },
	{ type: "chunk", time: 2, chunk: { type: "usage", usage: { inputTokens: 5, outputTokens: 7000, reasoningTokens: 2500 } } }
] };
assert.equal(collectOutputPeak(makeSession({ outputs: [streamUsage] }), SMART, route), 7000, "native compact stream uses its last usage sample without adding reasoning twice");
console.log("ok 4  collectOutputPeak window and scan bounds");

/* ── the compactIfNeeded gate ───────────────────────────────────────────── */

// Zone between the stock (180904) and adaptive (182750) thresholds:
// the stock engine would compact; the scheduler defers.
{
	const { engine, calls, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 181500 }, makeSession({ outputs: [8000, 5000, 6000] }));
	try {
		const result = await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
		assert.equal(result, null); // deferred, not the stock sentinel
		assert.equal(calls.super, 0); // stock policy never ran
		assert.equal(calls.measure, 1);
		const snapshot = compactionRegistry.decisions.get("session-test");
		assert.equal(snapshot.action, "deferred");
		assert.equal(snapshot.totalTokens, 181500);
		assert.equal(snapshot.thresholdStatic, 180904);
		assert.equal(snapshot.thresholdAdaptive, 182750);
		assert.equal(snapshot.reservedStatic, 30000);
		assert.equal(snapshot.reservedAdaptive, 12000);
		assert.equal(snapshot.peakOutput, 8000);
	} finally { restore(); }
	console.log("ok 5  defers inside the (stock, adaptive) zone and records the decision");
}

// Above the adaptive threshold: delegate to the stock policy unchanged.
{
	const { engine, calls, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 190000 }, makeSession({ outputs: [8000, 5000] }));
	try {
		const result = await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
		assert.deepEqual(result, { trigger: "pressure", sentinel: "stock" });
		assert.equal(calls.super, 1);
		assert.equal(compactionRegistry.decisions.get("session-test").action, "delegated");
	} finally { restore(); }
	console.log("ok 6  delegates above the adaptive threshold");
}

// No usable usage data: the reservation stays stock, so the zone starts
// where the stock engine's does (180904) — no deferral benefit.
{
	const { engine, calls, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 181500 }, makeSession({ outputs: [null] }));
	try {
		await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
		assert.equal(calls.super, 1); // delegated: conservative fallback
		assert.equal(compactionRegistry.decisions.get("session-test").action, "delegated");
		assert.equal(compactionRegistry.decisions.get("session-test").reservedAdaptive, 30000);
	} finally { restore(); }
	console.log("ok 7  conservative fallback without usage data");
}

// smart: false never defers.
{
	const { engine, calls, agent, restore } = makeEngine({ ...BASE_CONFIG, smart: false }, { totalTokens: 181500 }, makeSession({ outputs: [8000] }));
	try {
		await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
		assert.equal(calls.super, 1);
	} finally { restore(); }
	console.log("ok 8  scheduler disabled delegates immediately");
}

// The context-overflow trigger bypasses the gate entirely (safety net).
{
	const { engine, calls, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 100000 }, makeSession({ outputs: [8000] }));
	try {
		const result = await engine.compactIfNeeded(agent, "context-overflow", new AbortController().signal);
		assert.deepEqual(result, { trigger: "context-overflow", sentinel: "stock" });
		assert.equal(calls.super, 1);
	} finally { restore(); }
	console.log("ok 9  context-overflow always reaches the stock recovery");
}

// Any evaluation anomaly fails safe to the stock policy.
{
	const { engine, calls, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 181500, infoError: new Error("no model info") }, makeSession({ outputs: [8000] }));
	try {
		const result = await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
		assert.deepEqual(result, { trigger: "pressure", sentinel: "stock" });
		assert.equal(calls.super, 1);
	} finally { restore(); }
	console.log("ok 10 evaluation failures fail safe to the stock policy");
}

// Per-model policy merge: the override headroom (4096) feeds the adaptive
// threshold for the matched route (min(182750, 215000-12000-4096) = 182750).
{
	const { engine, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 200000 }, makeSession({ outputs: [8000] }));
	try {
		const result = await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
		assert.deepEqual(result, { trigger: "pressure", sentinel: "stock" });
		assert.equal(compactionRegistry.decisions.get("session-test").thresholdAdaptive, 182750);
	} finally { restore(); }
	console.log("ok 11 per-model headroom override feeds the adaptive threshold");
}

// An aborted signal stops immediately without scheduling another lookup.
{
	const { engine, calls, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 181500 }, makeSession({ outputs: [8000] }));
	try {
		const controller = new AbortController();
		controller.abort();
		await assert.rejects(engine.compactIfNeeded(agent, "pressure", controller.signal), error => error === controller.signal.reason);
		assert.equal(calls.super, 0);
		assert.equal(calls.resolveModelInfo, 0); // no model lookup while aborted
	} finally { restore(); }
	console.log("ok 12 aborted signal bypasses the evaluation");
}

// Registry cap: decisions are evicted oldest-first after DECISIONS_CAP.
{
	for (let i = 0; i < DECISIONS_CAP + 5; i += 1) rememberDecision("s" + i, { at: i, action: "deferred" });
	assert.equal(compactionRegistry.decisions.size, DECISIONS_CAP);
	assert.equal(compactionRegistry.decisions.has("s0"), false);
	assert.equal(compactionRegistry.decisions.has("s" + (DECISIONS_CAP + 4)), true);
}
console.log("ok 13 registry eviction keeps the newest decisions");

// Low pressure is not a delayed compaction and need not sample output history.
{
	const session = makeSession({ outputs: [8000] });
	const { engine, calls, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 10000 }, session);
	try {
		assert.equal(await engine.compactIfNeeded(agent, "pressure", new AbortController().signal), null);
		assert.equal(calls.super, 0);
		assert.equal(compactionRegistry.decisions.get(session.id).action, "below-threshold");
	} finally { restore(); }
}
console.log("ok 14 below-threshold decisions are distinguished from adaptive deferrals");

// A configured native pruner still runs when only summarization is deferred.
{
	const session = makeSession({ outputs: [8000] });
	const { engine, calls, ctx, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 181500 }, session);
	let pruned = 0;
	ctx.get = name => name === "toolResultPruner" ? { pruneSession: value => { assert.equal(value, session); pruned++; ctx.tokenMeter.measure = () => ({ totalTokens: 170000 }); } } : undefined;
	try {
		assert.equal(await engine.compactIfNeeded(agent, "pressure", new AbortController().signal), null);
		assert.equal(pruned, 1);
		assert.equal(calls.super, 0);
		const decision = compactionRegistry.decisions.get(session.id);
		assert.equal(decision.action, "below-threshold");
		assert.equal(decision.pruned, true);
		assert.equal(decision.totalTokens, 170000);
	} finally { restore(); }
}
console.log("ok 15 native tool-result pruning is preserved before deferred summarization");

// A model switch during asynchronous metadata resolution uses native policy.
{
	const session = makeSession({ outputs: [8000] });
	const { engine, calls, ctx, agent, restore } = makeEngine(BASE_CONFIG, { totalTokens: 181500 }, session);
	ctx.llm.resolveModelInfo = async () => {
		session.requestHeader = () => ({ config: { provider: "changed", model: "changed", maxTokens: 30000 } });
		return { context: { contextWindow: 215000 }, defaultMaxTokens: 30000 };
	};
	try {
		assert.deepEqual(await engine.compactIfNeeded(agent, "pressure", new AbortController().signal), { trigger: "pressure", sentinel: "stock" });
		assert.equal(calls.super, 1);
	} finally { restore(); }
}
console.log("ok 16 a concurrent route change cannot reuse stale model capacity");

console.log("\nsmart compaction scheduler: all tests passed");
