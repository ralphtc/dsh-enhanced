// Native preset lifetimes and bounded diagnostic retention. No production
// profiles, real sessions, model calls, or listening servers are involved.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Context } from "@deepseek-ai/cordis";
import Loader, { Group } from "@deepseek-ai/cordis-plugin-loader";
import SessionStore from "@deepseek-ai/dsh-session-store";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import SessionProjections from "@deepseek-ai/dsh-session-projection";
import LlmRuntime from "@deepseek-ai/dsh-llm";
import TokenMeter from "@deepseek-ai/dsh-token-meter";
import Agents from "@deepseek-ai/dsh-agent";
import AgentPresetRegistry from "@deepseek-ai/dsh-agent-preset-registry";
import { SmartCompactionEngine, compactionRegistry, DECISIONS_CAP, __testing } from "../lib/compaction.js";

const { rememberDecision } = __testing;
const originalDecisions = [...compactionRegistry.decisions];
try {
	compactionRegistry.decisions.clear();
	for (let index = 0; index < DECISIONS_CAP; index++) rememberDecision("session-" + index, { revision: 1 });
	rememberDecision("session-0", { revision: 2 });
	rememberDecision("new-session", { revision: 1 });
	assert.equal(compactionRegistry.decisions.size, DECISIONS_CAP);
	assert.deepEqual(compactionRegistry.decisions.get("session-0"), { revision: 2 }, "a recently evaluated long-lived session must remain visible");
	assert.equal(compactionRegistry.decisions.has("session-1"), false, "the oldest untouched decision is evicted first");
	assert.equal(compactionRegistry.decisions.has("new-session"), true);
	console.log("PASS compaction diagnostics keep the most recently evaluated sessions within their fixed bound");
} finally {
	compactionRegistry.decisions.clear();
	for (const [id, decision] of originalDecisions) compactionRegistry.decisions.set(id, decision);
}

const require = createRequire(import.meta.url);
const moduleUrl = pathToFileURL(require.resolve("dsh-enhanced/compaction")).href;
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const baselineEngines = new Set(compactionRegistry.engines.keys());
const ctx = new Context(), fibers = [], unregisters = [], leases = [];
const log = { info() {}, warn() {}, error() {}, debug() {} };
ctx.reflect.provide("logger", Object.assign(() => log, log));
async function mount(plugin, config) {
	const fiber = ctx.plugin(plugin, config);
	fibers.push(fiber);
	await fiber.await();
}
try {
	await mount(Loader, { baseUrl: new URL("../", import.meta.url).href });
	ctx.loader.builtins.group = Group;
	await mount(SessionStore); await mount(SessionData);
	await mount(SessionProjections);
	await mount(LlmRuntime);
	await mount(TokenMeter);
	await mount(Agents);
	await mount(AgentPresetRegistry, { default: "lifecycle-fixture-0" });
	for (let index = 0; index < 3; index++) {
		const id = "lifecycle-fixture-" + index;
		const before = new Set(compactionRegistry.engines.keys());
		const unregister = await ctx.agentPresets.register({
			id,
			plugins: [{
				id: "compaction-group", name: "cordis:group", group: true,
				isolate: { compaction: true },
				config: [{ id: "compaction-basic", name: moduleUrl, config: { auto: false, thresholdRatio: 0.85, smart: true } }]
			}]
		});
		unregisters.push(unregister);
		const engines = [...compactionRegistry.engines.keys()].filter(engine => !before.has(engine));
		assert.equal(engines.length, 1, "native preset activation registers exactly one live engine");
		const [engine] = engines;
		assert(engine instanceof SmartCompactionEngine);
		const entry = compactionRegistry.engines.get(engine);
		assert.equal(entry.version, version);
		assert.equal(entry.thresholdRatio, 0.85);
		assert.equal(entry.smart.enabled, true);
		const lease = await ctx.agentPresets.acquireScope(id);
		leases.push(lease);
		await unregister();
		assert(compactionRegistry.engines.has(engine), "retiring a preset preserves an engine still owned by a native scope lease");
		await lease[Symbol.asyncDispose]();
		assert.equal(compactionRegistry.engines.has(engine), false, "native scope disposal removes the engine and its strong context reference");
		await lease[Symbol.asyncDispose]();
		assert.equal(compactionRegistry.engines.size, baselineEngines.size, "repeated preset mount/unmount cannot grow the diagnostic inventory");
	}
	assert.equal(ctx.get("compaction"), undefined, "preset engines remain isolated from the root");
	console.log("PASS native Cordis preset leases retain live compaction diagnostics and remove them on disposal across repeated generations");
} finally {
	for (const lease of leases.reverse()) await lease[Symbol.asyncDispose]();
	for (const unregister of unregisters.reverse()) await unregister();
	for (const fiber of fibers.reverse()) await fiber.dispose();
}
assert.deepEqual(new Set(compactionRegistry.engines.keys()), baselineEngines);
