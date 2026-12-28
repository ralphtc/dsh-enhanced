// Keep the user's own words after compaction. Each compaction rewrites the
// summary from the previous one, so a standing instruction that one summary
// kept can be missing from the next. The user's messages are
// authoritative: once a compaction has replaced some of them, restore those
// in one bounded notice, through the same pre-step seam the native
// workspace instructions use. No keyword guessing about what counts as a rule.
import { qualityPreferences, featureEnabled } from "./ui-preferences.js";
import { createHash } from "node:crypto";
import { createUserMessage } from "@deepseek-ai/dsh-llm";

export const USER_WORDS_SOURCE = "dsh-enhanced-user-words";
export const USER_WORDS_MAX_CHARS = 24000;
const MESSAGE_MAX_CHARS = 2000;
// Sharing the space never shortens a message below this. Older ones are left out instead.
const SHARED_MIN_CHARS = 1000;

const clip = (text, max) => text.length <= max ? text : text.slice(0, max - 1) + "…";

/** The user's own words in one log event, or "". Question replies keep only typed answers. */
export function userWords(event) {
	if (event?.type !== "user/message") return "";
	const kind = event.data?.source?.kind;
	const texts = (event.data.content ?? []).filter(b => b.type === "text").map(b => b.text ?? "");
	if (kind === "user") return texts.join("\n").trim();
	if (kind !== "user-question-reply") return "";
	try {
		const reply = JSON.parse(texts.join(""));
		const questions = new Map((reply.questions ?? []).map(q => [q.id, q]));
		return (reply.answers ?? []).filter(a => typeof a.custom === "string" && a.custom.trim()).map(a => {
			const q = questions.get(a.id);
			return (q?.header ? "(answering " + JSON.stringify(clip(String(q.header), 60)) + ") " : "") + a.custom.trim();
		}).join("\n");
	} catch { return ""; }
}

// An instruction or correction can occur at either end. Leave a visible gap and
// never split a UTF-16 surrogate pair at the edges of the omitted text.
const gap = "\n[… middle omitted …]\n";
function excerpt(text, limit) {
	if (text.length <= limit) return text;
	const start = Math.ceil((limit - gap.length) / 2);
	const end = text.length - (limit - gap.length - start);
	return text.slice(0, start).replace(/[\uD800-\uDBFF]$/, "") + gap
		+ text.slice(end).replace(/^[\uDC00-\uDFFF]/, "");
}

// DSH can quote its latest messages word for word inside a checkpoint. Those are
// still in front of the model, so restoring them would show them twice.
const QUOTE_OPEN = "<recent-messages>\n", QUOTE_CLOSE = "\n</recent-messages>";
const AFTER_QUOTE = /^(?:$|\n\n\[(?:User|Assistant|Tool call)\] |\n\[image)/;
function quotedItems(event, items) {
	if (event?.type !== "user/message" || !items.length || event.data?.source?.kind !== "compact-checkpoint") return null;
	const text = (event.data?.content ?? []).filter(b => b.type === "text").map(b => b.text ?? "").join("\n");
	const end = text.lastIndexOf(QUOTE_CLOSE), start = text.indexOf(QUOTE_OPEN);
	if (start < 0 || end < start) return null;
	const quote = "\n\n" + text.slice(start + QUOTE_OPEN.length, end), found = new Set();
	for (const item of items) {
		const entry = "\n\n[User] " + item.text;
		for (let at = quote.indexOf(entry); at >= 0; at = quote.indexOf(entry, at + 1)) {
			if (AFTER_QUOTE.test(quote.slice(at + entry.length, at + entry.length + 20))) { found.add(item.seq); break; }
		}
	}
	return found.size ? found : null;
}

const scans = new WeakMap();
/** All of the session's user words so far, scanned incrementally. */
function collected(session) {
	let scan = scans.get(session);
	if (!scan || scan.next > session.seq) scans.set(session, scan = { next: 0, items: [], restores: [], quotes: [] });
	for (; scan.next < session.seq; scan.next++) {
		const event = session.eventAt(scan.next);
		if (event?.data?.source?.kind === USER_WORDS_SOURCE) scan.restores.push({ seq: scan.next, through: event.data.source.through });
		const quoted = quotedItems(event, scan.items);
		if (quoted) scan.quotes.push({ seq: scan.next, items: quoted });
		const text = userWords(event);
		if (text) scan.items.push({ seq: event.seq ?? scan.next, time: event.time, text });
	}
	return scan.items;
}

/** Count exact text only. Never quote a clipped or omitted instruction a second time. */
export function messageCounts(session) {
	const items = collected(session);
	if (!items.length) return "";
	const counts = new Map();
	for (const { text } of items) counts.set(text, (counts.get(text) ?? 0) + 1);
	const repeated = [...counts.values()].filter(n => n > 1);
	const total = "Counted from the session log: the user has sent " + items.length + " message" + (items.length === 1 ? "" : "s") + ".";
	if (!repeated.length) return total + " No exact text repeats.";
	return total + " Distinct texts repeated: " + repeated.length + ". Additional occurrences: " + (items.length - counts.size) + ".";
}

/** The longest excerpt that lets every message in, so one large paste cannot push out earlier short instructions. */
function sharedLimit(sizes, room) {
	const sorted = sizes.toSorted((a, b) => a - b);
	for (let i = 0; i < sorted.length; i++) {
		const share = Math.floor(room / (sorted.length - i));
		if (sorted[i] > share) return Math.max(share, SHARED_MIN_CHARS);
		room -= sorted[i];
	}
	return Infinity;
}

/** The restore message for words no longer visible, or undefined when nothing is missing. */
export function composeUserWords(session, maxChars = USER_WORDS_MAX_CHARS, adaptive = true) {
	const items = collected(session);
	if (!items.length) return undefined;
	// The log is append-only but visible sequences change after compaction.
	// Recheck visibility on each step without fetching every tool event again.
	const { restores, quotes } = scans.get(session);
	const nodes = session.surface.nodes;
	const set = items.length + restores.length + quotes.length > 24 || !Array.isArray(nodes) ? new Set(nodes) : null;
	const visible = seq => set ? set.has(seq) : nodes.includes(seq);
	const quotesInView = quotes.filter(quote => visible(quote.seq));
	const shown = seq => visible(seq) || quotesInView.some(quote => quote.items.has(seq));
	const last = items.findLastIndex(item => !shown(item.seq));
	if (last < 0) return undefined;
	const through = items[last].seq;
	if (restores.some(source => source.through >= through && visible(source.seq))) return undefined;
	const dated = item => "- " + (Number.isFinite(item.time) ? "[" + new Date(item.time).toISOString().slice(0, 16).replace("T", " ") + " UTC] " : "");
	let most = MESSAGE_MAX_CHARS;
	if (adaptive) {
		const hidden = items.slice(0, last + 1).filter(item => !shown(item.seq));
		most = sharedLimit(hidden.map(item => item.text.length), maxChars + 1 - hidden.reduce((sum, item) => sum + dated(item).length + 1, 0));
	}
	// Newest first. Once the space runs out, only count the older entries.
	const lines = [];
	let total = 0, clipped = 0, omitted = 0;
	for (let i = last; i >= 0; i--) {
		const item = items[i];
		if (shown(item.seq)) continue;
		if (omitted) { omitted++; continue; }
		const prefix = dated(item);
		const budget = maxChars - total - prefix.length - (lines.length ? 1 : 0);
		const limit = Math.min(budget, most);
		if (limit < Math.min(item.text.length, lines.length ? adaptive ? SHARED_MIN_CHARS : MESSAGE_MAX_CHARS : gap.length + 4)) {
			omitted++;
			continue;
		}
		const line = prefix + excerpt(item.text, limit);
		if (item.text.length > limit) clipped++;
		total += line.length + (lines.length ? 1 : 0);
		lines.push(line);
	}
	if (!lines.length) return undefined;
	const text = "The user's own messages from earlier in this conversation, restored after compaction. Later corrections take precedence."
		+ (omitted ? "\n(" + omitted + " earliest messages omitted for length.)" : "")
		+ (clipped ? "\nMessages with a middle section omitted: " + clipped + "." : "")
		+ "\n\n" + lines.reverse().join("\n") + "\n\n" + messageCounts(session);
	return createUserMessage({ source: { kind: USER_WORDS_SOURCE, form: "notice", summary: "Restored " + lines.length + " earlier message" + (lines.length === 1 ? "" : "s") + " after compaction",
		through, digest: createHash("sha1").update(text).digest("hex") }, content: [{ type: "text", text }] });
}

export function registerUserWords(ctx) {
	ctx.inject?.(["agents"], scope => scope.on("agent/pre-step", async ({ agent, messages, step }, next) => {
		const decision = await next();
		if (!featureEnabled("restoreMessages") || decision.kind === "reject" || (step === 1 && decision.messages.length === 0)) return decision;
		const context=agent.session.requestContext?.();
		const config=agent.session.requestHeader?.()?.config;
		const usable=(context?.contextWindow ?? 0)-(config?.maxTokens ?? 0);
		const budget=usable>0 ? Math.min(USER_WORDS_MAX_CHARS,Math.floor(usable/4)) : USER_WORDS_MAX_CHARS;
		const desired = composeUserWords(agent.session,budget,qualityPreferences().adaptiveRestore);
		if (!desired || decision.messages.some(m => m.source?.kind === USER_WORDS_SOURCE)) return decision;
		const at = decision.messages.findLastIndex(m => messages.includes(m)) + 1;
		return { ...decision, messages: decision.messages.toSpliced(at, 0, desired) };
	}));
}
