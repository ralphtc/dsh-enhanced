// dsh-enhanced: checkpoint budgeting for Smart Compaction.
//
// DSH's compaction transaction (dsh-compaction-basic) calls the engine's
// summarize() hook, frames the returned text as a checkpoint message and only
// then rejects a checkpoint that is not smaller than the span it replaces.
// These helpers let the hook size the request to that span, recognise the
// failures a corrective retry can fix, and validate a candidate with the same
// pricing DSH applies afterwards. DSH's own guard still runs on what the hook
// returns.

import { isDeepStrictEqual } from "node:util";

// The native compaction module does not export its checkpoint framing.
// Compare these strings against the installed module in the compatibility test.
export const SUMMARY_OPEN_TAG = "<compacted-summary>";
export const SUMMARY_CLOSE_TAG = "</compacted-summary>";
export const CHECKPOINT_PREAMBLE = "This is an automatically generated checkpoint condensing an earlier span of the conversation to free up context. Treat the captured context as established background and build on it without restating it. Continue the task directly from the messages that follow, without acknowledging this checkpoint.";

/** The meter's fixed text density (dsh-token-meter estimate.js). */
export const CHARS_PER_TOKEN = 4;

export const CHECKPOINT_LIMITS = Object.freeze({
	// Aim at this share of what the span leaves after framing, so a
	// checkpoint that overshoots its target still fits.
	spanShare: 0.5,
	// A first-attempt target never exceeds this share of the request cap, so
	// the rest of the cap stays free for (low) reasoning.
	capShare: 0.5,
	// A corrective retry for an oversized checkpoint halves the target.
	retryShare: 0.5,
	// Smallest target worth asking for.
	minTargetTokens: 256,
	// Smallest structured checkpoint, used to judge potential savings.
	minCheckpointTokens: 512,
	// Below this potential saving, automatic pressure compaction prunes or
	// defers instead of summarizing (when the next request still fits).
	minSavingsTokens: 4096,
	// Output room kept free between the estimated request and the window.
	requestSafetyTokens: 256
});

/** Wrap summary blocks exactly as DSH frames a checkpoint. */
export function frameSummary(summary) {
	return [
		{ type: "text", text: `${CHECKPOINT_PREAMBLE}\n\n${SUMMARY_OPEN_TAG}` },
		...summary,
		{ type: "text", text: SUMMARY_CLOSE_TAG }
	];
}

/** Tokens DSH charges a framed checkpoint holding these summary blocks. */
export function framedTokens(meter, summary) {
	return meter.estimateMessage({ role: "user", content: frameSummary(summary) });
}

/** Tokens the framing alone adds to a checkpoint. */
export function framingTokens(meter) {
	return framedTokens(meter, []);
}

/**
 * Price the span a checkpoint replaces: the replayed conversation messages,
 * without the system prompt and tool schemas the request also carries.
 *
 * DSH replays the span from the first non-system surface node; its guard
 * compares against those nodes' route prices. The messages are matched to the
 * meter's nodes so the hook uses the same numbers. When they cannot be
 * matched, the heuristic message price is used and marked inexact.
 * @param session - session whose surface the span belongs to.
 * @param meter - DSH's token meter.
 * @param input - the replayed summary input, before any grounding note.
 * @returns `{ tokens, exact, messages }`.
 */
export function spanCost(session, meter, input) {
	const all = Array.isArray(input?.messages) ? input.messages : [];
	const messages = all[0]?.role === "system" ? all.slice(1) : all;
	const heuristic = messages.reduce((sum, message) => sum + meter.estimateMessage(message), 0);
	try {
		const nodes = meter.measure(session).nodes;
		const surface = session.surface?.nodes ?? [];
		if (!Array.isArray(nodes) || nodes.length === 0 || nodes.length !== surface.length) return { tokens: heuristic, exact: false, messages };
		let index = session.eventAt(surface[0])?.type === "system/message" ? 1 : 0;
		let matched = 0, tokens = 0;
		for (; index < nodes.length && matched < messages.length; index++) {
			const derived = session.deriveEventMessage(session.eventAt(nodes[index].seq));
			tokens += nodes[index].tokens;
			if (derived === null) continue;
			if (!isDeepStrictEqual(derived, messages[matched])) return { tokens: heuristic, exact: false, messages };
			matched++;
		}
		if (matched !== messages.length) return { tokens: heuristic, exact: false, messages };
		return { tokens, exact: true, messages };
	} catch {
		return { tokens: heuristic, exact: false, messages };
	}
}

/**
 * Whether a candidate fits the span. DSH rejects `framed >= span`; an inexact
 * (heuristic) span keeps a 5% margin for route pricing.
 */
export function fitsSpan(framed, span) {
	const limit = span.exact ? span.tokens : Math.floor(span.tokens * 0.95);
	return framed < limit;
}

/**
 * The first-attempt text target for a span: half of what remains after the
 * framing, and at most half of the request's output cap.
 */
export function firstTarget(spanTokens, framing, cap) {
	const room = Math.max(0, spanTokens - framing - 1);
	const bySpan = Math.floor(room * CHECKPOINT_LIMITS.spanShare);
	const byCap = Number.isSafeInteger(cap) && cap > 0 ? Math.floor(cap * CHECKPOINT_LIMITS.capShare) : bySpan;
	return Math.max(CHECKPOINT_LIMITS.minTargetTokens, Math.min(bySpan, byCap));
}

/** The shorter target for a corrective retry after an oversized candidate. */
export function shorterTarget(previous, candidateTokens) {
	const base = Number.isSafeInteger(candidateTokens) && candidateTokens > 0 ? Math.min(previous, candidateTokens) : previous;
	return Math.max(CHECKPOINT_LIMITS.minTargetTokens, Math.floor(base * CHECKPOINT_LIMITS.retryShare));
}

/** Text appended to DSH's compaction instruction for one checkpoint call. */
export function budgetInstruction(targetTokens, spanTokens) {
	const chars = targetTokens * CHARS_PER_TOKEN;
	const words = Math.max(1, Math.round(chars / 6));
	return [
		"",
		`Length budget: the conversation above that this checkpoint replaces is about ${spanTokens * CHARS_PER_TOKEN} characters.`,
		`Keep the whole checkpoint under ${chars} characters (about ${words} words); a longer one cannot be used.`,
		"Shorten bullets and drop lower-priority detail rather than dropping a section. Think briefly, then write the checkpoint."
	].join("\n");
}

/**
 * The reasoning effort for a checkpoint call, from the route's declared
 * efforts (least to greatest). The first attempt asks for "low" thinking;
 * a retry after an empty or truncated summary asks for the next lower effort.
 * @returns the effort id, or undefined when the route declares none.
 */
export function checkpointEffort(efforts, lower = false) {
	const ids = Array.isArray(efforts) ? efforts.map(effort => typeof effort === "string" ? effort : effort?.id).filter(id => typeof id === "string") : [];
	if (ids.length === 0) return undefined;
	let index = ids.indexOf("low");
	if (index === -1) index = ids.indexOf("minimal");
	if (index === -1) index = ids.findIndex(id => id !== "off" && id !== "none");
	if (index === -1) index = 0;
	if (lower && index > 0) index -= 1;
	return ids[index];
}

/** Classify a summarizer failure a corrective retry can address. */
export function retryableFailure(error) {
	if (error?.code === "MAX_TOKENS" || /truncated at the token cap/.test(String(error?.message))) return "truncated";
	if (/produced no text summary content/.test(String(error?.message))) return "empty";
	return null;
}

/** Text tokens of the summary blocks themselves (no framing). */
export function summaryTokens(summary) {
	return summary.reduce((sum, block) => sum + Math.ceil(String(block.text ?? "").length / CHARS_PER_TOKEN), 0);
}

/** Heuristic size of a request's prompt (messages plus tool schemas). */
export function requestTokens(meter, messages, tools) {
	const prompt = (messages ?? []).reduce((sum, message) => sum + meter.estimateMessage(message), 0);
	return prompt + (Array.isArray(tools) && tools.length > 0 ? Math.ceil(JSON.stringify(tools).length / CHARS_PER_TOKEN) + 4 : 0);
}

/**
 * Upper bound of the span DSH's pressure compaction would replace: surface
 * nodes from the first non-system node up to the retained tail. DSH may
 * retain more to keep a tool call with its result, which only shrinks the
 * span, so a small bound means a small span.
 * @returns span tokens, or null when the surface cannot be read.
 */
export function pressureSpanBound(session, measurement, retainTokens) {
	const nodes = measurement?.nodes;
	const surface = session?.surface?.nodes;
	if (!Array.isArray(nodes) || nodes.length === 0 || !Array.isArray(surface) || surface.length !== nodes.length) return null;
	const first = session.eventAt(surface[0])?.type === "system/message" ? 1 : 0;
	let kept = 0, keepFrom = nodes.length;
	for (let index = nodes.length - 1; index >= 0; index--) {
		kept += nodes[index].tokens;
		keepFrom = index;
		if (kept >= retainTokens) break;
	}
	if (keepFrom <= first) return 0;
	let tokens = 0;
	for (let index = first; index < keepFrom; index++) tokens += nodes[index].tokens;
	return tokens;
}
