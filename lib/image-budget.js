// Recover a narrowly identified provider media rejection through DSH's native
// image/offload projection. No attachment files, messages or request controls
// are rewritten. Each retry is owned by the native loop/summary transaction.
import { visibleTools } from "./visual-context.js";
import { imagePreferences, featureEnabled } from "./ui-preferences.js";
import { LlmError } from "@deepseek-ai/dsh-llm";

// Recoverable: the request's images together exceed the provider's image budget. Known by the structured code
// media_budget_exceeded, or by a 400 whose message says image/vision tokens or patches exceed a budget or limit, or
// that there are too many images; the wording varies by server. Not recoverable: one image too large on its own
// (leaving older images out would not help).
const SINGLE_ITEM = /\b(single|one|each|per)\b[^.]{0,40}\b(item|image|media)\b|\bmedia item\b/i;
const OVER_BUDGET = /\b(images?|vision|media|patch(es)?)\b[^.]{0,60}\b(budget|limit|exceeds?|maximum)\b|\btoo many images?\b/i;
export const IMAGE_RECOVERY_LIMIT = 4;

/** The provider's error object of a 400 request rejection, or null. */
function rejection(failure) {
	if (failure?.code !== "INVALID_REQUEST" || typeof failure.message !== "string" || failure.message.length > 16384) return null;
	let body = failure.message;
	if (/^400:\s*/.test(body)) body = body.replace(/^400:\s*/, "");
	else if (failure.status !== 400) return null;
	try {
		const parsed = JSON.parse(body), error = parsed.error ?? parsed;
		if ((error.param !== undefined && error.param !== "messages") || (error.type !== undefined && error.type !== "invalid_request_error")) return null;
		return error;
	} catch { return null; }
}

export function isImageBudgetFailure(failure) {
	const error = rejection(failure);
	if (typeof error?.message !== "string" || SINGLE_ITEM.test(error.message)) return false;
	return error.code === "media_budget_exceeded" || OVER_BUDGET.test(error.message);
}

/**
 * The provider could not decode an attachment ("invalid_media", e.g. a JPEG its
 * format probe took for an MPEG-TS video: "media has no decodable video
 * stream"). The attachment stays in the history, so without recovery every later
 * request of the session fails the same way.
 */
export function isInvalidMediaFailure(failure) {
	return rejection(failure)?.code === "invalid_media";
}

/**
 * Invalid media: the newest image is the likely culprit (earlier requests with the
 * older ones were accepted), so leave images out newest first: 1, then 2, 4, 8.
 * The newest batch is not protected here; the original attachments remain.
 */
export function planInvalidMediaOffload(session, sourceSeqs, attempt) {
	const nodes = new Set(session.surface.nodes), images = [], seen = new Set();
	for (const seq of sourceSeqs) {
		if (!nodes.has(seq) || seen.has(seq)) return null;
		seen.add(seq);
		const event = session.eventAt(seq);
		if (!["user/message", "tool/result"].includes(event.type)) continue;
		const message = session.deriveEventMessage(event);
		let index = 0;
		for (const block of message.content) if (block.type === "image") {
			if (block.offloaded !== true) images.push({ seq, index });
			index++;
		}
	}
	const total = images.length;
	const removed = Math.min(total, 2 ** attempt);
	const byMessage = new Map();
	for (const { seq, index } of images.slice(total - removed)) byMessage.set(seq, [...(byMessage.get(seq) ?? []), index]);
	return { total, protectedImages: 0, removed, targets: [...byMessage].map(([seq, imageIndexes]) => ({ seq, imageIndexes })) };
}

export function planImageOffload(session, sourceSeqs, attempt) {
	const nodes = new Set(session.surface.nodes), groups = [], seen = new Set();
	for (const seq of sourceSeqs) {
		if (!nodes.has(seq) || seen.has(seq)) return null;
		seen.add(seq);
		const event = session.eventAt(seq);
		if (!["user/message", "tool/result"].includes(event.type)) continue;
		const message = session.deriveEventMessage(event), indexes = [];
		let index = 0;
		for (const block of message.content) if (block.type === "image") {
			if (block.offloaded !== true) indexes.push(index);
			index++;
		}
		if (indexes.length) groups.push({ seq, indexes });
	}
	const total = groups.reduce((sum, group) => sum + group.indexes.length, 0);
	const protectedImages = groups.at(-1)?.indexes.length ?? 0;
	const removable = total - protectedImages;
	if (!removable) return { total, protectedImages, targets: [], removed: 0 };
	// First try the minimum reduction.
	// Further failures make larger, bounded reductions without dropping the
	// newest image-bearing message, including a multi-image user submission.
	let count = Math.min(removable, attempt === 0 ? 1 : Math.ceil(total / 4));
	const removed = count, targets = [];
	for (const group of groups.slice(0, -1)) {
		if (!count) break;
		const imageIndexes = group.indexes.slice(0, count);
		targets.push({ seq: group.seq, imageIndexes }); count -= imageIndexes.length;
	}
	return { total, protectedImages, removed, targets };
}

/**
 * Browser screenshots (DSH Browser attaches them as shot_<id>.jpg, and the screens of
 * one multi-screen capture as shot_<id>_<n>.jpg) are only useful while fresh, yet each
 * one stays in model input, costing about 1,500 tokens on every later request. Older
 * ones are left out through the same native offload (files and history stay, the agent
 * can take a new screenshot). Other images (uploads, PDF pages, show_image) are never
 * touched.
 *
 * Leaving an image out changes the conversation prefix, so the model server re-reads
 * the prompt from that point. Retiring one
 * screenshot per new capture paid that cost on every screenshot. Instead, screenshots
 * accumulate up to a limit that scales with the route's message budget (context window
 * minus the output reserve) and are then retired in one decision, down to the newest
 * KEEP_SCREENSHOTS captures: one re-read per (limit - KEEP_SCREENSHOTS) screenshots.
 */
export const KEEP_SCREENSHOTS = 2;
export const SCREENSHOT_TOKENS = 1500; // estimate for one capture when provider measurements are unavailable
export const SCREENSHOT_BUDGET_SHARE = 0.04; // of the message budget, for screenshots beyond the kept two
export const MAX_EXTRA_SCREENSHOTS = 12; // ceiling for very large windows: stay well under DSH's per-request image cap
const SCREENSHOT = /^shot_([0-9a-f]+)(?:_\d+)?\.jpg$/;

/**
 * How many screenshot images may stay in model input before older captures leave.
 * Unknown or invalid metadata falls back to KEEP_SCREENSHOTS (the previous rule).
 */
export function screenshotLimit(contextWindow, maxTokens) {
	if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0) return KEEP_SCREENSHOTS;
	const reserve = Number.isSafeInteger(maxTokens) && maxTokens > 0 ? maxTokens : 0;
	const budget = contextWindow - reserve;
	if (budget <= 0) return KEEP_SCREENSHOTS;
	const extra = Math.floor(budget * SCREENSHOT_BUDGET_SHARE / SCREENSHOT_TOKENS);
	return KEEP_SCREENSHOTS + Math.max(0, Math.min(MAX_EXTRA_SCREENSHOTS, extra));
}

/** The limit for the route the session last sent a request to. */
export function sessionScreenshotLimit(session) {
	try {
		const context = session.requestContext?.();
		const config = session.requestHeader?.()?.config;
		// A stale pair (route changed, context not logged yet) uses the safe default.
		if (!context || (config && (config.provider !== context.provider || config.model !== context.model))) return KEEP_SCREENSHOTS;
		return screenshotLimit(context.contextWindow, config?.maxTokens);
	} catch { return KEEP_SCREENSHOTS; }
}

/**
 * Plan one retirement: null while at most `limit` screenshot images are in model input
 * (or nothing is older than the newest `keep` captures); otherwise every capture except
 * the newest `keep` leaves, all screens of a capture together.
 */
export function planScreenshotRetention(session, keep = KEEP_SCREENSHOTS, limit = keep) {
	const shots = [];
	for (const seq of session.surface.nodes) {
		const event = session.eventAt(seq);
		if (event.type !== "tool/result") continue;
		const message = session.deriveEventMessage(event);
		let index = 0;
		for (const block of message.content) if (block.type === "image") {
			const capture = block.offloaded !== true && SCREENSHOT.exec(block.attachment?.name ?? "")?.[1];
			if (capture) shots.push({ seq, index, capture });
			index++;
		}
	}
	const captures = [...new Set(shots.map((s) => s.capture))];
	if (shots.length <= Math.max(keep, limit) || captures.length <= keep) return null;
	const old = new Set(captures.slice(0, captures.length - keep));
	const byMessage = new Map();
	const removed = shots.filter((s) => old.has(s.capture));
	for (const { seq, index } of removed) byMessage.set(seq, [...(byMessage.get(seq) ?? []), index]);
	return { removed: removed.length, targets: [...byMessage].map(([seq, imageIndexes]) => ({ seq, imageIndexes })) };
}

// Compare the actual costs of older captures with a stable high-water mark.
// The most recent captures, all uploads and explicit comparison sheets are protected.
export function visualPlan(session, llm, prefs, incoming) {
	const items = visibleTools(session);
	const config = session.requestHeader?.()?.config;
	const context = session.requestContext?.();
	const valid = context && (!config || context.provider === config.provider && context.model === config.model);
	const remaining = valid ? context.contextWindow - (config?.maxTokens || 0) : 0;
	const budget = Math.max(0, remaining || 0) * prefs.share / 100;
	const captures = new Set(), shots = [], duplicates = [], batch = new Map();
	for (const item of items) {
		const { attachment } = item.block;
		const read = item.name === "read_image";
		const shot = SCREENSHOT.exec(attachment.name ?? "")?.[1];
		// Never merge across tools, actions in different steps, or frames of a sequence.
		// The native projection leaves the event, attachment and surrounding text intact.
		const extra = prefs.batchReuse && (!incoming || (item.turn === incoming.turn && item.step === incoming.step)) &&
			!read && item.single && item.name && item.name !== "inspect_images" &&
			attachment.mediaType?.startsWith("image/") && [attachment.width, attachment.height, attachment.bytes].every(n => Number.isSafeInteger(n) && n > 0);
		if ((read && prefs.deduplicate || extra) && item.step != null && item.turn != null && /^sha256:[a-f0-9]{64}$/.test(attachment.attachmentId)) {
			const key = JSON.stringify([item.name, item.turn, item.step, attachment.attachmentId, attachment.mediaType, attachment.bytes, attachment.width, attachment.height]);
			if (batch.has(key)) { duplicates.push(item); continue; }
			batch.set(key, item);
		}
		if (!prefs.adaptive || (!read && !shot) || item.name === "inspect_images") continue;
		// Keep parallel reads for a comparison together. An unknown window never retires file reads.
		if (read && !budget) continue;
		const capture = read ? "read/" + (item.step == null ? item.seq : item.turn + "/" + item.step) : "shot/" + shot;
		captures.add(capture);
		shots.push({ ...item, capture });
	}
	let prices;
	try {
		prices = valid && llm?.imageRequestPricing?.(context.provider, context.model)?.priceImages(shots.map(s => s.block));
	} catch { /* dimensions are enough to budget an unknown adapter */ }
	const cost = shots.map(({ block }, i) => {
		const v = prices?.[i]?.visualTokens;
		if (Number.isFinite(v) && v >= 0) return v + Math.ceil(Buffer.byteLength(prices[i].text ?? "") / 3);
		const { width, height } = block.attachment;
		return width && height ? Math.ceil(width * height / 805) : SCREENSHOT_TOKENS;
	});
	const keep = new Set([...captures].slice(-prefs.keep));
	const older = shots.filter(x => !keep.has(x.capture));
	const expense = cost.reduce((n, c, i) => n + (keep.has(shots[i].capture) ? 0 : c), 0);
	const mean = cost.length ? cost.reduce((n, c) => n+c, 0)/cost.length : SCREENSHOT_TOKENS;
	const limit = prefs.keep + Math.min(MAX_EXTRA_SCREENSHOTS, Math.floor(budget / Math.max(1, mean)));
	const drop = expense > budget || older.length > MAX_EXTRA_SCREENSHOTS ? older.concat(duplicates) : duplicates;
	const groups = new Map();
	for (const { seq, index } of drop) groups.set(seq, [...(groups.get(seq) ?? []), index]);
	return { limit, removed: drop.length, targets: [...groups].map(([seq, imageIndexes]) => ({ seq, imageIndexes })) };
}

function emptyAttempt(session, turn, step) {
	const event = session.eventAt(session.seq - 1);
	if (event.type !== "assistant/attempt" || event.data.turn !== turn || event.data.step !== step) return false;
	// Native attempts pack deltas into text/reasoning/tool-call runs. Fail
	// closed for those, complete blocks and unfamiliar records as well: retry
	// only a pre-output rejection, never a partially delivered generation.
	return Array.isArray(event.data.stream) && event.data.stream.every(record =>
		record.type === "chunk" && ["usage", "finish"].includes(record.chunk?.type));
}

export function registerImageBudgetRecovery(ctx) {
	let owner;
	ctx.inject?.(["sessions"], scope => {
		const states = new WeakMap(), metrics = { recoveries: 0, offloadedImages: 0, stopped: 0, invalidMedia: 0, retiredScreenshots: 0, screenshotRetirements: 0, screenshotLimit: null };
		let active = true;
		const available = () => active && scope.sessions.messageProjections.some(p => p.type === "image/offload");
		owner = () => ({ available: available(), ...metrics });
		const stop = () => {
			metrics.stopped++;
			throw new LlmError("Vision input still exceeds its image-processing budget. Automatic image recovery stopped; the newest image batch was kept. Crop or resize the screenshots, or provide a smaller image batch.", "IMAGE_BUDGET_UNRECOVERABLE");
		};
		const stopInvalid = () => {
			metrics.stopped++;
			throw new LlmError("The model server could not read an image in this conversation, even after leaving out the newest images. Automatic recovery stopped. Remove or replace the image (the original attachments are unchanged), or continue without images.", "INVALID_MEDIA_UNRECOVERABLE");
		};
		const recover = (session, sourceSeqs, channel, key, signal, invalid = false) => {
			if (!featureEnabled("imageRecovery") || !available() || signal?.aborted) return false;
			const state = states.get(session) ?? {};
			let run = state[channel];
			if (!run || run.key !== key) state[channel] = run = { key, attempts: 0, previousTotal: Infinity };
			states.set(session, state);
			const plan = invalid ? planInvalidMediaOffload(session, sourceSeqs, run.attempts) : planImageOffload(session, sourceSeqs, run.attempts);
			if (!plan || !plan.total) return false;
			if (run.attempts >= IMAGE_RECOVERY_LIMIT || !plan.removed || plan.total >= run.previousTotal) return invalid ? stopInvalid() : stop();
			signal?.throwIfAborted();
			session.append("image/offload", { targets: plan.targets });
			run.attempts++; run.previousTotal = plan.total;
			metrics.recoveries++; metrics.offloadedImages += plan.removed;
			if (invalid) {
				metrics.invalidMedia++;
				scope.logger.info(`Invalid-media recovery: the model server could not decode an attachment; left the newest ${plan.removed} image(s) out of model input and retrying. Original attachments remain available.`);
			} else scope.logger.info(`Image-budget recovery: offloaded ${plan.removed} older image(s) from model input; kept ${plan.total - plan.removed}, including the newest batch. Original attachments remain available.`);
			return true;
		};
		scope.on("agent/request-error", (event, next) => {
			const { agent, failure, signal, turn, step } = event;
			const invalid = isInvalidMediaFailure(failure);
			if ((!invalid && !isImageBudgetFailure(failure)) || !available() || signal.aborted || !emptyAttempt(agent.session, turn, step)) return next();
			return recover(agent.session, agent.session.surface.nodes, invalid ? "media" : "main", `${turn}:${step}`, signal, invalid)
				? Promise.resolve({ kind: "retry" }) : next();
		}, true);
		scope.on("compaction/summary-error", (event, next) => {
			const { session, sourceEventSeqs, error, signal } = event;
			const invalid = error instanceof LlmError && isInvalidMediaFailure(error.failure);
			if (!(error instanceof LlmError) || (!invalid && !isImageBudgetFailure(error.failure))) return next();
			const key = signal ?? sourceEventSeqs.join(",");
			// This native waterfall is synchronous: the transaction rebuilds its
			// summary input only when the handler returns the boolean true.
			return recover(session, sourceEventSeqs, invalid ? "summary-media" : "summary", key, signal, invalid) ? true : next();
		}, true);
		const retire = (session, incoming) => {
			if (!available()) return;
			let plan;
			try {
				plan = visualPlan(session, scope.get?.("llm"), imagePreferences(), incoming);
				metrics.screenshotLimit = plan.limit;
			} catch { return; }
			if (!plan?.removed) return;
			session.append("image/offload", { targets: plan.targets });
			metrics.retiredScreenshots += plan.removed;
			metrics.screenshotRetirements++;
		};
		scope.on("session/event", (session, event) => {
			if (event.type === "compaction/start" && states.has(session)) { states.get(session).summary = undefined; states.get(session)["summary-media"] = undefined; }
			// After a new browser screenshot is recorded (not from inside the event: that would re-enter the log).
			if (event.type === "tool/result" && Array.isArray(event.data?.message?.content) && event.data.message.content.some((b) => b?.type === "image")) queueMicrotask(() => retire(session, event.data));
		});
		scope.effect(() => () => { active = false; owner = undefined; }, "image-budget recovery lifecycle");
	});
	return () => owner?.() ?? { available: false, recoveries: 0, offloadedImages: 0, stopped: 0, invalidMedia: 0, retiredScreenshots: 0, screenshotRetirements: 0, screenshotLimit: null };
}
