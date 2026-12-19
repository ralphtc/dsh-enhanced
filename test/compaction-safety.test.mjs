// Run the smart gate against the real, unmodified native backend. Only the
// metadata/token-meter boundaries are fixtures; no model or server is used.
import assert from "node:assert/strict";
import { ManualCompactionError } from "@deepseek-ai/dsh-compaction";
import { SmartCompactionEngine } from "../lib/compaction.js";

const target = { provider: "fixture", model: "fixture-model" };
const signal = new AbortController().signal;
const disposers = [];
function fixture({ contextWindow = 215000, cap = 30000, total = 181500, output = 8000, config = {}, resolve } = {}) {
	const events = [], calls = { metadata: 0, warnings: [] };
	const append = (type, data = {}) => events.push({ type, data, seq: events.length });
	append("session/end-seed");
	for (let index = 0; index < 4; index++) append("assistant/message", { message: { source: { kind: "model", ...target }, content: [] }, usage: { outputTokens: output } });
	const session = {
		id: "safety-fixture", get seq() { return events.length; },
		eventAt: seq => events[Number(seq)],
		requestHeader: () => ({ config: { ...target, maxTokens: cap } }),
		surface: { nodes: [], replaceGeneration: 0 }
	};
	const ctx = {
		reflect: { provide() {} },
		effect(fn) { disposers.push(fn()); },
		logger: { info() {}, debug() {}, warn(message) { calls.warnings.push(message); } },
		get() {},
		sessionProjections: { register: async () => ({ stateOf: () => undefined }) },
		tokenMeter: { measure: () => ({ totalTokens: total, surfaceTokens: total, nodes: [] }) },
		llm: { async resolveModelInfo() {
			calls.metadata++;
			return resolve ? await resolve() : { context: { contextWindow }, defaultMaxTokens: cap };
		} }
	};
	const engine = new SmartCompactionEngine(ctx, { auto: false, thresholdRatio: 0.85, headroomTokens: 4096, ...config });
	return { engine, agent: { session }, append, calls };
}
const pressure = f => f.engine.compactIfNeeded(f.agent, "pressure", signal);
const busy = error => error instanceof ManualCompactionError && error.code === "busy";

try {
	// The old adaptive gate returned null for these invalid policies, hiding
	// the native configuration errors behind a smaller predicted reservation.
	for (const [cap, pattern] of [[10000, /leaving no message budget/], [9500, /leaving no pressure budget/]]) {
		const f = fixture({ contextWindow: 10000, cap, total: 8000, output: 100,
			config: { headroomTokens: 1000, retainRatio: 0.1, smart: { minReserveTokens: 100 } } });
		await assert.rejects(pressure(f), pattern);
		assert.equal(f.calls.warnings.length, 0, "native errors must propagate without a second fallback");
	}
	const invalidRetention = fixture({ config: { retainTokens: 181000 } });
	await assert.rejects(pressure(invalidRetention), /retainTokens \(181000\).*less than threshold tokens 180904/);
	console.log("PASS adaptive deferral preserves native output, headroom and retention validation");

	// Native retention forms replace each other, rather than combining a
	// model's ratio with inherited explicit retained tokens (or vice versa).
	const ratioOverride = fixture({ config: { retainTokens: 181000, modelPolicies: [{ ...target, retainRatio: 0.25 }] } });
	assert.equal(await pressure(ratioOverride), null);
	assert.equal(ratioOverride.calls.metadata, 1, "valid ratio override uses the adaptive gate");
	const tokenOverride = fixture({ config: { retainRatio: 0.8, modelPolicies: [{ ...target, retainTokens: 10000 }] } });
	assert.equal(await pressure(tokenOverride), null);
	assert.equal(tokenOverride.calls.metadata, 1);
	console.log("PASS exact-model retention overrides preserve native exclusive precedence");

	const lock = fixture({ total: 100 });
	assert.equal(await pressure(lock), null); // Seed the append-only lock cache.
	lock.append("compaction/start");
	await assert.rejects(pressure(lock), busy);
	await assert.rejects(pressure(lock), busy);
	lock.append("compaction/end");
	assert.equal(await pressure(lock), null);
	lock.append("compaction/start");
	await assert.rejects(pressure(lock), busy);
	lock.append("session/end-seed"); // Restored-session boundary clears an old owner.
	assert.equal(await pressure(lock), null);
	const coldLock = fixture({ total: 100 });
	coldLock.append("compaction/start");
	await assert.rejects(pressure(coldLock), busy);
	console.log("PASS native compaction lock remains enforced below threshold, across append and restore boundaries");

	let release;
	const pending = new Promise(resolve => { release = resolve; });
	const cancelled = fixture({ resolve: () => pending });
	const controller = new AbortController(), reason = new Error("fixture cancelled");
	const evaluation = cancelled.engine.compactIfNeeded(cancelled.agent, "pressure", controller.signal);
	controller.abort(reason);
	release({ context: { contextWindow: 215000 }, defaultMaxTokens: 30000 });
	await assert.rejects(evaluation, error => error === reason);
	assert.equal(cancelled.calls.metadata, 1);
	assert.equal(cancelled.calls.warnings.length, 0);
	console.log("PASS cancellation during asynchronous metadata lookup preserves its reason without retrying the lookup");
} finally {
	for (const dispose of disposers.reverse()) dispose?.();
}
