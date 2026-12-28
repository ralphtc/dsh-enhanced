// Real native loop and adapter; inference is a deterministic in-memory oracle.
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
import Tools, { defineTool } from "@deepseek-ai/dsh-tools";
import * as NativeToolRegistry from "@deepseek-ai/dsh-tool-registry-native";
import Prompt from "@deepseek-ai/dsh-system-prompt";
import Commands from "@deepseek-ai/dsh-commands";
import Jobs from "@deepseek-ai/dsh-jobs-local";
import SessionController from "@deepseek-ai/dsh-api-session-controller";
import Typert from "@deepseek-ai/dsh-typert-registry";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai/models";
import { convertMessages } from "@earendil-works/pi-ai/api/openai-completions";
import Engine, { nativePressure } from "../lib/compaction.js";
import { bindPreferences } from "../lib/compaction-preferences.js";
import { registerContinuation, bindContinuationPreferences, saveContinuationPreferences, continuationSettings, continuationCandidate, carriedReasoning, REASONING_CARRY_CHARS, CONTINUATION_SOURCE, SHORTENED_NOTICE } from "../lib/continuation.js";

import { ModelResidency, residencyOptions } from "../lib/model-residency.js";

const target = { provider: "continuation-fixture", model: "local-oracle" };
const model = { ...target, id: target.model, name: target.model, api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 180000, maxTokens: 40000,
	reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const calls = [], plans = [], warnings = [];
let toolRuns = 0, heldTool;
const provider = createProvider({ id: target.provider, baseUrl: model.baseUrl, models: [model],
	auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } },
	api: { stream() { throw Error("Unexpected provider method"); }, streamSimple(model, context, options) {
		const plan = plans.shift(); assert(plan, "unexpected model request");
		calls.push({ plan, context, options });
		return { async *[Symbol.asyncIterator]() {
			if (plan.error) throw Error(plan.error);
			const content = plan.tool ? [{ type: "toolCall", id: "fixture-tool-call", name: "fixture_tool", arguments: {} }]
				: [...plan.reasoning ? [{ type: "thinking", thinking: plan.reasoning }] : [], { type: "text", text: plan.text ?? "Completed the unfinished work." }];
			const at = content.length - 1;
			const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, content, stopReason: plan.limit ? "length" : plan.tool ? "toolUse" : "stop", timestamp: Date.now(),
				usage: { input: plan.input ?? 1000, output: plan.output ?? 100, cacheRead: 0, cacheWrite: 0, totalTokens: (plan.input ?? 1000) + (plan.output ?? 100), cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			if (plan.tool) {
				yield { type: "toolcall_start", contentIndex: 0, partial: message };
				yield { type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial: message };
			} else {
				if (plan.reasoning) {
					yield { type: "thinking_start", contentIndex: 0, partial: message };
					yield { type: "thinking_delta", contentIndex: 0, delta: plan.reasoning, partial: message };
					yield { type: "thinking_end", contentIndex: 0, content: plan.reasoning, partial: message };
				}
				yield { type: "text_start", contentIndex: at, partial: message };
				yield { type: "text_delta", contentIndex: at, delta: content[at].text, partial: message };
				if (plan.partialError) throw Error(plan.partialError);
				if (plan.hold) {
					plan.started = true;
					await new Promise((resolve, reject) => { plan.release = resolve; options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true }); });
				}
				yield { type: "text_end", contentIndex: at, content: content[at].text, partial: message };
			}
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
const waitFor = async predicate => { for (let i = 0; i < 600 && !predicate(); i++) await new Promise(r => setTimeout(r, 5)); assert(predicate(), "fixture timed out: " + warnings.slice(-3).join("\n")); };
const settle = async agent => { await agent.whenIdle(); await new Promise(r => setTimeout(r, 30)); await agent.whenIdle(); };
const events = agent => Array.from({ length: agent.session.seq }, (_, seq) => agent.session.eventAt(seq));
const lastUserText = call => {
	const content = call.context.messages.findLast(m => m.role === "user")?.content ?? "";
	return typeof content === "string" ? content : content.filter(b => b.type === "text").map(b => b.text).join("");
};
// The fixture replaces the provider API, so convert like the real one to see what a server would receive.
const wire = call => JSON.stringify(convertMessages(model, call.context, { supportsDeveloperRole: false, requiresThinkingAsText: false, requiresReasoningContentOnAssistantMessages: false, thinkingFormat: "openai" }, {}));
const autoInputs = agent => events(agent).filter(e => e.type === "user/message" && e.surfaceOp === "append" && e.data.source.kind === CONTINUATION_SOURCE && e.data.source.mode === "automatic");
const notices = agent => events(agent).filter(e => e.type === "user/message" && e.surfaceOp === "append" && e.data.source.kind === CONTINUATION_SOURCE);
let config = { autoContinue: false, maxContinuations: 2 }, smart = { enabled: true, ceilingPercent: 90 };
const release = bindContinuationPreferences({ read: () => config, async write(next) { config = next; } });
const unbind = bindPreferences({ read: () => smart, async write(next) { smart = next; } });
async function agentFor(id) { const handle = await ctx.agents.create({ sessionId: id, agentOptions: { ...target, maxTokens: 40000 } }); handles.push(handle); return handle.agent; }
let owner;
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
	ctx.tools.register(defineTool({ name: "fixture_tool", description: "In-memory fixture", parameters: {}, output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] }, async execute() { toolRuns++; if (heldTool) { heldTool.started = true; await heldTool.promise; } return "done"; } }));
	const routes = [];
	ctx.reflect.provide("webServer", { register(row) { routes.push(row); return () => {}; } });
	const getOwner = registerContinuation(ctx, { readBody: async (req, res, max) => { if (Buffer.byteLength(req.body) > max) { res.writeHead(413); res.end(); return null; } return Buffer.from(req.body); }, sendJson(res, status, value) { res.writeHead(status); res.end(JSON.stringify(value)); } });
	await waitFor(() => getOwner()); owner = getOwner();
	const route = routes.find(row => row.path === "/dsh-enhanced/continue");
	const invoke = async (body, headers = {}, method = "POST") => {
		const res = { status: 0, body: "", writeHead(status) { this.status = status; }, end(value) { this.body = value; } };
		await route.handler({ method, headers: { cookie: "fixture", "x-dsh-enhanced": "1", "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, res); return res;
	};
	assert.equal((await invoke({}, {}, "GET")).status, 200); assert(!continuationSettings().autoContinue);
	assert.equal(route.auth, "required", "DSH checks the browser sign-in before the handler");
	assert.equal((await invoke({}, { "sec-fetch-site": "cross-site" })).status, 403);
	assert.equal((await invoke({}, { "x-dsh-enhanced": "" })).status, 403);
	assert.equal((await invoke({}, { "content-type": "text/plain" })).status, 415);
	assert.equal((await invoke({}, {}, "DELETE")).status, 405);
	for (const body of [{}, { action: "settings", settings: { autoContinue: true, maxContinuations: 0 } }, { action: "settings", settings: { autoContinue: true, maxContinuations: 6 } }, { action: "continue", sessionId: "a", messageId: "b", prompt: "injected" }]) assert.equal((await invoke(body)).status, 400);
	assert.equal((await invoke({ action: "continue", text: "x".repeat(5000) })).status, 413);
	console.log("PASS continuation settings default off; authenticated route rejects CSRF, wrong methods, body types, oversize requests, injected prompts and invalid limits");

	const stopped = await agentFor("stopped"); const hold = { text: "A partial function begins here", hold: true }; plans.push(hold);
	stopped.followup(user("Implement the requested function")); await waitFor(() => hold.started); stopped.cancel({ kind: "user" }); await settle(stopped);
	const candidate = continuationCandidate(stopped.session); assert.equal(candidate?.mode, "stopped");
	assert.equal(autoInputs(stopped).length, 0);
	plans.push({ text: "and finishes using the preserved state." });
	const request = { action: "continue", sessionId: String(stopped.id), messageId: candidate.messageId };
	const receipts = await Promise.all([invoke(request), invoke(request)]);
	assert.equal(receipts.filter(r => r.status === 200).length, 1); await settle(stopped);
	assert.equal(events(stopped).filter(e => e.type === "user/message" && e.data.source.kind === CONTINUATION_SOURCE).length, 1);
	assert.equal(continuationCandidate(stopped.session), null); assert.equal((await invoke(request)).status, 409);
	assert(JSON.stringify(calls.at(-1).context.messages).includes(hold.text));
	assert(!lastUserText(calls.at(-1)).includes("<previous_reasoning>"));
	assert(lastUserText(calls.at(-1)).startsWith("Your previous reply was stopped by the user after this text: «A partial function begins here»\nContinue from exactly that point, mid-sentence"));
	assert(!lastUserText(calls.at(-1)).includes("tool action"), "no tool warning when the turn used no tools");
	console.log("PASS real Stop preserves its partial; one-click Continue uses that prefix, rejects stale/double clicks, and successful turns have no Continue action");

	// The adapter drops a stopped reply's thinking, so without the carried copy
	// the model would see none of it.
	const thinker = await agentFor("stopped-reasoning"), thought = { reasoning: "Plan: binary-search the sorted ids, then patch the cache.", text: "The search loop starts", hold: true };
	plans.push(thought); thinker.followup(user("Fix the lookup")); await waitFor(() => thought.started); thinker.cancel({ kind: "user" }); await settle(thinker);
	assert.equal(continuationCandidate(thinker.session)?.reasoning, thought.reasoning);
	plans.push({ text: "and the loop is finished." }); await owner.resume(String(thinker.id), continuationCandidate(thinker.session).messageId); await settle(thinker);
	const resumed = wire(calls.at(-1));
	assert(resumed.includes(thought.text)); assert.equal(resumed.split(thought.reasoning).length - 1, 1);
	assert(lastUserText(calls.at(-1)).includes("<previous_reasoning>\n" + thought.reasoning + "\n</previous_reasoning>"));
	// Once the continuation is over, later requests see a one-line note; the log keeps the full notice.
	plans.push({ text: "The test is added." }); thinker.followup(user("Now add a test")); await settle(thinker);
	const later = wire(calls.at(-1));
	assert(later.includes(SHORTENED_NOTICE) && !later.includes("<previous_reasoning>") && !later.includes(thought.reasoning) && later.includes(thought.text), later);
	const log = events(thinker), full = notices(thinker), shortened = log.findIndex(e => e.type === "user/message" && e.surfaceOp !== "append" && e.data.source.kind === CONTINUATION_SOURCE);
	assert.equal(full.length, 1); assert(full[0].data.content[0].text.includes("<previous_reasoning>"));
	assert.equal(log[shortened].surfaceOp.startSeq, full[0].seq); assert(!thinker.session.surface.nodes.includes(full[0].seq));
	assert.equal(log[shortened - 1].type, "compaction/prune");
	assert.equal(log[shortened - 1].data.shadowedTokenCount, ctx.tokenMeter.estimateMessage(thinker.session.deriveEventMessage(full[0])));
	plans.push({ text: "Done again." }); thinker.followup(user("And another")); await settle(thinker);
	assert.equal(events(thinker).filter(e => e.type === "user/message" && e.surfaceOp !== "append").length, 1, "a notice is shortened once");
	// A reply stopped before it wrote any answer is described as such.
	const pondering = await agentFor("stopped-while-reasoning"), ponder = { reasoning: "Weighing the two schemas first.", text: "", hold: true };
	plans.push(ponder); pondering.followup(user("Pick a schema")); await waitFor(() => ponder.started); pondering.cancel({ kind: "user" }); await settle(pondering);
	assert.equal(continuationCandidate(pondering.session)?.stoppedAt, "reasoning");
	plans.push({ text: "Schema B." }); await owner.resume(String(pondering.id), continuationCandidate(pondering.session).messageId); await settle(pondering);
	assert(lastUserText(calls.at(-1)).startsWith("Your previous reply was stopped by the user while it was still reasoning, before it wrote an answer."));
	assert(lastUserText(calls.at(-1)).includes(ponder.reasoning));
	// Stopped again during its continuation: the earlier notice is shortened, so the new one carries both reasoning parts.
	const twice = await agentFor("stopped-twice"), first = { reasoning: "Outline: five sections, budget first.", text: "", hold: true }, second = { reasoning: "Section one drafted mentally.", text: "", hold: true };
	plans.push(first); twice.followup(user("Write the report")); await waitFor(() => first.started); twice.cancel({ kind: "user" }); await settle(twice);
	plans.push(second); await owner.resume(String(twice.id), continuationCandidate(twice.session).messageId); await waitFor(() => second.started); twice.cancel({ kind: "user" }); await settle(twice);
	assert.equal(continuationCandidate(twice.session)?.reasoning, first.reasoning + "\n\n" + second.reasoning);
	plans.push({ text: "The report." }); await owner.resume(String(twice.id), continuationCandidate(twice.session).messageId); await settle(twice);
	const chained = wire(calls.at(-1));
	assert(chained.includes(SHORTENED_NOTICE)); assert.equal(chained.split(first.reasoning).length - 1, 1, "the first reasoning survives once, in the newest notice");
	assert(lastUserText(calls.at(-1)).includes("<previous_reasoning>\n" + first.reasoning + "\n\n" + second.reasoning + "\n</previous_reasoning>"));
	await saveContinuationPreferences({ autoContinue: true, maxContinuations: 1 });
	const limited = await agentFor("limit-reasoning"), limitThought = "Halfway: three of five migrations written.";
	plans.push({ limit: true, reasoning: limitThought, text: "Migration 3 adds" }, { text: "Migrations 4 and 5 are done." }); limited.followup(user("Write the migrations")); await settle(limited);
	assert.equal(autoInputs(limited).length, 1); assert(lastUserText(calls.at(-1)).includes(limitThought));
	await saveContinuationPreferences({ autoContinue: false, maxContinuations: 2 });
	const long = "x".repeat(REASONING_CARRY_CHARS) + "\nlatest step", kept = carriedReasoning(long);
	assert(kept.startsWith("[earlier reasoning omitted]\n") && kept.endsWith("latest step") && kept.length <= REASONING_CARRY_CHARS + 40);
	assert.equal(carriedReasoning("short"), "short"); assert.equal(carriedReasoning("a😀b", 2), "[earlier reasoning omitted]\nb");
	console.log("PASS Continue carries the interrupted reasoning (stopped and output-limited) exactly once, bounded to its most recent part; later requests see a priced one-line note instead; a stop during reasoning is described as such; a reply stopped twice keeps both reasoning parts");

	// Empty provider failures retain a durable manual recovery anchor. No real
	// model is started and errors never start an automatic retry chain.
	await saveContinuationPreferences({ autoContinue: false, maxContinuations: 2 });
	const recovery = await agentFor("empty-failed-continuation");
	plans.push({ limit: true, reasoning: "Use the validated schema; implement the migration next.", text: "" });
	recovery.followup(user("Implement the migration")); await settle(recovery);
	const original = continuationCandidate(recovery.session);
	assert.equal(original.mode, "limit");
	plans.push({ error: "upstream command exited prematurely" });
	recovery.followup(user("continuer")); await settle(recovery);
	let retry = continuationCandidate(recovery.session);
	assert.equal(retry?.mode, "retry"); assert.equal(retry.resumeMode, "limit");
	assert.equal(retry.reasoning, original.reasoning); assert.equal(retry.stoppedAt, "reasoning");
	assert.notEqual(retry.messageId, original.messageId);
	assert.equal((await invoke({ action: "continue", sessionId: String(recovery.id), messageId: original.messageId })).status, 409);
	const retryId = retry.messageId;
	// Retry can itself fail, be reconstructed after controller reload, and be
	// retried again even after the prior notice was priced/shortened.
	plans.push({ error: "still unavailable" }); await owner.resume(String(recovery.id), retryId); await settle(recovery);
	retry = continuationCandidate(recovery.session); assert.equal(retry?.mode, "retry"); assert.equal(retry.reasoning, original.reasoning);
	plans.push({ error: "still unavailable" }); await owner.resume(String(recovery.id), retry.messageId); await settle(recovery);
	const { ContinuationController: ReloadedController } = await import("../lib/continuation.js");
	owner.close(); owner = new ReloadedController(ctx); owner.install();
	retry = continuationCandidate(recovery.session); assert.equal(retry?.mode, "retry"); assert.equal(retry.reasoning, original.reasoning);
	plans.push({ text: "Implemented the migration and verified it." }); await owner.resume(String(recovery.id), retry.messageId); await settle(recovery);
	assert.equal(continuationCandidate(recovery.session), null);
	assert(lastUserText(calls.at(-1)).includes("failed before producing output"));
	assert(lastUserText(calls.at(-1)).includes("was cut off at its output limit"));
	assert(lastUserText(calls.at(-1)).includes("next concrete step"));
	assert.equal(wire(calls.at(-1)).split(original.reasoning).length - 1, 1);
	assert.equal(notices(recovery).length, 3);
	console.log("PASS output limit → empty failed typed Continue → failed Play retries → controller reload → successful manual recovery; reasoning survives once and stale anchors fail closed");

	const fresh = await agentFor("failed-new-instruction");
	plans.push({ limit: true, reasoning: "OLD TASK PRIVATE PLAN", text: "old unfinished answer" }); fresh.followup(user("Old task")); await settle(fresh);
	plans.push({ error: "server unavailable" }); fresh.followup(user("Ignore that task. Review the new parser instead.")); await settle(fresh);
	const newer = continuationCandidate(fresh.session); assert.equal(newer?.mode, "retry"); assert.equal(newer.stoppedAt, "request"); assert.equal(newer.reasoning, "");
	plans.push({ text: "Reviewed the new parser." }); await owner.resume(String(fresh.id), newer.messageId); await settle(fresh);
	assert(lastUserText(calls.at(-1)).includes("latest instructions")); assert(!lastUserText(calls.at(-1)).includes("OLD TASK PRIVATE PLAN"));
	assert.equal(continuationCandidate(fresh.session), null);
	const partialFailure = await agentFor("partial-failure"); plans.push({ text: "prefix already generated", partialError: "lost connection" }); partialFailure.followup(user("Task")); await settle(partialFailure);
	assert.equal(continuationCandidate(partialFailure.session), null, "a failed attempt with content must not be called empty");
	const toolFailure = await agentFor("tool-then-failure"); const runsBefore = toolRuns;
	plans.push({ tool: true }, { error: "backend unavailable after tool" }); toolFailure.followup(user("Do the task")); await settle(toolFailure);
	assert.equal(toolRuns, runsBefore + 1); assert.equal(continuationCandidate(toolFailure.session), null, "do not automatically repeat side effects");
	await saveContinuationPreferences({ autoContinue: true, maxContinuations: 2 });
	const noAuto = await agentFor("error-stops-auto"); plans.push({ limit: true, text: "unfinished" }, { error: "backend resource failure" }); noAuto.followup(user("Task")); await settle(noAuto);
	assert.equal(autoInputs(noAuto).length, 1); assert.equal(continuationCandidate(noAuto.session)?.mode, "retry"); assert.equal(plans.length, 0);
	console.log("PASS newer instructions retry themselves; partial output/tool activity refuse empty recovery; backend failure pauses automation without a retry storm");

	await saveContinuationPreferences({ autoContinue: true, maxContinuations: 2 });
	const capped = await agentFor("capped"); plans.push({ limit: true, text: "first partial" }, { limit: true, text: "second partial" }, { limit: true, text: "third partial" });
	capped.followup(user("Long task")); await settle(capped);
	assert.equal(autoInputs(capped).length, 2); assert.equal(continuationCandidate(capped.session)?.mode, "limit"); assert.equal(plans.length, 0);
	console.log("PASS output-limit follow-ups start fresh native turns and stop at the configured chain limit");

	const repeated = await agentFor("repeated"); plans.push({ limit: true, text: "same partial" }, { limit: true, text: "same partial" }); repeated.followup(user("Task")); await settle(repeated);
	assert.equal(autoInputs(repeated).length, 1); assert(continuationCandidate(repeated.session).repeated);
	const priorToolRuns = toolRuns;
	const tool = await agentFor("tools-after-limit"); plans.push({ limit: true, text: "Need to inspect state next" }, { tool: true }, { text: "Verified tool result and completed." }); tool.followup(user("Use the tool")); await settle(tool);
	assert.equal(toolRuns, priorToolRuns + 1); assert.equal(autoInputs(tool).length, 1); assert.equal(events(tool).at(-1).data.reason.kind, "completed");
	assert(!autoInputs(tool)[0].data.content[0].text.includes("tool action"), "the interrupted turn itself used no tools");
	assert(lastUserText(calls.at(-1)).startsWith("Your previous reply was cut off at its output limit"), "the continuation's own later steps keep the full notice");
	const toolFirst = await agentFor("limit-after-tools"); plans.push({ tool: true }, { limit: true, text: "After checking, the summary" }, { text: "is complete." }); toolFirst.followup(user("Check then summarise")); await settle(toolFirst);
	assert.equal(autoInputs(toolFirst).length, 1); assert(autoInputs(toolFirst)[0].data.content[0].text.includes("Before repeating a tool action, check whether it already ran"));
	console.log("PASS repeated output stops automation; a continued native turn can execute tools and produce its final answer without the sticky max-tokens defect; the tool warning appears only after tool use");

	const stopping = await agentFor("stop-auto"), holdAuto = { text: "continued partial", hold: true };
	plans.push({ limit: true, text: "initial partial" }, holdAuto); stopping.followup(user("Long task")); await waitFor(() => holdAuto.started); stopping.cancel({ kind: "user" }); await settle(stopping);
	assert.equal(autoInputs(stopping).length, 1); assert.equal(continuationCandidate(stopping.session)?.mode, "stopped");
	const queue = await agentFor("queued-user"); const removeQueue = ctx.on("agent/status", ({ agent, status }) => { if (agent === queue && status === "idle" && !autoInputs(queue).length && continuationCandidate(queue.session)?.mode === "limit") { removeQueue(); agent.followup(user("New user instruction wins")); } });
	plans.push({ limit: true, text: "cut short" }, { text: "Followed the newer instruction." }); queue.followup(user("Task")); await settle(queue);
	assert.equal(autoInputs(queue).length, 0);
	console.log("PASS Stop cancels an automatic follow-up without bouncing back; queued user instructions win the idle race");

	const race = await agentFor("claimed-race"); await saveContinuationPreferences({ autoContinue: false, maxContinuations: 2 });
	plans.push({ limit: true, text: "partial before race" }); race.followup(user("Task")); await settle(race);
	const block = Promise.withResolvers(), entered = Promise.withResolvers();
	const disposeRace = ctx.on("agent/pre-step", async ({ agent, messages }, next) => { if (agent === race && messages.some(m => m.source.kind === CONTINUATION_SOURCE)) { entered.resolve(); await block.promise; } return next(); });
	const pending = owner.resume(String(race.id), continuationCandidate(race.session).messageId); await pending; await entered.promise;
	race.followup(user("Latest human task")); plans.push({ text: "Human task done" }); block.resolve(); await settle(race); disposeRace();
	assert.equal(events(race).filter(e => e.type === "user/message" && e.data.source.kind === CONTINUATION_SOURCE).length, 0);
	assert(JSON.stringify(calls.at(-1).context.messages).includes("Latest human task"));
	console.log("PASS a competing message arriving during pre-step cancels the queued continuation and preserves the human work");

	const maintenance = await agentFor("maintenance"); plans.push({ limit: true, text: "partial before maintenance" }); maintenance.followup(user("Task")); await settle(maintenance);
	const m = Promise.withResolvers(); const heldMaintenance = maintenance.runMaintenance(async () => m.promise);
	await assert.rejects(owner.resume(String(maintenance.id), continuationCandidate(maintenance.session).messageId), /idle/); m.resolve(); await heldMaintenance;
	console.log("PASS maintenance counts as busy even when the public agent status says idle");

	// Exercise both schedulers at the real pre-step seam, including a failed
	// summary that the native Basic handler would otherwise swallow.
	for (const enabled of [true, false]) {
		smart = { enabled, ceilingPercent: 90 };
		const compact = await agentFor("compact-" + enabled); plans.push({ limit: true, text: "partial before compact" }); compact.followup(user("Task")); await settle(compact);
		const before = calls.length;
		const fail = ctx.on("agent/pre-step", async ({ agent, messages }, next) => {
			if (agent === compact && messages.some(m => m.source.kind === CONTINUATION_SOURCE)) agent.session.append("compaction/end", { reason: "pressure", error: "fixture summary failed" });
			return next();
		});
		await owner.resume(String(compact.id), continuationCandidate(compact.session).messageId); await settle(compact); fail();
		assert.equal(calls.length, before); assert.equal(events(compact).findLast(e => e.type === "turn/end").data.reason.kind, "error");
		// DSH returns a failed turn's claimed input to the inbox.
		assert.equal(compact.inbox.nextTurn.length, 0, "the stopped notice is not left queued for the next message");
	}
	console.log("PASS failed pre-step compaction cannot dispatch a continuation with Smart on or off, and leaves no notice queued");

	for (const enabled of [true, false]) {
		smart = { enabled, ceilingPercent: 90 };
		for (const outcome of ["success", "summary-failure", "provider-failure"]) {
			const fail = outcome === "summary-failure", providerFailure = outcome === "provider-failure";
			const compact = await agentFor("real-compact-" + enabled + "-" + outcome);
			plans.push({ text: "Earlier completed work. ".repeat(15000), output: 100000 }); compact.followup(user("Build a substantial initial history")); await settle(compact);
			plans.push({ text: "Unfinished new work. ".repeat(5000), limit: true, input: 101000, output: 40000 }); compact.followup(user("Continue the work")); await settle(compact);
			const before = calls.length;
			plans.push(fail ? { error: "fixture summary unavailable" } : { text: "Checkpoint preserves task, constraints, tool state and remaining work." });
			if (!fail) plans.push(providerFailure ? { error: "backend unavailable after successful compaction" } : { text: "Finished after the preserved checkpoint." });
			await owner.resume(String(compact.id), continuationCandidate(compact.session).messageId); await settle(compact);
			assert(events(compact).some(e => e.type === "compaction/end"), "continuation must exercise real native compaction");
			assert.equal(calls.length - before, fail ? 1 : 2);
			assert.equal(compact.inbox.nextTurn.length, 0, "no Continue notice is left queued");
			assert.equal(events(compact).some(e => e.type === "compaction/summary"), !fail);
			assert.equal(events(compact).findLast(e => e.type === "turn/end").data.reason.kind, fail || providerFailure ? "error" : "completed");
			if (providerFailure) {
				const retry = continuationCandidate(compact.session);
				assert.equal(retry?.mode, "retry", "successful compaction must not erase the recovery anchor on backend failure");
				plans.push({ text: "Recovered after compaction and completed." });
				await owner.resume(String(compact.id), retry.messageId); await settle(compact);
				assert.equal(events(compact).findLast(e => e.type === "turn/end").data.reason.kind, "completed");
			}
		}
	}
	console.log("PASS actual Smart and stock summary pipelines compact before continuation; successful summaries proceed and failed summaries dispatch no answer");

	await saveContinuationPreferences({ autoContinue: true, maxContinuations: 2 });
	const goals = new Map(); ctx.reflect.provide("goals", { get: agent => goals.get(agent) });
	for (const phase of ["active", "paused", "blocked"]) {
		const goalAgent = await agentFor("goal-" + phase); goals.set(goalAgent, { phase }); plans.push({ limit: true, text: "goal partial" }); goalAgent.followup(user("Goal task")); await settle(goalAgent); assert.equal(autoInputs(goalAgent).length, 0);
	}
	console.log("PASS active, paused and blocked goals do not acquire a competing automatic driver");

	// Real native agent/tool/maintenance boundaries, with virtual time and a
	// fake manager. Nothing here contacts inference, Docker or the GPU.
	let residencyClock = 0; const residencyCalls = [];
	const residency = new ModelResidency(ctx, residencyOptions({ enabled: true, provider: target.provider, models: [target.model], backendIdleUnloadingDisabled: true }), {
		now: () => residencyClock,
		fetch: async (url, options) => { residencyCalls.push({ url, method: options.method }); return new Response(JSON.stringify({ running: [{ model: target.model, state: "ready" }] })); }
	});
	residency.install();
	try {
		const active = await agentFor("residency-long-native-tool");
		heldTool = Promise.withResolvers(); plans.push({ tool: true }, { text: "Completed after the long tool." });
		active.followup(user("Execute the long tool")); await waitFor(() => heldTool.started);
		residencyClock += 20 * 60000; await residency.tick(); assert.equal(residencyCalls.length, 0);
		heldTool.resolve(); heldTool = undefined; await settle(active);
		residencyClock += 299999; await residency.tick(); assert.equal(residencyCalls.length, 0);
		residencyClock++; await residency.tick(); assert.equal(residencyCalls.length, 2);
		assert.equal(residencyCalls.at(-1).method, "POST");
		const holdMaintenance = Promise.withResolvers();
		const maintenance = active.runMaintenance(async () => holdMaintenance.promise);
		await waitFor(() => active.phase.kind === "maintenance");
		residencyClock += 20 * 60000; await residency.tick(); assert.equal(residencyCalls.length, 2);
		holdMaintenance.resolve(); await maintenance;
	} finally { heldTool?.resolve(); heldTool = undefined; await residency.close(); }
	console.log("PASS actual native long-running tools and maintenance hold model residency; completed prompts permit a targeted unload only after the full idle grace");

	assert(!warnings.some(line => line.includes("left full length")), warnings.join("\n"));
	owner.close(); assert.equal(owner.states.size, 0); assert.equal(plans.length, 0);
	const historical = await agentFor("historical-max"); plans.push({ limit: true, text: "old partial" }); historical.followup(user("Task")); await settle(historical);
	const { ContinuationController } = await import("../lib/continuation.js"); owner = new ContinuationController(ctx); owner.install(); await settle(historical); assert.equal(autoInputs(historical).length, 0);
	console.log("PASS teardown clears reservations and timers; reopening the plugin never auto-resumes historical output limits");
} finally {
	owner?.close(); release(); unbind(); for (const handle of handles.reverse()) await handle.dispose(); for (const fiber of fibers.reverse()) await fiber.dispose();
}
