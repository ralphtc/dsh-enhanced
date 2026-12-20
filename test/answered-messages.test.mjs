import assert from "node:assert/strict";
import { answeredMidTurn, composeAnswered, registerAnsweredMessages, ANSWERED_SOURCE } from "../lib/answered-messages.js";
import { messageCounts, composeUserWords } from "../lib/user-words.js";
import { groundedSummaryInput, MESSAGE_COUNTS_SOURCE } from "../lib/compaction-manual.js";

const user = (text, extra = {}) => ({ type: "user/message", data: { source: { kind: "user", clientTimeZone: "Asia/Singapore", ...extra }, content: [{ type: "text", text }] } });
const said = (text) => ({ type: "assistant/message", data: { message: { role: "assistant", content: [{ type: "thinking", thinking: "..." }, ...(text ? [{ type: "text", text }] : [])] } } });
const step = (n) => ({ type: "step/start", data: { step: n } });
const session = (list, visible) => {
	const events = list.map((e, seq) => ({ ...e, seq, time: Date.UTC(2026, 10, 3, 18, 4, seq) }));
	return { seq: events.length, eventAt: (s) => events[s], surface: { nodes: visible ?? events.map((e) => e.seq) } };
};
const turn = { type: "turn/start", data: { turn: 1 } };

// A turn's own request is not a side message, also in the order DSH records it (the first step before it).
assert.equal(answeredMidTurn(session([turn, user("Update all three labels"), step(1), said("On it."), step(2)])), undefined);
assert.equal(answeredMidTurn(session([turn, step(1), user("Change both labels. What comes next?"), said("Starting the next one."), step(2)])), undefined);
// Sent mid-turn, not replied to yet (only tool steps since): nothing to say.
assert.equal(answeredMidTurn(session([turn, user("Apply"), step(1), said(""), user("Why choose blue?"), step(2), said("")])), undefined);
// Replied to: the note names the message, its time in the user's zone, and what it is not.
const answered = session([turn, user("Apply"), step(1), said("Starting."), step(2), user("Why choose blue?"), step(3), said("It matches the heading."), step(4)]);
assert.equal(answeredMidTurn(answered).seq, 5);
const note = composeAnswered(answered);
assert.equal(note.source.kind, ANSWERED_SOURCE);
assert.equal(note.source.through, 5);
const text = note.content[0].text;
assert.match(text, /^Note from the harness, not from the user: the user's message "Why choose blue\?" \(sent at 02:04 GMT\+8, while you were working\) arrived once, and you have replied to it\./);
assert.match(text, /do not answer it again/);
assert.match(text, /What it asks or sets still holds/);
assert.match(text, /time samples, repeated-call warnings, browser results\) come from the harness/);
console.log("PASS an answered mid-turn message gets one note; a turn's request and an unanswered message get none");

// Once the note is in view it is not repeated; a summarised message needs none; a new turn starts over.
const withNote = session([turn, user("Apply"), step(1), said("x"), user("Why?"), step(2), said("Because."), { type: "user/message", data: { source: { kind: ANSWERED_SOURCE, through: 4 }, content: [{ type: "text", text: "Note" }] } }, step(3)]);
assert.equal(composeAnswered(withNote), undefined);
const summarised = session([turn, user("Apply"), step(1), said("x"), user("Why?"), step(2), said("Because."), step(3)], [6, 7]);
assert.equal(composeAnswered(summarised), undefined);
assert.equal(answeredMidTurn(session([turn, user("Apply"), step(1), user("Why?"), step(2), said("Because."), turn, user("Next"), step(1)])), undefined);
// Harness notes in the user's place are not the user's message.
assert.equal(answeredMidTurn(session([turn, user("Apply"), step(1), said("x"), { type: "user/message", data: { source: { kind: "runtime-context" }, content: [{ type: "text", text: "Time sampled" }] } }, step(2), said("y")])), undefined);
console.log("PASS the note is not repeated while in view, skipped once its message is summarised, and only for the user's own words");

// The log's count of the user's messages: in the summary request and the restored words.
const counted = session([turn, user("Apply"), step(1), said("x"), user("Why blue?"), step(2), said("y"), user("Yes"), step(3), said("z"), user("yes ")]);
assert.equal(messageCounts(counted), "Counted from the session log: the user has sent 4 messages. No exact text repeats.", "a change in case can be a correction");
assert.equal(messageCounts(session([turn, user("Apply"), step(1), said("x"), user("Apply")])), "Counted from the session log: the user has sent 2 messages. Distinct texts repeated: 1. Additional occurrences: 1.");
assert.equal(messageCounts(session([turn])), "");
const input = { messages: [{ role: "user", content: [{ type: "text", text: "earlier" }] }], tools: [] };
const grounded = groundedSummaryInput(input, counted);
assert.equal(grounded.messages.length, 2);
assert.equal(grounded.messages[1].source.kind, MESSAGE_COUNTS_SOURCE);
assert.match(grounded.messages[1].content[0].text, /^Note from the harness, not from the user, for the checkpoint: Counted from the session log/);
assert.equal(groundedSummaryInput(input, session([turn])), input, "nothing to count: the request is unchanged");
const restored = composeUserWords({ ...session([turn, user("Apply"), step(1), said("x"), user("Why blue?")]), surface: { nodes: [] } });
assert.match(restored.content[0].text, /- \[2026-11-03 18:04 UTC\] Why blue\?\n\nCounted from the session log: the user has sent 2 messages/);
console.log("PASS the summary request and the restored words carry the log's count of the user's messages");

// The pre-step seam (with the note turned on): placed after the step's existing messages, once.
let handler;
registerAnsweredMessages({ inject: (_, fn) => fn({ on: (name, h) => { assert.equal(name, "agent/pre-step"); handler = h; } }) }, "full");
const existing = [{ role: "user", source: { kind: "user" } }];
const extra = { role: "user", source: { kind: "runtime-context" } };
let decision = await handler({ agent: { session: answered }, messages: existing, step: 4 }, async () => ({ kind: "continue", messages: [...existing, extra] }));
assert.deepEqual(decision.messages.map((m) => m.source.kind), ["user", ANSWERED_SOURCE, "runtime-context"]);
decision = await handler({ agent: { session: answered }, messages: existing, step: 4 }, async () => ({ kind: "continue", messages: [...existing, decision.messages[1]] }));
assert.equal(decision.messages.filter((m) => m.source?.kind === ANSWERED_SOURCE).length, 1);
assert.equal((await handler({ agent: { session: answered }, messages: [], step: 4 }, async () => ({ kind: "reject" }))).kind, "reject");
console.log("PASS the note goes in through the pre-step seam once, after the step's own messages");

// Only explicitly configured profiles add a note.
{
	const { answeredMode } = await import("../lib/answered-messages.js");
	assert.deepEqual([answeredMode(undefined), answeredMode("full"), answeredMode(true), answeredMode("facts"), answeredMode(false), answeredMode("off")], ["off", "full", "full", "facts", "off", "off"], "off unless the profile row asks for it");
	const facts = composeAnswered(answered, "facts").content[0].text;
	assert.equal(facts, "<system-reminder>\nThe user's message \"Why choose blue?\" was sent once, at 02:04 GMT+8, while you were working; your reply to it is above. The user has sent nothing since. Messages after it in the user's place come from the harness.\n</system-reminder>");
	assert.doesNotMatch(facts, /do not|carry on|should/i, "facts only: nothing tells the model what to do");
	assert.equal(composeAnswered(answered, "off"), undefined);
	let registered = 0;
	registerAnsweredMessages({ inject: () => { registered++; } }, false);
	registerAnsweredMessages({ inject: () => { registered++; } });
	assert.equal(registered, 0, "off (also by default): no pre-step listener at all");
	console.log("PASS answeredNote is off by default, and chooses the full note or facts only when asked");
}

// A live preference can turn reminders off without unregistering the listener.
{
	let mode;
	let run;
	registerAnsweredMessages({ inject: (_, fn) => fn({ on: (_, h) => { run = h; } }) }, () => mode);
	const payload = { agent: { session: answered }, messages: existing, step: 4 };
	const enter = { kind: "enter", messages: [...existing, extra] };
	const reject = { kind: "reject" };
	for (mode of [undefined, false, "off", "facts", "full", true, "off"]) {
		let calls = 0;
		const result = await run(payload, async () => { calls++; return enter; });
		assert.equal(calls, 1);
		assert.equal(await run(payload, async () => reject), reject);
		if (mode === undefined || mode === false || mode === "off") {
			assert.equal(result, enter, "disabled reminders must preserve the entire step decision");
		} else {
			assert.equal(result.kind, "enter");
			assert.deepEqual(result.messages.map(m => m.source.kind), ["user", ANSWERED_SOURCE, "runtime-context"]);
			assert.equal(enter.messages.length, 2);
		}
	}
	console.log("PASS changing reminder modes preserves accepted and rejected step decisions");
}
