// Optionally mark mid-turn input that already received a reply. Keep the original request in effect.
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { userWords } from "./user-words.js";

export const ANSWERED_SOURCE = "dsh-enhanced-answered";
/** How far back to look for the turn's start; a long turn has a few thousand events. */
const SCAN_LIMIT = 20000;

const clip = (text, max) => text.length <= max ? text : text.slice(0, max - 1) + "…";

/** Whether an assistant event carries words for the user (not only tool calls or reasoning). */
function wrote(event) {
	const message = event?.data?.message ?? event?.data;
	return (message?.content ?? []).some(b => b?.type === "text" && typeof b.text === "string" && b.text.trim());
}

/**
 * The latest message the user typed after the agent had already worked in the current turn, once
 * the agent has written a reply to it: { seq, time, text, timeZone }. undefined when the turn has
 * none, or none answered yet. A message that starts a turn is that turn's request, not a side
 * message, even though DSH records the turn's first step just before it.
 */
export function answeredMidTurn(session) {
	let replied = false, found = null;
	for (let i = session.seq - 1, n = 0; i >= 0 && n < SCAN_LIMIT; i--, n++) {
		const event = session.eventAt(i);
		if (!event) continue;
		if (event.type === "turn/start") return undefined;
		if (!found) {
			if (event.type === "assistant/message" && wrote(event)) replied = true;
			else if (event.type === "user/message" && event.data?.source?.kind === "user" && userWords(event)) {
				if (!replied) return undefined;
				found = { seq: event.seq ?? i, time: event.time, text: userWords(event), timeZone: event.data.source.clientTimeZone };
			}
		} else if (event.type === "assistant/message") return found;
	}
	return undefined;
}

function sentAt(time, timeZone) {
	if (!Number.isFinite(time)) return "";
	try { return new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone, timeZoneName: "short" }); }
	catch { return new Date(time).toISOString().slice(11, 16) + " UTC"; }
}

// Older profiles use booleans for the full and off modes.
export function answeredMode(value) {
	if (value === "full" || value === true) return "full";
	return value === "facts" ? "facts" : "off";
}

/** The note for an answered mid-turn message, or undefined when none is due (or one is already in view). "facts"
 * states what happened (sent once, when, the reply is above, the user's place holds harness notes too) without
 * telling the model what to do. */
export function composeAnswered(session, mode = "full") {
	if (mode === "off") return undefined;
	const found = answeredMidTurn(session);
	if (!found) return undefined;
	const visible = new Set(session.surface.nodes);
	// Summarised away: the restored user words carry it, among the others, without this trap.
	if (!visible.has(found.seq)) return undefined;
	for (const seq of visible) {
		const source = session.eventAt(seq)?.data?.source;
		if (source?.kind === ANSWERED_SOURCE && source.through === found.seq) return undefined;
	}
	const at = sentAt(found.time, found.timeZone);
	if (mode === "facts") {
		const facts = "<system-reminder>\nThe user's message " + JSON.stringify(clip(found.text.replace(/\s+/g, " "), 160))
			+ " was sent once" + (at ? ", at " + at + "," : "") + " while you were working; your reply to it is above. The user has sent nothing since."
			+ " Messages after it in the user's place come from the harness.\n</system-reminder>";
		return createUserMessage({ source: { kind: ANSWERED_SOURCE, form: "notice", summary: "Noted that the user's message was answered", through: found.seq }, content: [{ type: "text", text: facts }] });
	}
	const text = "Note from the harness, not from the user: the user's message " + JSON.stringify(clip(found.text.replace(/\s+/g, " "), 160))
		+ (at ? " (sent at " + at + ", while you were working)" : " (sent while you were working)")
		+ " arrived once, and you have replied to it. It is not repeated or re-sent, however many steps or notes follow it, and the user has sent nothing since: do not answer it again."
		+ " What it asks or sets still holds; carry on with your task within it. Other messages in the user's place (time samples, repeated-call warnings, browser results) come from the harness, not from the user.";
	return createUserMessage({ source: { kind: ANSWERED_SOURCE, form: "notice", summary: "Noted that the user's message was answered", through: found.seq }, content: [{ type: "text", text }] });
}

export function registerAnsweredMessages(ctx, setting) {
	if (typeof setting !== "function" && answeredMode(setting) === "off") return;
	ctx.inject?.(["agents"], scope => scope.on("agent/pre-step", async ({ agent, messages }, next) => {
		const decision = await next();
		if (decision.kind === "reject") return decision;
		const mode = answeredMode(typeof setting === "function" ? setting() : setting);
		if (mode === "off") return decision;
		let desired;
		try { desired = composeAnswered(agent.session, mode); } catch { return decision; }
		if (!desired || decision.messages.some(m => m.source?.kind === ANSWERED_SOURCE)) return decision;
		const at = decision.messages.findLastIndex(m => messages.includes(m)) + 1;
		return { ...decision, messages: decision.messages.toSpliced(at, 0, desired) };
	}));
}
