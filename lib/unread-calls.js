// A model can break off a tool call halfway. The server then cannot read it and passes it on as an ordinary answer,
// which ends the turn with the work undone. Ask once for the call again instead.
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { featureEnabled } from "./ui-preferences.js";

export const UNREAD_CALL_SOURCE = "dsh-enhanced-unread-call";
const NOTICE = "Note from the harness, not from the user: your last reply ended in a tool call that could not be read, so nothing was run. "
	+ "If it is still needed, make the call again with complete arguments. Otherwise finish your answer.";

const escaped = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * The tool whose call an answer ends in as plain text, or undefined. Models mark their calls differently, so this looks
 * for what they share: the name of a tool the agent has, inside or right after a tag, with its arguments up to the end.
 * A call quoted in code is an explanation.
 */
export function unreadCall(text, names) {
	if (!names.length || !/[}\]>"']\s*$/.test(text)) return undefined;
	const name = "(" + names.map(escaped).join("|") + ")", tag = "[\\[<][^\\s\\[\\]<>]{2,30}[\\]>]";
	const forms = new RegExp([
		`${tag}\\s*${name}\\s*(?:${tag}\\s*)?\\{`, // [TAG]name[TAG]{…}, <tag>name{…}
		`\\b${name}\\[[A-Z_]{2,20}\\]\\s*\\{`, // name[TAG]{…}, its first tag lost
		`<[^\\s<>=]{0,12}(?:function|invoke|tool)(?:\\s+name)?\\s*=\\s*["']?${name}["']?\\s*>`, // <function=name>, <invoke name="name">
		`${tag}\\s*\\{\\s*"name"\\s*:\\s*"${name}"`, // <tag>{"name": "name", …}
	].join("|"), "g");
	for (const found of text.matchAll(forms)) {
		const before = text.slice(0, found.index);
		if (/[`"'\w]$/.test(before) || (before.match(/^\s*(?:```|~~~)/gm)?.length ?? 0) % 2) continue;
		return found.slice(1).find(Boolean);
	}
	return undefined;
}

/** The turn's last answer, when it called no tool: { step, text }. */
function lastAnswer(session, turn) {
	for (let seq = session.seq - 1; seq >= 0; seq--) {
		const event = session.eventAt(seq);
		if (event?.type === "turn/start") return undefined;
		if (event?.type !== "assistant/message") continue;
		const content = event.data.message?.content ?? [];
		if (event.data.turn !== turn || content.some((b) => b.type === "tool-call")) return undefined;
		return { step: event.data.step, text: content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("") };
	}
	return undefined;
}

export function registerUnreadCalls(ctx) {
	const asked = new WeakMap(); // agent → the answer it was last asked about
	ctx.inject?.(["agents", "tools"], (scope) => scope.on("agent/turn-stopping", ({ agent, turn, signal }) => {
		if (!featureEnabled("brokenCalls") || signal?.aborted || typeof agent.steer !== "function" || agent.inbox?.nextStep?.length || agent.inbox?.nextTurn?.length) return;
		const answer = lastAnswer(agent.session, turn), before = asked.get(agent);
		// Broken again right away: leave it to the user rather than going round in circles.
		if (!answer || (before?.turn === turn && answer.step <= before.step + 1)) return;
		if (!unreadCall(answer.text, scope.tools.getAll(agent).map((tool) => tool.name))) return;
		asked.set(agent, { turn, step: answer.step });
		agent.steer(createUserMessage({ source: { kind: UNREAD_CALL_SOURCE, form: "notice", summary: "Unread tool call" }, content: [{ type: "text", text: NOTICE }] }));
	}));
}
