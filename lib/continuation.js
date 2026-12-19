// Follow-ups use the native loop and its permission checks. Later requests see a
// shortened continuation notice while the durable log retains the original.
import { createHash } from "node:crypto";
import { createUserMessage, isAgentLoopRequest, lastAssistantStreamChunk } from "@deepseek-ai/dsh-llm";
import { defineDomain } from "@deepseek-ai/dsh-storage-domain";
import { z } from "zod";
import { authorizeControl } from "./process-controls.js";

export const CONTINUATION_SOURCE = "dsh-enhanced-continuation";
const defaults = Object.freeze({ autoContinue: false, maxContinuations: 2, showNotices: false });
// showNotices: whether Continue notices stay visible in the conversation (optional: older saved settings lack it).
const settingsSchema = z.object({ autoContinue: z.boolean(), maxContinuations: z.number().int().min(1).max(5), showNotices: z.boolean().optional() }).strict();
const requestSchema = z.discriminatedUnion("action", [
	z.object({ action: z.literal("settings"), settings: settingsSchema }).strict(),
	z.object({ action: z.literal("continue"), sessionId: z.string().min(1).max(512), messageId: z.string().min(1).max(512) }).strict()
]);
export const continuationDomain = defineDomain({ name: "dsh_enhanced_continuation", version: 1, global: { schema: settingsSchema, initial: defaults }, tables: {} });
let binding;
export function bindContinuationPreferences(handle) {
	if (binding) throw Error("Continuation preferences already have an owner");
	binding = handle; handle.chain = Promise.resolve();
	return () => { if (binding === handle) binding = undefined; };
}
export const continuationSettings = () => ({ available: !!binding, ...defaults, ...(binding?.read() ?? {}) });
export async function saveContinuationPreferences(value) {
	const parsed = settingsSchema.safeParse(value);
	if (!parsed.success) throw Object.assign(Error("Choose a continuation limit from 1 to 5."), { status: 400 });
	const owner = binding;
	if (!owner) throw Object.assign(Error("Continuation settings are still loading. Try again."), { status: 503 });
	const task = owner.chain.then(async () => {
		if (binding !== owner) throw Object.assign(Error("Continuation settings are restarting. Try again."), { status: 503 });
		await owner.write(Object.freeze(parsed.data));
	});
	owner.chain = task.catch(() => {}); await task;
	return continuationSettings();
}
export const continuationPreferencesPlugin = {
	name: "dsh-enhanced-continuation-preferences", inject: ["storageDomain"],
	async apply(ctx) {
		const domain = await ctx.storageDomain.open(continuationDomain);
		ctx.effect(() => () => domain.close(), "continuation preference storage");
		ctx.effect(() => bindContinuationPreferences({ read: () => domain.global.get(), write: value => domain.global.set(value) }), "continuation preference binding");
	}
};

// The interrupted reply's reasoning never reaches the next request: a stopped
// stream has no replay state, so the adapter replays it as foreign history and
// drops its thinking, and chat templates drop reasoning that precedes the
// newest user message. Carry its tail in the continuation input instead.
export const REASONING_CARRY_CHARS = 24000;
export function carriedReasoning(text, limit = REASONING_CARRY_CHARS) {
	if (text.length <= limit) return text;
	let start = text.length - limit;
	const newline = text.indexOf("\n", start);
	if (newline !== -1 && newline - start < 1000) start = newline + 1;
	else if (/[\uDC00-\uDFFF]/.test(text[start])) start++;
	return "[earlier reasoning omitted]\n" + text.slice(start);
}
export const TAIL_CHARS = 120;
/**
 * The continuation notice: where the reply stopped and what to do next, nothing
 * that invites re-planning. A reply stopped mid-answer is quoted at its cut-off
 * point; one stopped while reasoning says so. The tool warning appears only when
 * the interrupted turn used tools.
 */
export function continuationPrompt(mode, reasoning = "", { stoppedAt = "answer", tail = "", toolActivity = false, mode: cause, resumeMode } = {}) {
	const limited = mode === "automatic" || (resumeMode ?? cause) === "limit";
	const how = limited ? "was cut off at its output limit" : "was stopped by the user";
	const quoted = tail.length > 0 ? tail.slice(-TAIL_CHARS) : "";
	const lines = stoppedAt === "request"
		? ["The latest request failed before producing any output or running tools. Retry that request using the current conversation and its latest instructions. Do not resume an older, superseded task."]
		: stoppedAt === "reasoning" || !quoted
		? [`Your previous reply ${how} while it was still reasoning, before it wrote an answer.`,
			limited ? "Use the reasoning already completed to take the next concrete step: call the needed tool or write the answer. Avoid repeating analysis that has already been done."
				: "Continue from exactly that point: carry on with the same reasoning and the task. Do not restate or restart it."]
		: [`Your previous reply ${how} after this text: «${quoted.length < tail.length ? "…" : ""}${quoted}»`,
			"Continue from exactly that point, mid-sentence if needed. Do not restate, summarise or restart what is already there."];
	if (toolActivity) lines.push("Before repeating a tool action, check whether it already ran; a tool call that was not submitted did not run.");
	if (cause === "retry" && stoppedAt !== "request") lines.unshift("The latest continuation failed before producing output or running tools. Retry it; the original unfinished reply is preserved below.");
	const prompt = lines.join("\n");
	if (!reasoning) return prompt;
	return prompt + `

Your reasoning from the interrupted reply is not otherwise part of this conversation. Build on it instead of reasoning from scratch, and do not repeat it to the user:
<previous_reasoning>
${carriedReasoning(reasoning)}
</previous_reasoning>`;
}
/** What later requests see in place of a finished continuation's notice. */
export const SHORTENED_NOTICE = "[The reply above was interrupted; the next reply continues it.]";
const reasoningOf = message => (message?.content ?? []).filter(b => b.type === "reasoning").map(b => b.text ?? "").join("\n\n").trim();
const answerOf = message => (message?.content ?? []).filter(b => b.type === "text").map(b => b.text ?? "").join("");
const appended = event => event.surfaceOp === "append";
// The reasoning a notice carried. A reply stopped again during its continuation
// keeps it: the earlier notice is shortened before the next request.
const carriedBy = message => /<previous_reasoning>\n([\s\S]*)\n<\/previous_reasoning>$/.exec(answerOf(message))?.[1] ?? "";
const textOf = message => (message?.content ?? []).filter(b => b.type === "text" || b.type === "reasoning").map(b => b.text ?? "").join("");
const fingerprint = message => createHash("sha256").update(textOf(message).trim()).digest("hex");
const ours = message => message?.source?.kind === CONTINUATION_SOURCE;
const queued = agent => agent.inbox.nextStep.length + agent.inbox.nextTurn.length > 0;
const idle = agent => agent.status === "idle" && agent.phase?.kind === "idle" && !queued(agent);
// Manual recovery only. An error never starts an automatic continuation chain.
const retryableErrors = new Set(["SERVER", "TRANSPORT", "TIMEOUT", "RATE_LIMIT", "EMPTY_RESPONSE", "UNKNOWN", "PI_AI_ERROR"]);
const resumeRequest = message => message?.content?.every(b => b.type === "text")
	&& /^(?:continue|continuer|resume)[.!\s]*$/i.test(answerOf(message).trim());
const emptyAttempt = event => Array.isArray(event.data.stream) && event.data.stream.length > 0
	&& event.data.stream.every(record => record.type === "chunk" && ["usage", "finish"].includes(record.chunk?.type))
	&& lastAssistantStreamChunk(event.data.stream, "finish")?.reason?.kind === "error";
const recoveryAnchor = message => {
	const value = message.source?.recovery;
	return ours(message) && value && ["limit", "stopped", "request"].includes(value.mode)
		&& ["answer", "reasoning", "request"].includes(value.stoppedAt) && typeof value.tail === "string" && value.tail.length <= TAIL_CHARS && typeof value.toolActivity === "boolean"
		? { resumeMode: value.mode, stoppedAt: value.stoppedAt, tail: value.tail, toolActivity: value.toolActivity, reasoning: carriedBy(message) } : null;
};

// Bounded, read-only replay. Refuse an ambiguous/truncated history scan rather
// than continuing an older reply. Replacement summaries are never candidates.
export function continuationCandidate(session, floor = Math.max(0, session.seq - 4096), depth = 0) {
	let end, answer, previous, start, source, error, toolActivity = false;
	const inputs = [], attempts = [];
	for (let seq = session.seq - 1; seq >= floor; seq--) {
		const event = session.eventAt(seq);
		if (!end) {
			if (event.type === "turn/start" || (event.type === "user/message" && appended(event))) return null;
			if (event.type === "turn/end") end = event;
			continue;
		}
		if (event.type === "turn/start") {
			if (event.data.turn !== end.data.turn) return null;
			start = event; break;
		}
		if (event.type === "user/message" && appended(event)) {
			if (!source) source = event.data.source;
			if (event.data.source?.kind === "user" || ours(event.data)) inputs.push(event);
		}
		if (event.type === "assistant/attempt") { attempts.push(event); if (!answer) error = true; }
		if (event.type === "tool/result" || (event.type === "assistant/message" && event.data.message?.content?.some(b => b.type === "tool-call"))) toolActivity = true;
		if (event.type === "assistant/message" && event.data.turn === end.data.turn && event.surfaceOp === "append" && !answer) answer = event;
	}
	if (!end || !start) return null;
	const reason = end.data.reason;
	if (reason.kind === "error" && retryableErrors.has(reason.error?.code) && !answer && !toolActivity
		&& inputs.length === 1 && attempts.length > 0 && attempts.every(emptyAttempt)) {
		const input = inputs[0];
		if (!session.surface.nodes.includes(input.seq) && !(depth > 0 && ours(input.data))) return null;
		// Follow only an explicit continuation link or a bare resume request.
		// A newer substantive instruction retries itself, never an older task.
		const linked = ours(input.data);
		// Our notice captures its anchor before compaction can summarize the
		// partial. Read the original durable notice, even if later shortened.
		const anchor = recoveryAnchor(input.data);
		const prior = !anchor && depth < 32 && (linked || resumeRequest(input.data)) ? continuationCandidate({
			seq: start.seq, eventAt: seq => session.eventAt(seq), surface: session.surface
		}, floor, depth + 1) : null;
		if (linked && !anchor && (!prior || prior.messageId !== input.data.source.parentMessageId)) return null;
		return { ...(anchor ?? prior ?? { reasoning: "", stoppedAt: "request", tail: "", toolActivity: false }),
			messageId: input.data.id, turn: end.data.turn, endSeq: end.seq, mode: "retry", resumeMode: anchor?.resumeMode ?? prior?.resumeMode ?? prior?.mode,
			source: input.data.source, usageKnown: false, repeated: false };
	}
	if (!answer || error || !textOf(answer.data.message).trim()) return null;
	const finish = lastAssistantStreamChunk(answer.data.stream ?? [], "finish")?.reason;
	const mode = reason.kind === "max-tokens" && finish?.kind === "max-tokens" ? "limit" : reason.kind === "aborted" && reason.reason?.kind === "user" && answer.data.interrupted ? "stopped" : null;
	if (!mode || !session.surface.nodes.includes(answer.seq)) return null;
	// A source belongs to the initial input, not an arbitrary later context notice.
	let carried = "";
	for (let seq = start.seq + 1; seq < answer.seq; seq++) {
		const event = session.eventAt(seq);
		if (event.type === "user/message" && appended(event)) { source = event.data.source; if (ours(event.data)) carried = carriedBy(event.data); break; }
	}
	if (source?.kind === CONTINUATION_SOURCE) {
		for (let seq = start.seq - 1, floor = Math.max(0, start.seq - 4096); seq >= floor; seq--) {
			const event = session.eventAt(seq);
			if (event.type === "assistant/message" && event.surfaceOp === "append") { previous = event.data.message; break; }
		}
	}
	const answerText = answerOf(answer.data.message);
	return { messageId: answer.data.message.id, turn: end.data.turn, endSeq: end.seq, mode, source, reasoning: [carried, reasoningOf(answer.data.message)].filter(Boolean).join("\n\n"),
		stoppedAt: answerText.trim() ? "answer" : "reasoning", tail: answerText.trimEnd(), toolActivity,
		usageKnown: Number.isSafeInteger(answer.data.usage?.outputTokens) && answer.data.usage.outputTokens > 0,
		fingerprint: fingerprint(answer.data.message), repeated: !!previous && fingerprint(previous) === fingerprint(answer.data.message) };
}

export class ContinuationController {
	constructor(ctx) { this.ctx = ctx; this.closed = false; this.states = new Map(); this.disposers = []; }
	state(agent) {
		let state = this.states.get(agent);
		if (!state) {
			state = {};
			for (let seq = agent.session.seq - 1, floor = Math.max(0, agent.session.seq - 4096); seq >= floor; seq--) {
				const event = agent.session.eventAt(seq);
				if (event.type === "compaction/end") { state.compactionFailed = !!event.data.error; break; }
				if (event.type === "user/message" && !ours(event.data)) break;
			}
			this.states.set(agent, state);
		}
		return state;
	}
	goalBusy(agent) { const goal = this.ctx.get("goals")?.get(agent); return goal && goal.phase !== "complete"; }
	ready(agent) { return !this.closed && this.ctx.agents.get(agent.id) === agent && agent.session.header.origin !== "subagent" && idle(agent); }
	install() {
		const on = (...args) => this.disposers.push(this.ctx.on(...args));
		on("session/event", (session, event) => {
			const agent = this.ctx.agents.get(session.id);
			if (!agent || agent.session !== session) return;
			const state = this.state(agent);
			if (event.type === "compaction/end") state.compactionFailed = !!event.data.error;
			if (event.type === "user/message" && !ours(event.data)) state.compactionFailed = false;
			if (event.type === "turn/end") {
				state.pendingEnd = event.data.reason.kind === "max-tokens" ? event.seq : undefined;
				state.activeTurn = undefined;
			}
		});
		on("agent/status", ({ agent, status }) => {
			if (status !== "idle") return;
			const state = this.state(agent);
			// DSH returns a failed turn's claimed input to the inbox. A
			// stopped Continue notice must not ride along with the next message.
			if (state.returned !== undefined) {
				const id = state.returned; state.returned = undefined;
				if (agent.inbox.nextTurn.some(message => message.id === id)) agent.inbox.remove(id);
			}
			// Native rejection parks the driver, including unrelated next-turn
			// input. Wake that existing input through the public send API, without
			// duplicating it or moving it ahead of earlier queued prompts.
			if (state.wakeQueued && agent.phase?.kind === "idle") {
				state.wakeQueued = false;
				const last = agent.inbox.nextTurn.at(-1);
				if (last && !this.closed) { agent.inbox.remove(last.id); agent.followup(last); return; }
			}
			if (state.pendingEnd === undefined || state.timer) return;
			state.timer = setTimeout(() => {
				state.timer = undefined;
				const end = state.pendingEnd; state.pendingEnd = undefined;
				if (!this.ready(agent) || !continuationSettings().autoContinue || this.goalBusy(agent) || state.compactionFailed) return;
				const candidate = continuationCandidate(agent.session);
				if (!candidate || candidate.endSeq !== end || candidate.mode !== "limit" || !candidate.usageKnown || candidate.repeated) return;
				const count = candidate.source?.kind === CONTINUATION_SOURCE && candidate.source.mode === "automatic" ? candidate.source.count : 0;
				if (!Number.isSafeInteger(count) || count >= continuationSettings().maxContinuations) return;
				try { this.submit(agent, candidate, "automatic", count + 1); }
				catch (error) { this.ctx.logger.warn("Automatic continuation was not accepted: " + error.message); }
			}, 0);
			state.timer.unref?.();
		});
		on("agent/inbox/inserted", ({ agent, message }) => {
			const state = this.states.get(agent);
			if (state?.attempt && message.id !== state.attempt.messageId) state.attempt.stale = true;
		});
		on("agent/inbox/discarded", ({ agent, message }) => {
			const state = this.states.get(agent);
			if (state?.attempt?.messageId === message.id) state.attempt.stale = true;
		});
		on("agent/pre-step", async ({ agent, messages, turn }, next) => {
			try { this.shorten(agent); }
			catch (error) { this.ctx.logger.warn("A Continue notice was left full length: " + error.message); }
			const submitted = messages.find(ours), state = this.state(agent);
			if (!submitted) return next();
			const valid = () => !this.closed && state.attempt?.messageId === submitted.id && !state.attempt.stale
				&& (submitted.source.mode !== "automatic" || (continuationSettings().autoContinue && !this.goalBusy(agent)))
				&& !queued(agent) && !messages.some(m => m.id !== submitted.id);
			const reject = batch => {
				for (const message of batch.filter(m => m.id !== submitted.id && m.source.kind !== "runtime-context").toReversed()) agent.inbox.prepend("next-turn", message);
				// Pending steering must also become input to the replacement turn.
				const steering = [...agent.inbox.nextStep];
				for (const message of steering) agent.inbox.remove(message.id);
				for (const message of steering.toReversed()) agent.inbox.prepend("next-turn", message);
				state.wakeQueued = agent.inbox.nextTurn.length > 0;
				state.attempt = undefined; return { kind: "reject" };
			};
			if (!valid()) return reject(messages);
			const decision = await next();
			if (decision.kind === "reject") { state.attempt = undefined; return decision; }
			if (!valid()) return reject(decision.messages);
			if (state.compactionFailed) {
				state.returned = submitted.id;
				throw Error("Continuation stopped because compaction failed. Compact successfully before continuing.");
			}
			state.activeTurn = turn; state.attempt = undefined;
			return decision;
		});
		// Basic compaction normally logs a failed summary and continues. Do not
		// spend another automatic request after such a failure. This also covers
		// ordering with other pre-step middleware and subsequent tool steps.
		on("llm/stream", (request, next) => {
			if (isAgentLoopRequest(request)) {
				const agent = this.ctx.agents.get(request.sessionId), state = agent && this.states.get(agent);
				if (state?.activeTurn !== undefined && state.compactionFailed) throw Error("Continuation stopped because compaction failed. Compact successfully before continuing.");
			}
			return next();
		});
		on("agent/disposed", ({ agent }) => { clearTimeout(this.states.get(agent)?.timer); this.states.delete(agent); });
	}
	// Replace the notices of continuation turns that have ended with one line,
	// priced like the tool-result pruner so the context meter does not drift.
	// The turn's own pre-steps keep the full notice; compacted, already
	// shortened and in-flight compaction ranges are left alone.
	shorten(agent) {
		const session = agent.session, state = this.state(agent), meter = this.ctx.get("tokenMeter");
		for (let seq = state.scanned ?? Math.max(0, session.seq - 4096); seq < session.seq; seq++) {
			const event = session.eventAt(seq);
			if (event.type === "turn/start") state.turnStart = seq;
			else if (event.type === "compaction/start") state.compacting = true;
			else if (event.type === "compaction/end") state.compacting = false;
			else if (event.type === "user/message" && appended(event) && ours(event.data) && event.data.source.form === "notice") (state.notices ??= []).push(seq);
		}
		state.scanned = session.seq;
		if (!meter || state.compacting || state.turnStart === undefined || !state.notices?.some(seq => seq < state.turnStart)) return;
		const nodes = new Set(session.surface.nodes);
		const finished = state.notices.filter(seq => seq < state.turnStart);
		state.notices = state.notices.filter(seq => seq > state.turnStart);
		for (const seq of finished) {
			if (!nodes.has(seq)) continue;
			const event = session.eventAt(seq), original = session.deriveEventMessage(event);
			const message = createUserMessage({ source: { ...event.data.source, summary: "Continued an interrupted reply" }, content: [{ type: "text", text: SHORTENED_NOTICE }] });
			session.append("compaction/prune", { shadowedRange: { start: seq, end: seq }, shadowedSeqs: [seq], shadowedTokenCount: meter.estimateMessage(original) });
			session.append("user/message", message, { surfaceOp: { op: "replace", startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] });
		}
	}
	submit(agent, candidate, mode, count = 0) {
		if (!this.ready(agent)) throw Object.assign(Error("Wait until this conversation and its queued work are idle."), { status: 409 });
		const state = this.state(agent);
		if (state.compactionFailed) throw Object.assign(Error("Compact successfully before continuing this response."), { status: 409 });
		const message = createUserMessage({ source: { kind: CONTINUATION_SOURCE, form: "notice",
			summary: mode === "automatic" ? "Continue after output limit (" + count + "/" + continuationSettings().maxContinuations + ")" : "Continue unfinished reply",
			mode, count, parentMessageId: candidate.messageId,
			recovery: { mode: candidate.resumeMode ?? (candidate.mode === "retry" ? "request" : candidate.mode), stoppedAt: candidate.stoppedAt, tail: candidate.tail.slice(-TAIL_CHARS), toolActivity: candidate.toolActivity }
		}, content: [{ type: "text", text: continuationPrompt(mode, candidate.reasoning, candidate) }] });
		state.attempt = { messageId: message.id, stale: false };
		agent.followup(message);
		return { accepted: true, messageId: message.id };
	}
	async resume(sessionId, messageId) {
		if (this.closed) throw Object.assign(Error("Continuation is restarting. Try again."), { status: 503 });
		const resolved = await this.ctx.sessionController.resolveAgent(sessionId);
		if (resolved.error) throw resolved.error;
		const agent = resolved.agent;
		const candidate = continuationCandidate(agent.session);
		if (!candidate || candidate.messageId !== messageId) throw Object.assign(Error("This response can no longer be continued. Refresh the conversation."), { status: 409 });
		return this.submit(agent, candidate, "manual");
	}
	close() {
		this.closed = true;
		for (const [agent, state] of this.states) {
			clearTimeout(state.timer);
			if (state.attempt) agent.inbox.remove(state.attempt.messageId);
		}
		for (const dispose of this.disposers.splice(0).reverse()) dispose();
		this.states.clear();
	}
}

export function registerContinuation(ctx, { readBody, sendJson }) {
	ctx.plugin(continuationPreferencesPlugin);
	let controller;
	ctx.inject?.(["sessionController", "agents", "sessions", "llm"], scope => {
		const owner = new ContinuationController(scope);
		scope.effect(() => { owner.install(); controller = owner; return () => { if (controller === owner) controller = undefined; owner.close(); }; }, "native response continuation");
	});
	ctx.effect(() => ctx.webServer.register({ auth: "required", kind: "exact", path: "/dsh-enhanced/continue", handler: async (req, res) => {
		if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, error: "Use GET or POST." });
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		if (req.method === "GET") return sendJson(res, 200, { ok: true, settings: continuationSettings() });
		if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { ok: false, error: "Expected application/json." });
		try {
			const raw = await readBody(req, res, 4096); if (raw === null) return;
			const request = requestSchema.parse(JSON.parse(raw.toString("utf8")));
			if (request.action === "settings") return sendJson(res, 200, { ok: true, settings: await saveContinuationPreferences(request.settings) });
			if (!controller) return sendJson(res, 503, { ok: false, error: "Continuation is still loading. Try again." });
			return sendJson(res, 200, { ok: true, ...await controller.resume(request.sessionId, request.messageId) });
		} catch (error) {
			const invalid = error instanceof SyntaxError || error instanceof z.ZodError;
			return sendJson(res, invalid ? 400 : error.status ?? 409, { ok: false, error: invalid ? "Invalid continuation request." : error.message });
		}
	} }), "native continuation route");
	return () => controller;
}
