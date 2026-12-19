// Real DSH loop, pi-ai conversion and native offload projection. The provider
// and attachment bytes are in-memory oracles; no host, model or GPU is used.
import assert from "node:assert/strict";
import { Context } from "@deepseek-ai/cordis";
import Sessions from "@deepseek-ai/dsh-session-store";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import { createSession } from "./support/session-data.mjs";
import Projections from "@deepseek-ai/dsh-session-projection";
import Llm, { LlmError, createUserMessage } from "@deepseek-ai/dsh-llm";
import Meter from "@deepseek-ai/dsh-token-meter";
import Agents from "@deepseek-ai/dsh-agent";
import Loop from "@deepseek-ai/dsh-agent-loop";
import Tools, { defineTool } from "@deepseek-ai/dsh-tools";
import * as NativeToolRegistry from "@deepseek-ai/dsh-tool-registry-native";
import Prompt from "@deepseek-ai/dsh-system-prompt";
import Commands from "@deepseek-ai/dsh-commands";
import Jobs from "@deepseek-ai/dsh-jobs-local";
import * as Offload from "@deepseek-ai/dsh-compaction-image-offload";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai/models";
import { registerVisualContext } from "../lib/visual-context.js";
import Engine from "../lib/compaction.js";
import { bindPreferences } from "../lib/compaction-preferences.js";
import { isImageBudgetFailure, isInvalidMediaFailure, planImageOffload, planScreenshotRetention, registerImageBudgetRecovery, screenshotLimit, sessionScreenshotLimit, IMAGE_RECOVERY_LIMIT, KEEP_SCREENSHOTS, MAX_EXTRA_SCREENSHOTS } from "../lib/image-budget.js";

const target = { provider: "image-oracle", model: "fixture-vision" };
const model = { ...target, id: target.model, name: target.model, api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 180000, maxTokens: 32768, reasoning: false, input: ["text", "image"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const failure = { code: "INVALID_REQUEST", message: '400: {"code":"media_budget_exceeded","message":"vision raw patches exceed processor budget","type":"invalid_request_error"}' };
const error = () => new LlmError(failure.message, failure.code);
// NInfer's rejection when its format probe cannot decode an attachment (a JPEG taken for MPEG-TS).
const invalidMedia = { code: "INVALID_REQUEST", message: '400: {"code":"invalid_media","message":"media has no decodable video stream","param":"messages","type":"invalid_request_error"}' };
const UNDECODABLE = "BwcHBw=="; // the bytes [7,7,7,7] the fixture serves for screen-777.png
const image = id => ({ type: "image", attachment: { attachmentId: "sha256:" + String(id).padStart(64, "0"), name: `screen-${id}.png`, bytes: 4, mediaType: "image/png", width: 1080, height: 2400 } });
const user = (text, images = []) => createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text }, ...images] });
const ctx = new Context(), fibers = [], handles = [], calls = [], notices = [];
const log = { info(s) { notices.push(s); }, warn(s) { notices.push(s); }, error(s) { notices.push(s); }, debug() {} };
ctx.reflect.provide("logger", Object.assign(() => log, log));
let toolRuns = 0, limit = 12, mode = "normal", smart = { enabled: true, ceilingPercent: 90 };
const provider = createProvider({ id: target.provider, baseUrl: model.baseUrl, models: [model], auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } }, api: {
	stream() { throw Error("Unexpected provider method"); },
	streamSimple(m, context, options) {
		const count = context.messages.reduce((n, message) => n + (Array.isArray(message.content) ? message.content.filter(b => b.type === "image").length : 0), 0);
		calls.push({ count, maxTokens: options.maxTokens, mode });
		return { async *[Symbol.asyncIterator]() {
			if (mode === "other") throw Error('400: {"code":"invalid_parameter","message":"bad temperature"}');
			const images = context.messages.flatMap((m) => Array.isArray(m.content) ? m.content.filter((b) => b.type === "image") : []);
			if ((mode === "badmedia" && images.some((b) => b.data === UNDECODABLE)) || (mode === "allbad" && images.length)) throw Error(invalidMedia.message);
			const last = context.messages.at(-1)?.role === "user" ? JSON.stringify(context.messages.at(-1).content) : "";
			const capture = last.includes("capture") || last.includes("shoot");
			const content = capture ? [{ type: "toolCall", id: "capture-" + calls.length, name: last.includes("read duplicate") ? "read_image" : last.includes("shoot") ? "shot_fixture" : "capture_fixture", arguments: {} }] : [{ type: "text", text: "Used the latest screenshot and continued." }];
			const message = { role: "assistant", api: m.api, provider: m.provider, model: m.id, content, stopReason: capture ? "toolUse" : "stop", timestamp: Date.now(), usage: { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 1100, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			if (mode === "partial") { yield { type: "text_start", contentIndex: 0, partial: message }; yield { type: "text_delta", contentIndex: 0, delta: content[0].text, partial: message }; }
			if (count > limit || mode === "always" || mode === "partial") throw Error(failure.message);
			if (capture) { yield { type: "toolcall_start", contentIndex: 0, partial: message }; yield { type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial: message }; }
			else { yield { type: "text_start", contentIndex: 0, partial: message }; yield { type: "text_delta", contentIndex: 0, delta: content[0].text, partial: message }; yield { type: "text_end", contentIndex: 0, content: content[0].text, partial: message }; }
			yield { type: "done", reason: message.stopReason, message };
		} };
	}
} });
const attachments = {
	async readImageRequest(ref) { return { variantId: ref.attachmentId, attachment: ref, data: ref.name === "screen-777.png" ? Uint8Array.from([7, 7, 7, 7]) : Uint8Array.from([1, 2, 3, 4]), mediaType: ref.mediaType, bytes: 4, width: ref.width, height: ref.height, depth: "uchar", space: "srgb", hasAlpha: false }; },
	imageHostPath(ref) { return "/fixture/" + ref.name; }
};
const adapter = new PiAiAdapter({ profiles: () => new Map([[target.provider, { piProvider: provider, modelErrors: new Map(), configuredMaxTokens: new Map([[target.model, 32768]]), streamIdleTimeoutMs: 10000 }]]), resolveApiKey: async () => "fixture", resolveAttachments: () => attachments, resolveImageAccess: (_store, ref) => ({ path: "/fixture/" + ref.name }) });
const mount = async (plugin, config) => { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); };
const events = session => Array.from({ length: session.seq }, (_, n) => session.eventAt(n));
const offloads = session => events(session).filter(e => e.type === "image/offload");
const retained = session => session.deriveMessages().flatMap(m => m.content).filter(b => b.type === "image" && !b.offloaded);
const create = async id => { const h = await ctx.agents.create({ sessionId: id, agentOptions: { ...target, maxTokens: 32768 } }); handles.push(h); return h.agent; };
const send = async (agent, message) => { agent.followup(message); await agent.whenIdle(); };
const restorePreferences = bindPreferences({ read: () => smart, async write(value) { smart = value; } });
try {
	assert(isImageBudgetFailure(failure));
	// Any server: the structured code with other wording, or a 400 that says the images exceed a budget or limit.
	const say = (body) => ({ code: "INVALID_REQUEST", message: "400: " + JSON.stringify(body) });
	for (const ok of [{ code: "media_budget_exceeded", message: "image budget for this request is used up" },
		{ type: "invalid_request_error", message: "Number of image tokens (40210) exceeds the limit of 32768" },
		{ message: "Too many images in the request" }]) assert(isImageBudgetFailure(say(ok)), ok.message);
	for (const no of [{ message: "This model's maximum context length is 65536 tokens" }, { code: "media_budget_exceeded", message: "one image exceeds the per-item limit" },
		{ message: "invalid image format" }]) assert(!isImageBudgetFailure(say(no)), no.message);
	assert(isInvalidMediaFailure(invalidMedia) && !isInvalidMediaFailure(failure) && !isImageBudgetFailure(invalidMedia));
	assert(!isInvalidMediaFailure({ ...invalidMedia, message: "tool output: " + invalidMedia.message }));
	for (const bad of [undefined, { ...failure, code: "SERVER" }, { code: "INVALID_REQUEST", message: '400: {"code":"media_budget_exceeded","message":"single media item raw patches exceed Vision execution capacity"}' }, { code: "INVALID_REQUEST", message: "400 invalid request" }, { ...failure, message: "tool output: " + failure.message }]) assert(!isImageBudgetFailure(bad));
	for (const plugin of [Sessions, SessionData, Projections, Llm, Meter, Agents, Tools, NativeToolRegistry, Prompt, Commands, Jobs]) await mount(plugin);
	ctx.llm.registerAdapter([target.provider], adapter);
	const status = registerImageBudgetRecovery(ctx);
	assert.equal(status().available, false, "missing native projection must fail closed");
	const unsupported = await createSession(ctx, "no-native-projection");
	const unsupportedImage = unsupported.append("user/message", user("image", [image(9000)]), { surfaceOp: "append" });
	assert.equal(await ctx.waterfall("compaction/summary-error", { session: unsupported, sourceEventSeqs: [unsupportedImage.seq], error: error() }, () => false), false);
	assert.equal(offloads(unsupported).length, 0);
	await mount(Offload); assert.equal(status().available, true, "native support may load later without duplicate projection ownership");
	await mount(Engine, { thresholdRatio: .9, headroomTokens: 4096, maxTokens: 16384 }); await mount(Loop);
	ctx.tools.register(defineTool({ name: "capture_fixture", description: "In-memory screenshot fixture", parameters: {}, output: { schema: { type: "number" }, render: (_args, id) => [{ type: "text", text: "Observed screen " + id }, image(id)] }, async execute() { return ++toolRuns; } }));
	registerVisualContext(ctx);
	ctx.tools.register(defineTool({ name: "read_image", description: "fixture", parameters: {},
		output: { schema: { type: "number" }, render: () => [{ type: "text", text: "File opened" }, image(610)] },
		async execute() { return 1; } }));
	const reader = await create("duplicate-reads");
	await send(reader, user("capture read duplicate"));
	await send(reader, user("capture read duplicate"));
	assert.equal(retained(reader.session).length, 1);
	assert.equal(calls.at(-1).count, 1);
	assert.ok(reader.session.deriveMessages().some(m => m.content.some(b => b.type === "text" && b.text.includes("Exact match for visible"))));
	const firstRead = events(reader.session).find(e => e.type === "tool/result");
	reader.session.append("image/offload", { targets: [{ seq: firstRead.seq, imageIndexes: [0] }] });
	await send(reader, user("capture read duplicate"));
	assert.equal(retained(reader.session).length, 1, "offloaded prior read must be sent again");
	console.log("PASS repeated native read sends one image, then resends after offload");
	let shots = 0;
	ctx.tools.register(defineTool({ name: "shot_fixture", description: "In-memory DSH Browser screenshot fixture", parameters: {}, output: { schema: { type: "number" }, render: (_args, n) => [{ type: "text", text: "Screenshot " + n }, { type: "image", attachment: { attachmentId: "sha256:" + String(90000 + n).padStart(64, "0"), name: `shot_${String(n).padStart(12, "0")}.jpg`, bytes: 4, mediaType: "image/jpeg", width: 1280, height: 943 } }] }, async execute() { return ++shots; } }));
	const browsing = await create("browser-screenshots");
	await send(browsing, user("an upload to keep", [image(555)]));
	const shoot = async (n) => { for (let i = 0; i < n; i++) { await send(browsing, user("shoot")); await new Promise((r) => setTimeout(r, 0)); } };
	const shotNames = () => retained(browsing.session).map((b) => b.attachment.name);
	const pad = (n) => `shot_${String(n).padStart(12, "0")}.jpg`;
	// The fixture route: 180,000-token window, 32,768 output reserve -> limit 2 + floor(0.04 * 147,232 / 1,500) = 5.
	assert.equal(screenshotLimit(model.contextWindow, 32768), 5);
	await shoot(5);
	assert.deepEqual(shotNames(), ["screen-555.png", pad(1), pad(2), pad(3), pad(4), pad(5)], "screenshots accumulate up to the route's limit");
	assert.equal(offloads(browsing.session).length, 0, "no offload decision (no prompt re-read) below the limit");
	assert.equal(browsing.session.requestContext().contextWindow, model.contextWindow, "the plugin sees the window configured for the model");
	assert.equal(browsing.session.requestHeader().config.maxTokens, 32768, "and the output cap configured for it");
	assert.equal(sessionScreenshotLimit(browsing.session), 5, "the limit comes from the session's logged route context and output cap");
	await shoot(1);
	assert.deepEqual(shotNames(), ["screen-555.png", pad(5), pad(6)], "past the limit, one decision keeps only the newest " + KEEP_SCREENSHOTS + "; other images are untouched");
	assert.equal(offloads(browsing.session).length, 1);
	assert.deepEqual({ retired: status().retiredScreenshots, decisions: status().screenshotRetirements, limit: status().screenshotLimit }, { retired: 4, decisions: 1, limit: 5 });
	await shoot(3);
	assert.equal(offloads(browsing.session).length, 1, "the next three screenshots fit again");
	await shoot(1);
	assert.deepEqual(shotNames(), ["screen-555.png", pad(9), pad(10)]);
	assert.equal(offloads(browsing.session).length, 2, "ten screenshots cost two offload decisions instead of eight");
	const shotEvents = events(browsing.session).filter((e) => e.type === "tool/result").flatMap((e) => e.data.message.content).filter((b) => b.type === "image");
	assert.equal(shotEvents.length, 10); assert(shotEvents.every((b) => !b.offloaded), "the original screenshots are unchanged");
	assert.equal(status().retiredScreenshots, 8);
	console.log("PASS browser screenshots: accumulate to the context-scaled limit, then one decision keeps the newest two; uploads and originals are untouched");

	// Limits per route budget; unknown metadata keeps the previous two-screenshot rule.
	assert.deepEqual([[524288, 130000], [655360, 130000], [327680, 90000], [245760, 70000], [215000, 80000], [143360, 40000], [32768, 16384]].map(([w, t]) => screenshotLimit(w, t)), [12, 14, 8, 6, 5, 4, 2]);
	for (const [w, t] of [[undefined, 100], [0, 0], [-5, 0], [1000, 2000], [1.5, 0], ["524288", 0]]) assert.equal(screenshotLimit(w, t), KEEP_SCREENSHOTS);
	assert.equal(screenshotLimit(10_000_000, 0), KEEP_SCREENSHOTS + MAX_EXTRA_SCREENSHOTS, "the extra allowance is capped");
	assert.equal(screenshotLimit(524288, undefined), 2 + Math.min(12, Math.floor(524288 * 0.04 / 1500)), "a missing output cap uses the whole window");
	const routed = (context, config) => ({ requestContext: () => context, requestHeader: () => config && { config } });
	assert.equal(sessionScreenshotLimit(routed({ provider: "p", model: "m", contextWindow: 245760 }, { provider: "p", model: "m", maxTokens: 70000 })), 6);
	assert.equal(sessionScreenshotLimit(routed({ provider: "p", model: "m", contextWindow: 245760 }, { provider: "p", model: "other", maxTokens: 70000 })), KEEP_SCREENSHOTS, "a stale route pair uses the default");
	assert.equal(sessionScreenshotLimit(routed(undefined, undefined)), KEEP_SCREENSHOTS);
	assert.equal(sessionScreenshotLimit({ requestContext() { throw new Error("broken"); } }), KEEP_SCREENSHOTS);
	console.log("PASS screenshot limits scale with each route's message budget and fail safe");

	// The screens of one multi-screen capture (shot_<id>_<n>.jpg) count as one screenshot.
	const results = [["shot_aa.jpg"], ["shot_bb_1.jpg", "shot_bb_2.jpg", "shot_bb_3.jpg"], ["upload.png", "shot_cc.jpg"]];
	const fake = { surface: { nodes: [0, 1, 2] }, eventAt: (seq) => ({ type: "tool/result", seq }), deriveEventMessage: (e) => ({ content: results[e.seq].map((name) => ({ type: "image", attachment: { name } })) }) };
	assert.deepEqual(planScreenshotRetention(fake), { removed: 1, targets: [{ seq: 0, imageIndexes: [0] }] }, "a capture's screens stay together");
	assert.deepEqual(planScreenshotRetention(fake, 1), { removed: 4, targets: [{ seq: 0, imageIndexes: [0] }, { seq: 1, imageIndexes: [0, 1, 2] }] }, "and leave together");
	assert.equal(planScreenshotRetention(fake, 2, 5), null, "five screenshot images fit a limit of five");
	assert.deepEqual(planScreenshotRetention(fake, 2, 4), { removed: 1, targets: [{ seq: 0, imageIndexes: [0] }] }, "past the limit only captures older than the newest two leave");
	const twoBig = { surface: { nodes: [0, 1] }, eventAt: (seq) => ({ type: "tool/result", seq }), deriveEventMessage: (e) => ({ content: [["shot_dd_1.jpg", "shot_dd_2.jpg", "shot_dd_3.jpg"], ["shot_ee_1.jpg", "shot_ee_2.jpg", "shot_ee_3.jpg"]][e.seq].map((name) => ({ type: "image", attachment: { name } })) }) };
	assert.equal(planScreenshotRetention(twoBig, 2, 4), null, "the newest two captures always stay, even past the limit (no decision that removes nothing)");
	console.log("PASS multi-screen captures are kept or left out as one screenshot");
	const agent = await create("thirteen-screenshots");
	for (let i = 0; i < 13; i++) await send(agent, user("capture"));
	assert.equal(toolRuns, 13); assert.equal(offloads(agent.session).length, 1); assert.equal(retained(agent.session).length, 12);
	assert.equal(events(agent.session).at(-1).data.reason.kind, "completed");
	const rawImages = events(agent.session).filter(e => e.type === "tool/result").flatMap(e => e.data.message.content).filter(b => b.type === "image");
	assert.equal(rawImages.length, 13); assert(rawImages.every(b => !b.offloaded)); assert.equal(retained(agent.session).at(-1).attachment.name, "screen-13.png"); assert(calls.every(c => c.maxTokens === 32768));
	console.log("PASS real pi-ai 400 classification and native loop retry recover 13 -> 12 images; original attachments/history and latest image survive; completed tools run only once and output caps stay unchanged");
	const replay = await createSession(ctx, "image-replay", { seed: events(agent.session) }); assert.equal(retained(replay).length, 12);
	const current = offloads(agent.session)[0]; assert.equal(current.data.targets[0].imageIndexes[0], 0);
	console.log("PASS native image/offload decisions survive durable session replay without editing original image messages");
	smart = { ...smart, enabled: false }; await send(agent, user("capture")); assert.equal(offloads(agent.session).length, 2); assert.equal(toolRuns, 14);
	console.log("PASS image recovery remains active when Smart compaction is off");
	const newestBatch = await create("protected-batch"); const before = calls.length; await send(newestBatch, user("inspect batch", Array.from({ length: 13 }, (_, n) => image(100 + n))));
	assert.equal(offloads(newestBatch.session).length, 0); assert.equal(calls.length - before, 1); assert.equal(events(newestBatch.session).at(-1).data.reason.error.code, "IMAGE_BUDGET_UNRECOVERABLE");
	console.log("PASS an oversized newest multi-image submission is preserved and stops with resize guidance instead of silently dropping its inputs");
	const bounded = await create("bounded-recovery"); limit = 1000; await send(bounded, user("old batch", Array.from({ length: 40 }, (_, n) => image(200 + n)))); mode = "always";
	const baseline = calls.length; await send(bounded, user("new screenshot", [image(999)])); assert.equal(offloads(bounded.session).length, IMAGE_RECOVERY_LIMIT); assert.equal(calls.length - baseline, IMAGE_RECOVERY_LIMIT + 1); assert.equal(retained(bounded.session).at(-1).attachment.name, "screen-999.png");
	assert.equal(events(bounded.session).at(-1).data.reason.error.code, "IMAGE_BUDGET_UNRECOVERABLE");
	console.log("PASS persistent rejection stops after four recovery retries and never removes the latest image batch");
	mode = "normal"; await send(bounded, user("a later task works")); mode = "other"; const countBefore = offloads(bounded.session).length; await send(bounded, user("unrelated error")); assert.equal(offloads(bounded.session).length, countBefore); mode = "partial"; await send(bounded, user("partial error")); assert.equal(offloads(bounded.session).length, countBefore); mode = "normal";
	console.log("PASS unrelated provider errors and partially delivered attempts do not offload images or automatically retry");
	const compact = await create("real-summary-recovery");
	for (let i = 0; i < 6; i++) await send(compact, user("Written observations: " + "x".repeat(2000), [image(4000 + 2 * i), image(4001 + 2 * i)]));
	await send(compact, user("Latest screenshot", [image(4999)]));
	const summaryCalls = calls.length; limit = 12;
	await ctx.compaction.compactNow(compact, new AbortController().signal);
	assert.equal(offloads(compact.session).length, 1);
	assert.deepEqual(calls.slice(summaryCalls).map(c => c.count), [13, 12]);
	assert.equal(events(compact.session).filter(e => e.type === "compaction/summary").length, 1);
	assert.equal(events(compact.session).at(-1).type, "job/settled");
	assert.equal(events(compact.session).at(-1).data.status, "completed");
	console.log("PASS a real manual summary transaction recovers 13 -> 12, rebuilds model input and commits a completed checkpoint");
	limit = 1000;
	const rejectedSummary = await create("real-summary-bound");
	await send(rejectedSummary, user("Written observations: " + "x".repeat(2000), Array.from({ length: 40 }, (_, n) => image(5000 + n))));
	await send(rejectedSummary, user("Latest screenshot", [image(5999)])); mode = "always";
	const rejectedSummaryCalls = calls.length;
	await assert.rejects(() => ctx.compaction.compactNow(rejectedSummary, new AbortController().signal), e => e.cause?.failure?.code === "IMAGE_BUDGET_UNRECOVERABLE");
	assert.equal(offloads(rejectedSummary.session).length, IMAGE_RECOVERY_LIMIT);
	assert.equal(calls.length - rejectedSummaryCalls, IMAGE_RECOVERY_LIMIT + 1);
	assert.equal(events(rejectedSummary.session).filter(e => e.type === "compaction/start").length, events(rejectedSummary.session).filter(e => e.type === "compaction/end").length);
	assert.equal(events(rejectedSummary.session).at(-1).data.status, "failed"); mode = "normal";
	console.log("PASS a real persistent summary rejection stops at four retries, closes its transaction and settles the job without hanging");
	// An attachment the model server cannot decode stays in the history, so every later request would fail.
	const stuck = await create("undecodable-screenshot"); limit = 1000;
	await send(stuck, user("earlier screenshots", [image(701), image(702), image(703)]));
	mode = "badmedia";
	const offloadsBefore = offloads(stuck.session).length;
	await send(stuck, user("this one cannot be decoded", [image(777)]));
	assert.equal(events(stuck.session).at(-1).data.reason.kind, "completed", "the turn recovers instead of failing");
	assert.equal(offloads(stuck.session).length - offloadsBefore, 1, "one retry was enough");
	assert.deepEqual(retained(stuck.session).map((b) => b.attachment.name), ["screen-701.png", "screen-702.png", "screen-703.png"], "only the undecodable newest image left model input");
	const raw = events(stuck.session).filter((e) => e.type === "user/message").flatMap((e) => e.data.content ?? e.data.message?.content ?? []).filter((b) => b.type === "image");
	assert(raw.some((b) => b.attachment?.name === "screen-777.png" && !b.offloaded), "the original attachment is unchanged");
	await send(stuck, user("a later message works too"));
	assert.equal(events(stuck.session).at(-1).data.reason.kind, "completed", "later turns are not stuck");
	console.log("PASS invalid media: the newest (undecodable) image is left out, the turn completes, older images and the original attachment stay, later turns work");
	const hopeless = await create("all-undecodable"); mode = "normal";
	await send(hopeless, user("images", Array.from({ length: 20 }, (_, n) => image(800 + n)))); mode = "allbad";
	const hopelessCalls = calls.length;
	await send(hopeless, user("more", [image(899)]));
	assert.equal(events(hopeless.session).at(-1).data.reason.error.code, "INVALID_MEDIA_UNRECOVERABLE");
	assert.equal(calls.length - hopelessCalls, IMAGE_RECOVERY_LIMIT + 1, "bounded: four retries");
	mode = "normal";
	console.log("PASS invalid media that no offload fixes stops after four retries with a clear error");
	const summary = await createSession(ctx, "summary-selection"), prefix = [];
	for (let i = 0; i < 6; i++) { const e = summary.append("user/message", user("written observation " + i, [image(2000 + i)]), { surfaceOp: "append" }); prefix.push(e.seq); }
	const outside = summary.append("user/message", user("outside selected summary", [image(3000)]), { surfaceOp: "append" });
	const signal = new AbortController().signal;
	assert.equal(await ctx.waterfall("compaction/summary-error", { session: summary, sourceEventSeqs: prefix, error: error(), signal }, () => false), true);
	assert.equal(offloads(summary).length, 1); assert.equal(offloads(summary)[0].data.targets[0].seq, prefix[0]); assert(!summary.deriveEventMessage(summary.eventAt(outside.seq)).content.at(-1).offloaded);
	const aborted = new AbortController(); aborted.abort(); const savedSeq = summary.seq;
	assert.equal(await ctx.waterfall("compaction/summary-error", { session: summary, sourceEventSeqs: prefix, error: error(), signal: aborted.signal }, () => false), false); assert.equal(summary.seq, savedSeq);
	assert.equal(planImageOffload(summary, [999999], 0), null);
	console.log("PASS native summary-error recovery is confined to the selected prefix, preserves its newest image and outside tail, and cancellation/invalid ranges make no changes");
	for (let i = 1; i < IMAGE_RECOVERY_LIMIT; i++) assert.equal(await ctx.waterfall("compaction/summary-error", { session: summary, sourceEventSeqs: prefix, error: error(), signal }, () => false), true);
	await assert.rejects(async () => ctx.waterfall("compaction/summary-error", { session: summary, sourceEventSeqs: prefix, error: error(), signal }, () => false), e => e.failure.code === "IMAGE_BUDGET_UNRECOVERABLE");
	assert.equal(offloads(summary).length, IMAGE_RECOVERY_LIMIT);
	assert(!summary.deriveEventMessage(summary.eventAt(prefix.at(-1))).content.at(-1).offloaded);
	assert(!summary.deriveEventMessage(summary.eventAt(outside.seq)).content.at(-1).offloaded);
	assert(status().recoveries >= 1); assert(status().stopped >= 2);
	console.log("PASS summaries also stop at the recovery bound; missing projection support fails closed without writing offload events");
} finally {
	restorePreferences(); for (const h of handles.reverse()) await h.dispose(); for (const fiber of fibers.reverse()) await fiber.dispose();
}
