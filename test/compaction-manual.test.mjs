import { registerTaskQuality, reviewMessage } from "../lib/task-quality.js";
import { appendPluginRecord } from "@deepseek-ai/dsh-session-store";
// /compact runs DSH's own compactNow as a tracked job. Real command registry,
// agent maintenance lock, jobs, session transaction, adapter and SDK; the
// inference boundary is an in-memory oracle only.
import assert from "node:assert/strict";
import { Context } from "@deepseek-ai/cordis";
import Sessions from "@deepseek-ai/dsh-session-store";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import Projections from "@deepseek-ai/dsh-session-projection";
import Llm, { createUserMessage, createAssistantMessage } from "@deepseek-ai/dsh-llm";
import Meter from "@deepseek-ai/dsh-token-meter";
import Agents from "@deepseek-ai/dsh-agent";
import Loop from "@deepseek-ai/dsh-agent-loop";
import Tools from "@deepseek-ai/dsh-tools";
import Prompt from "@deepseek-ai/dsh-system-prompt";
import Commands from "@deepseek-ai/dsh-commands";
import Jobs from "@deepseek-ai/dsh-jobs-local";
import * as StockCommand from "@deepseek-ai/dsh-command-compact";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai/models";
import { buildBaseOptions } from "@earendil-works/pi-ai/api/simple-options";
import Engine, { nativePressure } from "../lib/compaction.js";
import { bindPreferences } from "../lib/compaction-preferences.js";
import { manualOperations, startManualCompaction } from "../lib/compaction-manual.js";

const target = { provider: "manual-fixture", model: "small" };
const base = { provider: target.provider, api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 180000, maxTokens: 40000,
 reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const models = [{ ...base, id: "small", name: "small" }, { ...base, id: "large", name: "large", contextWindow: 215000 }, { ...base, id: "tiny", name: "tiny", contextWindow: 60000 }];
const calls = [], gates = [], warnings = [];
let mode = "success";
const provider = createProvider({ id: target.provider, baseUrl: base.baseUrl,
 auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } }, models,
 api: { stream() { throw Error("Unexpected inference"); }, streamSimple(model, context, options) {
  const cap = buildBaseOptions(model, context, options, "fixture").maxTokens;
  const call = { cap, model: model.id, text: context.messages.map(m => JSON.stringify(m.content)).join(""), mode };
  calls.push(call);
  if (mode === "truncated-once") mode = "success";
  return { async *[Symbol.asyncIterator]() {
   if (call.mode === "hold") await new Promise((resolve, reject) => {
    gates.push(resolve);
    options.signal?.addEventListener("abort", () => reject(options.signal.reason), { once: true });
   });
   options.signal?.throwIfAborted();
   if (call.mode === "error") throw Error("fixture provider unavailable");
   const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id,
    content: [{ type: "text", text: "Checkpoint: preserve constraints, completed changes, remaining work and tool results." }],
    stopReason: call.mode.startsWith("truncated") ? "length" : "stop", timestamp: Date.now(),
    usage: { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 1100,
     cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
   yield { type: "text_start", contentIndex: 0, partial: message };
   yield { type: "text_delta", contentIndex: 0, delta: message.content[0].text, partial: message };
   yield { type: "text_end", contentIndex: 0, content: message.content[0].text, partial: message };
   yield { type: "done", reason: call.mode.startsWith("truncated") ? "length" : "stop", message };
  } };
 } } });
const profiles = new Map([[target.provider, { piProvider: provider, modelErrors: new Map(), configuredMaxTokens: new Map(models.map(m => [m.id, m.maxTokens])), streamIdleTimeoutMs: 10000 }]]);
const adapter = new PiAiAdapter({ profiles: () => profiles, resolveApiKey: async () => "fixture" });
const ctx = new Context(), fibers = [], handles = [];
const log = { info() {}, debug() {}, warn(line) { warnings.push(line); }, error(line) { warnings.push(line); } };
ctx.reflect.provide("logger", Object.assign(() => log, log));
async function mount(plugin, config) { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); }
let prefs = { enabled: true, ceilingPercent: 95 };
const unbind = bindPreferences({ read: () => prefs, async write(next) { prefs = next; } });
const signal = () => new AbortController().signal;
const user = text => createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text }] });
const waitFor = async predicate => { for (let i = 0; i < 300 && !predicate(); i++) await new Promise(r => setTimeout(r, 5)); assert(predicate(), "fixture timed out"); };
async function agentFor(id, { size = 60000, count = 10 } = {}) {
 const handle = await ctx.agents.create({ sessionId: id, agentOptions: { ...target, maxTokens: 40000 } });
 handles.push(handle); const agent = handle.agent, session = agent.session;
 session.append("request/header", { header: { config: { ...target, maxTokens: 40000 } }, reason: "initial" });
 session.append("turn/start", { turn: 1 });
 for (let i = 0; i < count; i++) {
  session.append("step/start", { turn: 1, step: i + 1 });
  session.append("user/message", user("x".repeat(size)), { surfaceOp: "append" });
  session.append("assistant/message", { turn: 1, step: i + 1, message: createAssistantMessage({ source: target, content: [{ type: "text", text: "y".repeat(1490) }] }),
   usage: { inputTokens: 1000, outputTokens: 1000 }, stream: [] }, { surfaceOp: "append" });
  session.append("step/end", { turn: 1, step: i + 1 });
 }
 session.append("turn/end", { turn: 1, reason: { kind: "completed" } });
 return agent;
}
const command = (agent, line = "/compact", sig = signal()) => ctx.commands.execute(agent, line, [], sig);
const latest = agent => [...manualOperations.values()].reverse().find(op => op.session === String(agent.id));
const events = session => Array.from({ length: session.seq }, (_, seq) => session.eventAt(seq));
try {
 for (const plugin of [Sessions, SessionData, Projections, Llm, Meter, Agents, Tools, Prompt, Commands, Jobs]) await mount(plugin);
 ctx.llm.registerAdapter([target.provider], adapter);
 const engineFiber = ctx.plugin(Engine, { thresholdRatio: 0.9, headroomTokens: 4096, maxTokens: 16384 }); await engineFiber.await();
 await mount(StockCommand); await mount(Loop);
 const engine = ctx.compaction;
 registerTaskQuality(ctx,appendPluginRecord);

 const a = await agentFor("manual-disconnect", { size: 20000 });
 assert(engine.manualAgents.has(a), "real agent/created installs exactly this backend's command shadow");
 assert.match(ctx.commands.find(a, "compact").description, /disconnect/);
 await command(a,"/criteria set superseded");
 await command(a,"/criteria set preserve current choice");
 await command(a,"/criteria exclude no additional calls");
 mode = "hold";
 const client = new AbortController(), before = [...a.session.surface.nodes];
 const started = await command(a, "/compact", client.signal);
 assert.match(started.result.text, /Compaction started/);
 client.abort(new Error("browser disconnected"));
 await waitFor(() => gates.length > 0);
 const operation = startManualCompaction(engine, a, signal());
 assert.equal(operation.id, latest(a).id); assert.equal(latest(a).status, "running");
 assert.deepEqual(latest(a).model, target, "the running job names the model DSH will use");
 const duplicate = await command(a);
 assert.match(duplicate.result.text, /already running/); assert.equal(calls.length, 1);
 assert.match((await command(a, "/compact status")).result.text, /running — Compacting/);
 assert.equal(ctx.jobs.list(a.id).filter(j => j.status === "running").length, 1);
 assert.equal(calls[0].cap, 16384, "DSH's configured summary cap");
 assert(calls[0].text.includes("Note from the harness, not from the user, for the checkpoint: Counted from the session log: the user has sent 10 messages"), "the summary request carries the message count");
 gates.shift()(); await operation.promise;
 assert.equal(latest(a).status, "completed"); assert.equal(latest(a).phase, "Checkpoint saved");
 assert(a.session.surface.nodes.length < before.length);
 const note = reviewMessage(a.session,{restore:true,tasks:true,evidence:true,integrity:true,artifacts:true,reminders:false});
 assert.match(note.content[0].text,/absent in summary.*criteria, exclusions/);
 assert.match(note.content[0].text,/preserve current choice/);
 assert.match(note.content[0].text,/no additional calls/);
 assert.doesNotMatch(note.content[0].text,/Acceptance criteria: "superseded"/);
 console.log("PASS restored current pins after a live native checkpoint that omitted both");
 const summary = events(a.session).find(e => e.type === "compaction/summary");
 assert.deepEqual(latest(a).model, { provider: summary.data.provider, model: summary.data.model });
 assert.equal(summary.data.model, "small");
 assert.equal(events(a.session).filter(e => e.type === "compaction/start").length, events(a.session).filter(e => e.type === "compaction/end").length);
 assert.equal(ctx.jobs.list(a.id)[0].kind, "compaction");
 console.log("PASS real /compact starts one server-owned job around DSH's compactNow, survives caller abort, deduplicates and commits a native checkpoint");

 mode = "success";
 const d = await agentFor("manual-pending-model");
 d.session.append("model/selection", { ...target, model: "large" });
 await command(d); await startManualCompaction(engine, d, signal()).promise;
 assert.equal(calls.at(-1).model, "small", "DSH summarizes with the route that last answered, not a later selection");
 assert.equal(latest(d).model.model, "small");
 console.log("PASS the job record follows DSH's summary route");

 mode = "hold";
 const e = await agentFor("manual-cancel", { size: 20000 });
 const oldSurface = [...e.session.surface.nodes];
 await command(e); const cancelled = startManualCompaction(engine, e, signal());
 await waitFor(() => gates.length > 0);
 await command(e, "/compact cancel");
 await assert.rejects(cancelled.promise);
 assert.equal(latest(e).status, "cancelled"); assert.deepEqual([...e.session.surface.nodes], oldSurface);
 assert.equal(events(e.session).filter(e => e.type === "compaction/end").length, 1);
 assert.equal(events(e.session).filter(e => e.type === "compaction/summary").length, 0);
 console.log("PASS explicit cancellation preserves the original surface and closes the durable transaction");

 mode = "truncated";
 const f = await agentFor("manual-truncated", { size: 20000 });
 const countBefore = calls.length, surfaceBefore = [...f.session.surface.nodes];
 await command(f); const failed = startManualCompaction(engine, f, signal());
 await assert.rejects(failed.promise);
 assert.equal(calls.length - countBefore, 2, "a truncated summary gets exactly one corrective retry");
 assert.deepEqual([...f.session.surface.nodes], surfaceBefore);
 assert.equal(latest(f).status, "failed");
 assert.match(latest(f).phase, /truncated/);
 assert.equal(events(f.session).filter(e => e.type === "compaction/start").length, 1);
 assert.equal(events(f.session).filter(e => e.type === "compaction/end").length, 1);
 assert.equal(events(f.session).filter(e => e.type === "compaction/summary").length, 0);
 console.log("PASS a summary still truncated after its one retry fails the job and leaves history intact");

 mode = "truncated-once";
 const r = await agentFor("manual-recovers", { size: 20000 });
 const callsBeforeRetry = calls.length;
 await command(r); await startManualCompaction(engine, r, signal()).promise;
 assert.equal(calls.length - callsBeforeRetry, 2);
 // DSH 0.3 lowers the reasoning level instead of adding a hint.
 if (nativePressure) assert(calls.at(-1).text.includes("shorter handoff"), "the retry asks for a shorter checkpoint");
 assert.equal(latest(r).status, "completed");
 for (const type of ["compaction/start", "compaction/summary", "compaction/end"]) assert.equal(events(r.session).filter(e => e.type === type).length, 1, type);
 console.log("PASS a summary truncated once is retried and commits a single checkpoint");

 // Two chats compact at the same time. Each job owns its own request, counts and outcome.
 mode = "hold"; gates.length = 0;
 const one = await agentFor("separate-one", { size: 20000, count: 9 }), two = await agentFor("separate-two", { size: 20000, count: 11 });
 const twoSurface = [...two.session.surface.nodes], callsBeforePair = calls.length;
 await command(one); const oneJob = startManualCompaction(engine, one, signal());
 await waitFor(() => calls.length === callsBeforePair + 1);
 await command(two); const twoJob = startManualCompaction(engine, two, signal());
 await waitFor(() => gates.length === 2);
 assert.notEqual(oneJob.id, twoJob.id);
 assert.match(calls[callsBeforePair].text, /the user has sent 9 messages/);
 assert.match(calls[callsBeforePair + 1].text, /the user has sent 11 messages/);
 await command(two, "/compact cancel");
 await assert.rejects(twoJob.promise);
 assert.equal(latest(one).status, "running", "cancelling one chat leaves the other running");
 gates[0](); await oneJob.promise;
 assert.equal(latest(one).status, "completed"); assert.equal(latest(two).status, "cancelled");
 assert.deepEqual([...two.session.surface.nodes], twoSurface);
 assert.equal(events(two.session).filter(e => e.type === "compaction/summary").length, 0);
 console.log("PASS chats compact separately; cancelling one never touches the other");

 mode = "error";
 const g = await agentFor("manual-provider-failure", { size: 10000 });
 const callsBefore = calls.length, unchanged = [...g.session.surface.nodes];
 await command(g); await assert.rejects(startManualCompaction(engine, g, signal()).promise);
 assert.equal(calls.length - callsBefore, 1, "unrelated provider failures must not cause paid retries");
 assert.deepEqual([...g.session.surface.nodes], unchanged);
 assert.match(latest(g).phase, /provider unavailable/);
 manualOperations.clear();
 await waitFor(() => events(g.session).some(e => e.type === "job/settled"));
 assert.match((await command(g, "/compact status")).result.text, /failed/);
 console.log("PASS ordinary provider errors do not retry and job status is recoverable from durable facts");

 // The profile's summarizationModel applies to manual and automatic summaries.
 await engineFiber.dispose();
 const profileFiber = ctx.plugin(Engine, { thresholdRatio: 0.9, headroomTokens: 4096, maxTokens: 16384, summarizationProvider: target.provider, summarizationModel: "large" });
 fibers.push(profileFiber); await profileFiber.await();
 mode = "success";
 const h = await agentFor("profile-summary-model", { size: 20000 });
 assert(ctx.compaction.manualAgents.has(h));
 await command(h); const profiled = startManualCompaction(ctx.compaction, h, signal());
 assert.equal(latest(h).model.model, "large");
 await profiled.promise;
 assert.equal(calls.at(-1).model, "large");
 assert.equal(latest(h).model.model, "large");
 console.log("PASS the profile's summarization model is used and reported");
} finally {
 unbind(); for (const handle of handles.reverse()) await handle.dispose();
 for (const fiber of fibers.reverse()) await fiber.dispose();
}
assert.equal(models[0].contextWindow, 180000); assert.equal(models[1].contextWindow, 215000);
console.log("PASS native services and jobs dispose cleanly; model windows are unchanged");
