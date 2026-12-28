// The options under Settings → General → Agent work reach the features they belong to.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bindUiPreferences, joinFeatureRecords } from "../lib/ui-preferences.js";
import { SessionChecks, formatErrors, runCheck } from "../lib/project-checks.js";
import { TurnRecorder, UndoStore, capture, registerTurnUndo } from "../lib/turn-undo.js";
import { limitDiff, reviewMessage, reviewPrompt, reviewScope } from "../lib/review.js";

let values = {};
const release = bindUiPreferences({ read: () => ({ hideDeepseekLogin: false }), write: async () => {}, readFeatures: () => values, writeFeatures: async next => { values = next; } });
test.after(release);
const folder = t => { const path = mkdtempSync(join(tmpdir(), "dshe-work-")); t.after(() => rmSync(path, { recursive: true, force: true })); return path; };

test("checks follow the chosen kinds, amount and time limit", async t => {
	const root = folder(t), put = (path, text) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); };
	put("tsconfig.json", "{}"); put("eslint.config.js", ""); put("a.ts", "new"); put("node_modules/typescript/bin/tsc", ""); put("node_modules/eslint/bin/eslint.js", "");
	const run = async wanted => {
		values = wanted; const ran = new Set();
		const checks = new SessionChecks(async check => { ran.add(check.label); return []; }, root); t.after(() => checks.dispose());
		await checks.beforeEdit([join(root, "a.ts")]); checks.edited([{ path: join(root, "a.ts"), before: "old", after: "new" }]); await checks.check();
		return [...ran].sort();
	};
	assert.deepEqual(await run({}), ["eslint", "tsc"]); assert.deepEqual(await run({ checkLint: false }), ["tsc"]); assert.deepEqual(await run({ checkTypes: false }), ["eslint"]);
	const errors = Array.from({ length: 30 }, (_, i) => ({ path: "a.ts", rule: "r", message: "m" + i, line: i + 1 })), show = () => formatErrors([{ check: { root, label: "tsc" }, errors }], { cwd: root, heading: n => n + "" });
	values = { checkShown: 5 }; assert.match(show(), /and 25 more/); values = { checkShown: 50 }; assert.doesNotMatch(show(), /more/);
	values = { checkSeconds: 180 }; let limit;
	await runCheck({ shell: { resolve: value => { limit = value.timeoutMs; return value; }, execute: async () => ({ result: async () => ({ exitCode: 0, stdout: { text: "" }, stderr: { text: "" } }) }) } }, {}, { label: "tsc", root, commands: ["x"], parse: () => [] });
	assert.equal(limit, 180_000);
});

test("undo keeps files up to the chosen size, and deleting waits for running turns", async t => {
	const base = folder(t), work = join(base, "work"); mkdirSync(work); writeFileSync(join(work, "big.bin"), Buffer.alloc(9 * 1024 * 1024));
	const store = new UndoStore(join(base, "direct"));
	values = { undoFileSize: 8 }; assert.deepEqual(await capture(store, join(work, "big.bin")), { lost: "large" });
	values = {}; assert.equal((await capture(store, join(work, "big.bin"))).size, 9 * 1024 * 1024);
	const recorder = new TurnRecorder(store, "s", work); await recorder.begin(1); recorder.use(); await recorder.touch(join(work, "a")); writeFileSync(join(work, "a"), "x"); await recorder.end(1);
	assert.equal(store.usage().turns, 1); assert.ok(store.usage().bytes > 9 * 1024 * 1024); store.clear(); assert.deepEqual(store.usage(), { bytes: 0, turns: 0 }); assert.equal(store.load("s", 1), null);

	const on = {}; let route, last; const session = { id: "s", header: { cwd: work } };
	registerTurnUndo({ on: (name, fn) => { on[name] = fn; }, effect: fn => fn(), webServer: { register: row => { route = row; } } }, { root: join(base, "store"), sendJson: (_res, status, body) => { last = { status, ...body }; }, readBody: async req => Buffer.from(req.body) });
	const call = async (method, url, body) => { await route.handler({ method, url, body: JSON.stringify(body), socket: {}, headers: { host: "127.0.0.1", "x-dsh-enhanced": "1", "sec-fetch-site": "same-origin", "content-type": "application/json" } }, {}); return last; };
	on["session/event"](session, { type: "turn/start", data: { turn: 1 } });
	assert.equal((await call("POST", "/x", { action: "clear" })).status, 409);
	on["session/event"](session, { type: "turn/end", data: { turn: 1 } }); await new Promise(done => setTimeout(done, 150));
	assert.deepEqual(await call("POST", "/x", { action: "clear" }), { status: 200, ok: true, bytes: 0, turns: 0 }); assert.equal((await call("GET", "/x?usage=1")).turns, 0);
});

test("reviews follow the chosen findings, size, instructions and next step", () => {
	const scope = { title: "x", diff: "diff --git a/a b/a\n" + "+y\n".repeat(20_000), untracked: [] };
	const plain = reviewPrompt(scope, "", false), tuned = reviewPrompt(scope, "", false, { reviewDiff: "large", reviewSeverity: "high", reviewInstructions: " Check tests " });
	assert.match(plain, /too long/); assert.doesNotMatch(plain, /only findings|standing/); assert.doesNotMatch(tuned, /too long/); assert.match(tuned, /only findings of high/); assert.match(tuned, /every review:\nCheck tests\n/);
	const done = { stopReason: "completed", output: [{ type: "text", text: "1. bug" }] };
	assert.match(reviewMessage("x", done), /Do not change any files/); assert.match(reviewMessage("x", done, "fix"), /fix those that hold/);
	assert.match(reviewMessage("x", { ...done, stopReason: "error" }, "fix"), /Do not change any files/, "a partial review never starts fixes"); assert.equal(limitDiff("x").omitted.length, 0);
});

test("a change writes only the record it belongs to", async () => {
	const record = value => ({ writes: 0, get: () => value, async set(next) { value = next; this.writes++; } }), general = record({ chatSidebar: false }), work = record({});
	const joined = joinFeatureRecords(general, work); await joined.writeFeatures({ ...joined.readFeatures(), undoDays: 3 });
	assert.deepEqual([general.writes, work.writes, joined.readFeatures()], [0, 1, { chatSidebar: false, undoDays: 3 }]);
});

test("review distinguishes failed Git reads from clean and unborn repositories", async () => {
	const repo = (fail, { unborn = false, clean = false } = {}) => async command => {
		if (fail?.test(command)) return null;
		if (command.endsWith("--is-inside-work-tree")) return "true";
		if (command.endsWith("--quiet HEAD")) return unborn ? null : "abc123";
		if (command.includes("status --porcelain")) return "# branch.oid " + (unborn ? "(initial)" : "abc123");
		if (command.includes("ls-files")) return clean ? "" : "new file.txt\n";
		if (command.includes("symbolic-ref")) return null;
		if (command.includes("rev-parse --verify")) return command.endsWith("'main'") ? "abc111" : null;
		if (command.includes("merge-base")) return "abc111";
		if (command.includes(" show ")) return "commit abc123";
		if (command.includes(" diff ")) return clean ? "" : command.endsWith("--cached --") ? "staged" : "modified";
		assert.fail(command);
	};
	assert.equal((await reviewScope(repo(), "changes")).diff, "modified");
	assert.equal((await reviewScope(repo(null, { unborn:true }), "changes")).diff, "staged");
	assert.match((await reviewScope(repo(null, { clean:true }), "changes")).empty, /no uncommitted/i);
	assert.equal((await reviewScope(repo(null, { clean:true }))).title, "the last commit");
	for (const [mode, fail] of [
		["changes", / diff /], ["changes", /ls-files/], ["changes", /--quiet HEAD/],
		["branch", /merge-base/], ["branch", / diff /], ["commit", / show /],
		[undefined, / diff /], [undefined, /ls-files/]
	]) await assert.rejects(reviewScope(repo(fail), mode), /Git could not/);
	await assert.rejects(reviewScope(repo(/--cached/, { unborn:true }), "changes"), /working changes/);
	await assert.rejects(reviewScope(repo(/--quiet 'main'/), "branch"), /comparison branch/);
});
