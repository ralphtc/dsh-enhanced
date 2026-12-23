import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { registerCompletion } from "../lib/completion.js";

function clientHelpers() {
	let row;
	const context = vm.createContext({ window: { __ModuleLoader__: { load: value => { row = value; } } }, console, setTimeout, clearTimeout, Promise, Math, JSON });
	vm.runInContext(readFileSync(new URL("../lib/client.js", import.meta.url), "utf8"), context);
	return row.factory(() => ({})).__testing;
}
const { completionSound: { createChime, claimSound, muteSound, watchCompletions }, createUndoStore } = clientHelpers();
const wait = ms => new Promise(done => setTimeout(done, ms));

function host() {
	const handlers = {}, agents = new Map(); let route, last;
	const ctx = { on: (name, fn) => { handlers[name] = fn; }, effect: fn => fn(), webServer: { register: row => { route = row; } },
		get: name => name === "agents" ? { get: id => agents.get(id), list: () => [...agents.values()] } : name === "subagents" ? { rootOf: child => child.root } : undefined };
	registerCompletion(ctx, { sendJson: (_res, status, body) => { last = { status, ...body }; } });
	const agent = (id, status, header = {}, root) => { const value = { status, root, session: { id, header }, inbox: { nextStep: [], nextTurn: [] } }; agents.set(id, value); return value; };
	const emit = (value, type, data = {}) => handlers["session/event"](value.session, { type, data });
	const ask = (id, headers = { "x-dsh-enhanced": "1", host: "127.0.0.1", "sec-fetch-site": "same-origin" }) => { route.handler({ method: "GET", url: "/x?session=" + id, headers, socket: {} }, {}); return last; };
	return { agent, emit, ask, handlers, route };
}

test("only a main agent whose work is really over counts as finished", () => {
	const { agent, emit, ask, route } = host();
	assert.equal(route.auth, "required"); assert.equal(ask("a", {}).status, 403);
	const main = agent("a", "running");
	emit(main, "turn/start", { turn: 1 }); assert.equal(ask("a").finished, false);
	main.status = "idle"; emit(main, "turn/end", { turn: 1, reason: { kind: "completed" } });
	assert.deepEqual({ ...ask("a") }, { status: 200, ok: true, finished: true, turn: 1, outcome: "completed", seconds: 0 });
	const child = agent("c", "running", { origin: "subagent" }, main);
	assert.equal(ask("a").finished, false, "a background subagent still works");
	child.status = "idle"; assert.equal(ask("a").finished, true, "a loaded but idle subagent does not count");
	emit(child, "turn/end", { turn: 1, reason: { kind: "completed" } }); assert.equal(ask("c").finished, false);
	main.inbox.nextTurn.push({}); assert.equal(ask("a").finished, false); main.inbox.nextTurn.length = 0;
	emit(main, "turn/end", { turn: 2, reason: { kind: "aborted" } }); assert.equal(ask("a").outcome, "stopped");
	emit(main, "turn/end", { turn: 3, reason: { kind: "error" } }); assert.equal(ask("a").outcome, "failed");
	emit(main, "turn/start", { turn: 4 }); assert.equal(ask("a").finished, false); assert.equal(ask("unknown").finished, false);
});

test("the browser plays once per finished turn, after a short settle", async () => {
	let rows = new Map([["a", { running: false }], ["b", { running: true }]]), listener; const played = [], asked = [];
	const states = { a: { finished: true, outcome: "completed", turn: 1 }, b: { finished: true, outcome: "stopped", turn: 1 } };
	const stop = watchCompletions({ getSnapshot: () => rows, subscribe: fn => { listener = fn; return () => { listener = null; }; } },
		{ settle: 20, ask: async id => { asked.push(id); return states[id]; }, play: async kind => { played.push(kind); }, claim: async () => true });
	const set = (id, running) => { rows = new Map(rows).set(id, { running }); listener(); };
	set("a", false); await wait(40); assert.deepEqual(asked, [], "a chat that was already idle is silent");
	set("a", true); set("a", false); await wait(5); set("a", true); await wait(40); assert.deepEqual(asked, [], "a goal that continues is silent");
	set("a", false); await wait(40); assert.deepEqual(played, ["completed"]);
	set("b", false); await wait(40); assert.deepEqual(asked, ["a", "b"]); assert.equal(played.length, 1, "the user's own stop is silent");
	set("a", true); states.a = { finished: false }; set("a", false); await wait(40); assert.equal(played.length, 1);
	stop(); assert.equal(listener, null);
});

test("one tab of a browser wins the sound; without storage it still plays", async () => {
	const data = new Map(), storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
	const claims = await Promise.all([claimSound("a:1", storage, 10), claimSound("a:1", storage, 10)]);
	assert.equal(claims.filter(Boolean).length, 1); assert.equal(await claimSound("a:1", storage, 1), false); assert.equal(await claimSound("a:2", storage, 1), true);
	assert.equal(await claimSound("a:1", { getItem() { throw Error("blocked"); } }, 1), true);
});

test("a window in front keeps the other tabs silent, and unwanted sounds are never claimed", async () => {
	const data = new Map(), storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
	const other = claimSound("a:1", storage, 60); muteSound("a:1", storage); assert.equal(await other, false);
	let rows = new Map([["a", { running: true }]]), listener; const seen = [], claimed = [];
	watchCompletions({ getSnapshot: () => rows, subscribe: fn => { listener = fn; return () => {}; } }, { settle: 5, ask: async () => ({ finished: true, outcome: "completed", turn: 4, seconds: 3 }),
		wants: (state, turn) => { seen.push([state.seconds, turn]); return false; }, claim: async id => { claimed.push(id); return true; }, play: async () => { claimed.push("played"); } });
	rows = new Map([["a", { running: false }]]); listener(); await wait(20);
	assert.deepEqual(seen, [[3, "a:4"]]); assert.deepEqual(claimed, []);
});

test("work time covers turns that follow at once", async t => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const { agent, emit, ask } = host(), main = agent("a", "idle"), end = { turn: 1, reason: { kind: "completed" } };
	emit(main, "turn/start"); t.mock.timers.tick(20_000); emit(main, "turn/end", end); t.mock.timers.tick(500); emit(main, "turn/start"); t.mock.timers.tick(10_000); emit(main, "turn/end", end);
	assert.equal(ask("a").seconds, 31); t.mock.timers.tick(60_000); emit(main, "turn/start"); t.mock.timers.tick(5000); emit(main, "turn/end", end); assert.equal(ask("a").seconds, 5);
});

test("the tone follows the chosen volume and stays silent without audio", async () => {
	const peaks = [], tones = [];
	class Audio { state = "suspended"; currentTime = 0; destination = {}; async resume() { this.state = "running"; } async suspend() { this.state = "suspended"; }
		createOscillator() { const tone = { frequency: {}, connect: next => next, start() { tones.push(tone.frequency.value); }, stop() {} }; return tone; }
		createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime: value => peaks.push(value), exponentialRampToValueAtTime() {} }, connect: next => next }; } }
	const chime = createChime(Audio);
	assert.equal(await chime.play("completed", "quiet"), true); assert.equal(await chime.play("failed", "loud"), true);
	assert.ok(tones[0] < tones[1] && tones[2] > tones[3], "rising when done, falling when failed"); assert.ok(peaks[0] < peaks[2]);
	const before = tones.length; await chime.play("completed", "normal", "bell"); await chime.play("completed", "normal", "soft"); assert.equal(new Set(tones.slice(before)).size, tones.length - before); assert.ok(tones.length - before >= 4);
	chime.close(); assert.equal(await createChime(null).play("completed", "normal"), false);
	assert.equal(await createChime(class { constructor() { throw Error("no device"); } }).play("completed", "normal"), false);
});

test("undo records load once per newly closed turn", async () => {
	let calls = 0; const store = createUndoStore(async () => { calls++; return { turns: [{ turn: 1, files: [] }] }; }, 5);
	for (const turn of [3, 1, 2]) store.seen("s", turn);
	await wait(20); assert.equal(calls, 1); assert.equal(store.get("s", 1).turn, 1); assert.equal(store.get("s", 2), undefined);
	store.seen("s", 2); await wait(15); assert.equal(calls, 1); store.seen("s", 4); await wait(15); assert.equal(calls, 2);
	store.replace("s", { turn: 1, files: [], changed: true }); assert.equal(store.get("s", 1).changed, true);
});
