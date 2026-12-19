import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Context } from "@deepseek-ai/cordis";
import Storage from "@deepseek-ai/dsh-storage";
import * as StorageJson from "@deepseek-ai/dsh-storage-json";
import * as StorageDomain from "@deepseek-ai/dsh-storage-domain";
import { SmartCompactionEngine, SMART_DEFAULTS, resolveSmartConfig, compactionRegistry } from "../lib/compaction.js";
import { collectOutputObservations, nearCapacityStop } from "../lib/compaction-observations.js";
import { compactionPreferencesPlugin, bindPreferences, savePreferences, preferenceSnapshot, requirePreferenceStore } from "../lib/compaction-preferences.js";
import { apply } from "../lib/index.js";
import { mkdtempSync } from "node:fs";
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), "dsh-enhanced-home-")); // Chat mode and settings migration stay in a fixture home.

const target = { provider: "fixture", model: "fixture-model" }, signal = new AbortController().signal;
const smart = resolveSmartConfig(true), cleanups = [];
function fixture({ outputs = [1000, 1000, 1000, 1000], total = 60000, cap = 10000, window = 100000, ratio = 0.9 } = {}) {
	const events = [], calls = { prune: 0, nativeRegions: [], replays: 0, metadata: 0 };
	const append = (type, data = {}) => { const event = { type, data, seq: events.length }; events.push(event); return event.seq; };
	append("session/end-seed");
	const reply = (out = 1000, extra = {}) => append("assistant/message", { message: { source: { kind: "model", ...target }, content: [{ type: "text", text: "committed partial or complete reply" }] }, usage: { inputTokens: 1000, outputTokens: out }, ...extra });
	for (const out of outputs) reply(out);
	const session = { id: "controls-fixture", get seq() { return events.length; }, eventAt: seq => events[Number(seq)], requestHeader: () => ({ config: { ...target, maxTokens: cap } }), surface: { nodes: [], replaceGeneration: 0 } };
	const state = { total };
	const ctx = {
		reflect: { provide() {} }, effect(fn) { cleanups.push(fn()); }, logger: { info() {}, warn() {}, debug() {} },
		get: name => name === "toolResultPruner" ? { pruneSession() { calls.prune++; } } : undefined,
		sessionProjections: { register: async () => ({ stateOf: () => undefined }) },
		tokenMeter: { measure: () => ({ totalTokens: state.total, surfaceTokens: state.total,
			nodes: session.surface.nodes.map(seq => ({ seq, tokens: 1000 })) }) },
		llm: { async resolveModelInfo() { calls.metadata++; return { context: { contextWindow: window }, defaultMaxTokens: cap }; } }
	};
	const engine = new SmartCompactionEngine(ctx, { auto: false, thresholdRatio: ratio, headroomTokens: 4096 });
	return { engine, session, events, append, reply, calls, state, ctx, window, cap, agent: { session,
		steer() { calls.replays++; throw Error("Never replay a partially completed turn"); } } };
}
const observe = f => collectOutputObservations(f.session, smart, target, f.window, f.cap);
const pressure = f => f.engine.compactIfNeeded(f.agent, "pressure", signal);
const finish = reason => [{ type: "chunk", time: 0, chunk: { type: "finish", reason } }];
try {
	for (let n = 0; n <= 4; n++) {
		const f = fixture({ outputs: Array(n).fill(1000), total: 88000 });
		await pressure(f);
		const decision = compactionRegistry.decisions.get(f.session.id);
		assert.equal(decision.reservedAdaptive, n < 4 ? 10000 : 4096);
		assert.equal(decision.reason, n < 4 ? "warming-up" : null);
	}
	assert.equal(resolveSmartConfig({ windowSteps: 2 }).minSamples, 2);
	assert.throws(() => resolveSmartConfig({ minSamples: 9 }), /minSamples/);
	assert.throws(() => resolveSmartConfig({ spikeDecaySteps: -1 }), /non-negative/);
	console.log("PASS four complete samples are required; older short-window configs remain valid");

	const spikes = [];
	for (let age = 7; age <= 24; age++) {
		const f = fixture({ outputs: [30000, ...Array(age).fill(1000)], cap: 60000 });
		spikes.push(observe(f).peak);
	}
	assert.equal(spikes[0], 30000);
	assert(spikes[1] > 28000, "the spike must not disappear after eight replies");
	assert(spikes.every((value, i) => i === 0 || value <= spikes[i - 1]));
	assert.equal(spikes.at(-1), 1000);
	const missing = fixture(); missing.reply(1, { usage: undefined }); assert.equal(observe(missing).peak, null);
	const switched = fixture(); switched.reply(1, { message: { source: { provider: "other", model: "other" } } }); assert.equal(observe(switched).peak, null);
	console.log("PASS old spikes decay gradually; uncertain usage and model changes stay conservative");

	const partial = fixture({ total: 99500, cap: 60000 });
	const partialSeq = partial.reply(3500, { usage: { inputTokens: 1000, outputTokens: 3500, cacheReadTokens: 94500, totalTokens: 99500 }, stream: finish({ kind: "max-tokens" }) });
	const original = structuredClone(partial.events[partialSeq]);
	assert(nearCapacityStop(partial.events[partialSeq], partial.window, partial.cap));
	assert.equal(nearCapacityStop({ data: { usage: { inputTokens: 100, outputTokens: 50 }, stream: finish({ kind: "max-tokens" }) } }, 4096, 1000), false);
	// Let the real native selector choose the range. The summary boundary is
	// a fixture so no LLM call is made. The last partial reply stays outside it.
	partial.session.surface.nodes = partial.events.filter(e => e.type === "assistant/message").map(e => e.seq);
	partial.engine.compactRegion = async (start, end) => {
		partial.calls.nativeRegions.push({ start, end });
		assert(end < partialSeq, "native recovery retains the newest partial reply");
		partial.append("compaction/end"); partial.state.total = 30000; partial.session.surface.replaceGeneration++;
		return { shadowedSeqs: [start, end], shadowedRange: { start, end }, shadowedTokenCount: 1000 };
	};
	const beforeMetrics = { ...compactionRegistry.metrics };
	assert(await pressure(partial));
	assert.equal(partial.calls.nativeRegions.length, 1);
	assert.deepEqual(partial.events[partialSeq], original);
	assert.equal(partial.calls.replays, 0);
	await pressure(partial);
	assert.equal(partial.calls.nativeRegions.length, 1, "one incident must not trigger repeated recovery");
	assert.equal(compactionRegistry.metrics.nearCapacityStops, beforeMetrics.nearCapacityStops + 1);
	assert.equal(compactionRegistry.metrics.recoveries, beforeMetrics.recoveries + 1);
	for (let n = 0; n < SMART_DEFAULTS.cooldownSteps; n++) {
		assert.equal(observe(partial).cooldownRemaining, SMART_DEFAULTS.cooldownSteps - n);
		partial.reply();
	}
	assert.equal(observe(partial).cooldownRemaining, 0);
	console.log("PASS native balanced recovery preserves partial replies, avoids replay, counts once and cools down for four successful replies");

	const failed = fixture({ total: 99500, cap: 60000 });
	failed.reply(3500, { usage: { inputTokens: 96000, outputTokens: 3500, totalTokens: 99500 }, stream: finish({ kind: "max-tokens" }) });
	failed.append("compaction/end", { error: "fixture summary failure" });
	assert.equal(observe(failed).incident.recovered, false);
	await pressure(failed); const pruneCount = failed.calls.prune;
	await pressure(failed); assert.equal(failed.calls.prune, pruneCount + 1, "no second forced recovery; only normal native pressure pruning");
	console.log("PASS failed summary markers do not masquerade as successful recovery");
	const overflow = fixture({ total: 88000 });
	overflow.append("assistant/attempt", { stream: finish({ kind: "error", failure: { code: "CONTEXT_WINDOW_EXCEEDED", message: "fixture capacity limit" } }) });
	overflow.append("compaction/end");
	assert.equal(observe(overflow).cooldownRemaining, 4);
	await pressure(overflow);
	assert.equal(compactionRegistry.decisions.get(overflow.session.id).reason, "capacity-cooldown");
	assert.equal(compactionRegistry.decisions.get(overflow.session.id).reservedAdaptive, overflow.cap);
	for (let n = 0; n < 4; n++) overflow.reply();
	await pressure(overflow);
	assert.equal(compactionRegistry.decisions.get(overflow.session.id).action, "deferred");
	assert.equal(nearCapacityStop({ data: { usage: { inputTokens: 90000, outputTokens: 10000, totalTokens: 100000 }, stream: finish({ kind: "max-tokens" }) } }, 100000, 10000), false, "an ordinary full output-cap stop is not reclassified");
	console.log("PASS durable provider overflows enforce cooldown; normal output-limit stops stay unchanged");
	const releasePending = requirePreferenceStore();
	try {
		const waiting = fixture({ total: 88000 });
		await pressure(waiting);
		assert.equal(waiting.calls.prune, 1);
		assert.equal(waiting.calls.metadata, 1);
		assert.equal(preferenceSnapshot().available, false);
	} finally { releasePending(); }
	console.log("PASS a pending or failed preference store falls back to native scheduling rather than silently overriding a saved Off preference");

	let stored = { enabled: true, ceilingPercent: null };
	const unbind = bindPreferences({ read: () => stored, async write(value) { stored = value; } });
	try {
		// Stock 85904, profile ceiling 90000 (0.9), 95% ceiling 91808.
		const f = fixture({ total: 91000 });
		const stockCalls = [];
		f.engine._stock = async (_agent, trigger) => { stockCalls.push(trigger); return null; };
		const decision = () => compactionRegistry.decisions.get(f.session.id);
		await pressure(f);
		assert.equal(stockCalls.length, 1, "past the profile threshold DSH compacts");
		assert.equal(decision().ceilingPercent, 90);
		await savePreferences({ ceilingPercent: 95 });
		await pressure(f);
		assert.equal(stockCalls.length, 1, "a higher ceiling delays it");
		assert.equal(decision().action, "deferred");
		assert.equal(decision().ceilingPercent, 95);
		assert.equal(f.engine.config.thresholdRatio, 0.9, "shared native config stays unchanged");
		// 3.4 and earlier accepted ceilings below the profile threshold and a
		// separate summary model. Saved ones load, but DSH's threshold applies.
		stored = { enabled: true, ceilingPercent: 50, summaryModel: { provider: "fixture", model: "summary" } };
		await pressure(f);
		assert.equal(stockCalls.length, 2, "a saved lower ceiling never compacts earlier than DSH, nor later");
		assert.equal(decision().ceilingPercent, 90);
		assert.equal("summaryModel" in preferenceSnapshot(), false, "the retired summary model is not reported");
		// Snapshot each request's ceiling before its metadata lookup yields.
		const resolvers = [];
		let delayed = 0;
		f.ctx.llm.resolveModelInfo = () => delayed++ < 2 ? new Promise(resolve => resolvers.push(resolve)) : Promise.resolve({ context: { contextWindow: f.window }, defaultMaxTokens: f.cap });
		await savePreferences({ ceilingPercent: null }); const low = pressure(f);
		assert.equal("summaryModel" in stored, false, "the next save drops the retired summary model");
		await savePreferences({ ceilingPercent: 95 }); const high = pressure(f);
		for (const resolve of resolvers) resolve({ context: { contextWindow: f.window }, defaultMaxTokens: f.cap });
		await Promise.all([low, high]); assert.equal(stockCalls.length, 3);
		await Promise.all([savePreferences({ enabled: false }), savePreferences({ ceilingPercent: 80 })]);
		assert.deepEqual(stored, { enabled: false, ceilingPercent: 80 }, "concurrent partial writes cannot lose the toggle or ceiling");
		const stock = fixture({ total: 88000 });
		await pressure(stock); assert.equal(stock.calls.prune, 1, "disabled smart scheduler uses the full native reservation");
		assert.equal(stock.calls.metadata, 1, "disabled smart scheduler adds no predictive lookup");
		await savePreferences({ ceilingPercent: null }); assert.equal(preferenceSnapshot().enabled, false, "reset ceiling must preserve the toggle");
		for (const value of [{}, { enabled: "yes" }, { ceilingPercent: 96 }, { ceilingPercent: 49 }, { ceilingPercent: 85.5 }, { ceilingPercent: 90, unknown: true },
			{ summaryModel: { provider: "fixture", model: "summary" } }, { summaryModel: null }]) await assert.rejects(savePreferences(value), error => error.status === 400);
	} finally { unbind(); }
	console.log("PASS the ceiling delays compaction past DSH's threshold but never before it, is read once per evaluation, and disabled mode uses native scheduling");

	const home = await mkdtemp(join(tmpdir(), "dsh-compaction-preferences-"));
	try {
		// A file written by 3.4, with its summary model.
		await writeFile(join(home, "dsh_enhanced_compaction.json"), JSON.stringify({ unit: { name: "dsh_enhanced_compaction", version: 1 },
			global: { enabled: true, ceilingPercent: null, summaryModel: { provider: "fixture", model: "summary" } }, tables: {} }));
		for (const [index, expected] of [[0, { enabled: true, ceilingPercent: null }], [1, { enabled: false, ceilingPercent: 88 }]]) {
			const ctx = new Context(), fibers = [];
			try {
				for (const [plugin, config] of [[Storage], [StorageJson, { root: home }], [StorageDomain, { backend: "json" }], [compactionPreferencesPlugin]]) {
					const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await();
				}
				assert.deepEqual({ enabled: preferenceSnapshot().enabled, ceilingPercent: preferenceSnapshot().ceilingPercent }, expected);
				if (!index) await savePreferences({ enabled: false, ceilingPercent: 88 });
			} finally { for (const fiber of fibers.reverse()) await fiber.dispose(); }
			assert.equal(preferenceSnapshot().available, false);
		}
		assert.deepEqual(JSON.parse(await readFile(join(home, "dsh_enhanced_compaction.json"), "utf8")).global, { enabled: false, ceilingPercent: 88 });
	} finally { await rm(home, { recursive: true, force: true }); }
	console.log("PASS real native JSON storage loads a 3.4 file and persists both settings across plugin disposal and process-style reopen");

	const routes = [];
	apply({ on() {}, plugin() {}, get() {}, effect: fn => fn(), tools: { register() {} }, webServer: { register: row => routes.push(row) } });
	const route = routes.find(route => route.path === "/dsh-enhanced/compaction");
	assert.equal(route.auth, "required", "DSH checks the sign-in before the handler runs");
	const respond = () => ({ status: 0, body: "", writeHead(status) { this.status = status; }, end(body) { this.body = body; } });
	const call = async (body, headers = {}) => {
		const res = respond();
		await route.handler({ method: "POST", headers: { "x-dsh-enhanced": "1", "content-type": "application/json", ...headers }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); } }, res);
		return res;
	};
	assert.equal((await call({ enabled: false }, { "sec-fetch-site": "cross-site" })).status, 403);
	assert.equal((await call({ enabled: false }, { "x-dsh-enhanced": "0" })).status, 403);
	assert.equal((await call({ enabled: false }, { "content-type": "text/plain" })).status, 415);
	assert.equal((await call({ enabled: false })).status, 503);
	let value = { enabled: true, ceilingPercent: null };
	const release = bindPreferences({ read: () => value, async write(next) { value = next; } });
	try {
		// Every smart preset in this process uses the 0.9 profile threshold.
		const status = respond();
		await route.handler({ method: "GET", headers: { "x-dsh-enhanced": "1" } }, status);
		const settings = JSON.parse(status.body).settings;
		assert.deepEqual([settings.min, settings.max, settings.profileCeilings], [90, 95, [90]]);
		assert.equal("models" in JSON.parse(status.body), false);
		const lower = await call({ ceilingPercent: 87 });
		assert.equal(lower.status, 409);
		assert.match(JSON.parse(lower.body).error, /at least 90%/);
		assert.deepEqual(value, { enabled: true, ceilingPercent: null }, "a refused ceiling saves nothing");
		assert.equal((await call({ enabled: false, ceilingPercent: 92 })).status, 200);
		assert.deepEqual(value, { enabled: false, ceilingPercent: 92 });
		assert.equal((await call({ summaryModel: { provider: "fixture", model: "summary" } })).status, 400);
		assert.equal((await call({ enabled: "false" })).status, 400);
		assert.deepEqual(value, { enabled: false, ceilingPercent: 92 });
	} finally { release(); }
	let durable = { enabled: true, ceilingPercent: null };
	const releaseFailure = bindPreferences({ read: () => durable, async write() { throw Error("fixture disk failure"); } });
	try { assert.equal((await call({ enabled: false })).status, 500); assert.equal(preferenceSnapshot().enabled, true); } finally { releaseFailure(); }
	console.log("PASS authenticated same-origin settings writes validate inputs and preserve accepted settings on storage failure");
} finally { for (const dispose of cleanups.reverse()) dispose?.(); }
