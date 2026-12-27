// Native-pressure host. The other native tests exercise full jobs, rollback,
// cancellation, pressure-triggered continuation and restoration across checkpoints.
import test from "node:test";
import assert from "node:assert/strict";
import { BasicCompactionEngine as Basic } from "@deepseek-ai/dsh-compaction-basic";
import Engine, { nativePressure } from "../lib/compaction.js";
import { groundedSummaryInput } from "../lib/compaction-manual.js";

test("one native pressure check and no Enhanced output clamp", () => {
	assert.equal(nativePressure, true);
	assert.equal(Engine.prototype.compactIfNeeded, Basic.prototype.compactIfNeeded);
	assert.equal(Engine.Config, Basic.Config);
	assert.equal(Engine.prototype._checkpointStream, undefined);
});

test("only a truncated checkpoint gets one additional attempt", async t => {
	const calls = [];
	let reason;
	t.mock.method(Basic.prototype, "summarize", async input => {
		calls.push(input);
		throw Object.assign(new Error("failed"), { code: reason });
	});
	const engine = Object.create(Engine.prototype);
	const input = { messages: [], inputTokens: 23 };
	const agent = { session: { seq: 0 } };
	for (const code of ["CONTEXT_WINDOW_EXCEEDED", "INVALID_REQUEST", "MAX_TOKENS"]) {
		reason = code;
		calls.length = 0;
		await assert.rejects(engine.summarize(input, agent), { code });
		assert.equal(calls.length, code === "MAX_TOKENS" ? 2 : 1);
	}
	const retry = groundedSummaryInput(input, agent.session, true);
	assert.deepEqual(calls[1].messages[0].content, retry.messages[0].content);
	assert.equal(calls[1].inputTokens, retry.inputTokens);
	assert.ok(retry.inputTokens > input.inputTokens);
	assert.match(retry.messages.at(-1).content[0].text, /shorter handoff/);
	assert.equal(input.messages.length, 0);
	calls.length = 0;
	await assert.rejects(engine.summarize(input, agent, AbortSignal.abort()));
	assert.equal(calls.length, 0);
});
