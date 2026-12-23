import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecycleBin, RETENTION_MS, recycleBinHandler, registerRecycleBinRoute } from "../lib/recycle-bin.js";
import { JsonlSessionPersistence } from "@deepseek-ai/dsh-session-persistence-jsonl";

async function fixture(t) {
	const home = await mkdtemp(join(tmpdir(), "dsh-bin-"));
	const root = join(home, "sessions");
	await mkdir(root);
	let now = 1_800_000_000_000;
	const archived = new Set(), pinned = new Set(), live = new Map(), agents = new Map(), headers = new Map(), cache = new Map(), locks = new Set();
	const emitted = [], opened = [], disposed = [], asked = [];
	// What DSH's `workspace/session-activity` providers would report, per chat.
	const activity = new Map();
	let bin, settings = { retentionDays: 14 };
	const pathFor = header => join(root, "project", encodeURIComponent(header.id), "session.v4.jsonl");
	// A stand-in for DSH's JSONL backend: the bin only accepts that class.
	const persistence = Object.setPrototypeOf({
		name: "sessionPersistence", root, locate: header => ({ kind: "jsonl", path: pathFor(header) }),
		async create() {},
		async stat(id) { return headers.has(id) && await readFile(pathFor(headers.get(id))).then(() => ({ header: headers.get(id) })).catch(error => { if (error.code === "ENOENT") return undefined; throw error; }); },
		async list() { const rows = []; for (const [id, header] of headers) if (await this.stat(id)) rows.push({ header, formatStatus: header.legacy ? "migration-required" : "current" }); return rows; },
		async open(id, access) {
			assert.equal(this, persistence, "service receiver survives wrapping");
			if (locks.has(id)) throw new Error("Session already owned by another process");
			if (!await this.stat(id)) throw new Error("missing Session");
			locks.add(id); opened.push([id, access]);
			delete headers.get(id).legacy;
			return { flush: async () => {}, close: async () => { locks.delete(id); } };
		}
	}, JsonlSessionPersistence.prototype);
	const ctx = {
		sessionPersistence: persistence,
		sessions: { get: id => live.get(id), list: () => [...live.values()], flush: async session => { assert(live.has(session.id)); } },
		agents: {
			get: id => agents.get(id),
			async create({ sessionId }) {
				const session = { id: sessionId, header: headers.get(sessionId) };
				const agent = { id: sessionId, session, status: "idle" };
				live.set(sessionId, session); agents.set(sessionId, agent);
				return { agent, dispose: async () => { disposed.push(sessionId); live.delete(sessionId); agents.delete(sessionId); } };
			},
			async resume({ resumeSessionId }) { return this.create({ sessionId: resumeSessionId }); }
		},
		workspaceRegistry: {
			get archivedSessionIds() { return [...archived]; }, get pinnedSessionIds() { return [...pinned]; },
			async archiveSession(id, options) { assert.equal(options.stopActivity, true); archived.add(id); pinned.delete(id); },
			async unarchiveSession(id) { archived.delete(id); }, async pinSession(id) { assert(!archived.has(id)); pinned.add(id); },
			async unpinSession(id) { pinned.delete(id); }
		},
		sessionQuery: {
			async listSessions() { return (await persistence.list()).map(row => ({ ...row, live: live.has(row.header.id), persisted: true })); },
			async filterSessions() { return this.listSessions(); },
			async searchSessions() { return { items: await this.listSessions(), nextCursor: "next" }; },
			async readTitle(id) { return { title: "Chat " + id }; },
		},
		sessionController: { async list() { return { items: (await ctx.sessionQuery.listSessions()).map(row => ({ sessionId: row.header.id, cwd: "/work" })) }; } },
		storageDomain: { get: name => name === "session_projcache" ? { table: name => { assert.equal(name, "sessions"); return { delete: async id => cache.delete(id) }; } } : undefined },
		emit: (...args) => emitted.push(args), logger: { warn() {} },
		async waterfall(name, { sessionId }, fallback) {
			assert.equal(name, "workspace/session-activity"); asked.push(sessionId);
			return activity.get(sessionId) ?? fallback();
		}
	};
	for (const key of ["observeSession", "readSession", "readTitleSnapshot", "readSurface", "listEvents", "filterEvents", "traceSession", "searchEvents", "traceEvent", "readEvent"]) ctx.sessionQuery[key] = async () => ({ secret: "history" });
	const add = async (id, extra = {}) => {
		const header = { version: 4, id, cwd: "/work", createdAt: now - 1000, isSeeded: false, ...extra };
		headers.set(id, header);
		await mkdir(join(root, "project", encodeURIComponent(id)), { recursive: true });
		await writeFile(pathFor(header), "conversation " + id);
		cache.set(id, { title: "Chat " + id });
	};
	const start = async () => { bin = await new RecycleBin(ctx, { now: () => now, settings: { get: () => settings, set: async next => { settings = next; } } }).init(); return bin; };
	t.after(async () => { await bin?.close(); await rm(home, { recursive: true, force: true }); });
	return { home, root, ctx, headers, cache, archived, pinned, live, agents, locks, opened, disposed, emitted, activity, asked, add, start,
		advance: ms => { now += ms; }, get bin() { return bin; }, path: id => pathFor(headers.get(id)) };
}

test("delete hides history/search, closes its native owner, and survives restart; recover preserves bytes and pin", async t => {
	const f = await fixture(t); await f.add("a"); await f.add("b"); await f.start();
	await f.ctx.agents.create({ sessionId: "a" }); f.pinned.add("a");
	const before = await readFile(f.path("a"));
	await f.bin.delete("a");
	assert.deepEqual(f.disposed, ["a"]); assert(f.archived.has("a")); assert(!f.pinned.has("a"));
	assert.deepEqual((await f.ctx.sessionQuery.listSessions()).map(row => row.header.id), ["b"]);
	assert.deepEqual((await f.ctx.sessionQuery.searchSessions()).items.map(row => row.header.id), ["b"]);
	await assert.rejects(async () => f.ctx.agents.resume({ resumeSessionId: "a" }), /Recycle Bin/);
	await assert.rejects(async () => f.ctx.sessionQuery.readSession("a"), /Recycle Bin/);
	await assert.rejects(async () => f.ctx.workspaceRegistry.unarchiveSession("a"), /Recycle Bin/);
	const [record] = await f.bin.list(); assert.equal(record.expiresAt - record.deletedAt, RETENTION_MS);
	f.advance(1000); await f.bin.delete("a"); assert.equal((await f.bin.list())[0].deletedAt, record.deletedAt);
	await f.bin.close(); await f.start(); assert.equal((await f.bin.list()).length, 1);
	await f.bin.restore("a"); assert.deepEqual(await f.bin.list(), []);
	assert.deepEqual(await readFile(f.path("a")), before); assert(f.pinned.has("a")); assert(!f.archived.has("a"));
	assert((await f.ctx.sessionQuery.listSessions()).some(row => row.header.id === "a"));
	assert(f.emitted.some(([kind, row]) => kind === "api-session/added" && row.sessionId === "a"));
});

test("like native archive, a chat with work in progress is refused unless its work is stopped", async t => {
	const f = await fixture(t); await f.add("busy"); await f.add("quiet"); await f.start();
	f.activity.set("busy", [{ kind: "turn" }, { kind: "job", items: [{ id: "job-1", label: "npm run dev", pid: 42 }, { id: "job-2" }] }]);
	await assert.rejects(f.bin.delete("busy"), error => {
		assert.equal(error.status, 409);
		assert.deepEqual(error.details, { code: "session-active", retentionDays: 14, activity: [{ kind: "turn" }, { kind: "job", items: [{ id: "job-1", label: "npm run dev" }, { id: "job-2" }] }] });
		return true;
	});
	// A refusal changes nothing: no record, no archive, still listed.
	assert.deepEqual(await f.bin.list(), []); assert(!f.archived.has("busy"));
	assert((await f.ctx.sessionQuery.listSessions()).some(row => row.header.id === "busy"));
	assert.deepEqual((await readdir(f.bin.root)).filter(name => !name.startsWith(".")), []);
	await f.bin.delete("busy", { stopActivity: true });
	assert(f.archived.has("busy")); assert.deepEqual((await f.bin.list()).map(item => item.sessionId), ["busy"]);
	assert.deepEqual(f.asked, ["busy"], "stopping does not ask again");
	await f.bin.delete("quiet"); assert.deepEqual((await f.bin.list()).map(item => item.sessionId).sort(), ["busy", "quiet"]);
});

test("an archived chat is not asked about activity, as native archive does not ask", async t => {
	const f = await fixture(t); await f.add("shelved"); f.archived.add("shelved"); await f.start();
	f.activity.set("shelved", [{ kind: "job", items: [{ id: "stale" }] }]);
	await f.bin.delete("shelved");
	assert.deepEqual(f.asked, []); assert.deepEqual((await f.bin.list()).map(item => item.sessionId), ["shelved"]);
});

test("archived chats recover as archived; unrelated files, chats and attachments survive expiry", async t => {
	const f = await fixture(t); await f.add("old"); await f.add("keep"); f.archived.add("old"); await f.start();
	await f.bin.delete("old"); await f.bin.restore("old"); assert(f.archived.has("old"));
	await writeFile(join(f.home, "attachment.png"), "shared-image");
	await f.bin.delete("old"); f.advance(RETENTION_MS - 1); await f.bin.sweep(); assert((await f.bin.list())[0].recoverable);
	f.advance(1); await f.bin.sweep(); assert.deepEqual(await f.bin.list(), []);
	await assert.rejects(readFile(f.path("old")), { code: "ENOENT" });
	assert.equal(await readFile(f.path("keep"), "utf8"), "conversation keep");
	assert.equal(await readFile(join(f.home, "attachment.png"), "utf8"), "shared-image");
	assert(!f.cache.has("old")); assert(f.cache.has("keep")); assert(!f.archived.has("old"));
});

test("offline expiry is caught at startup; expired chats cannot be recovered", async t => {
	const f = await fixture(t); await f.add("expired"); await f.start(); await f.bin.delete("expired");
	await f.bin.close(); f.advance(RETENTION_MS + 100); await f.start();
	assert.deepEqual(await f.bin.list(), []); await assert.rejects(f.bin.restore("expired"), /no longer/);
	await assert.rejects(readFile(f.path("expired")), { code: "ENOENT" });
});

test("a foreign writer defers purge; exact deadline rejects restore, then a later sweep retries", async t => {
	const f = await fixture(t); await f.add("locked"); await f.start(); await f.bin.delete("locked");
	f.locks.add("locked"); f.advance(RETENTION_MS);
	await assert.rejects(f.bin.restore("locked"), /expired/);
	assert.equal(await readFile(f.path("locked"), "utf8"), "conversation locked");
	const [item] = await f.bin.list(); assert(!item.recoverable); assert.match(item.error, /owned/);
	f.locks.delete("locked"); await f.bin.sweep(); assert.deepEqual(await f.bin.list(), []);
});

test("legacy descendants migrate before their parent's physical log is purged", async t => {
	const f = await fixture(t); await f.add("parent"); await f.add("child", { parentSession: "parent", legacy: true });
	await f.start(); await f.bin.delete("parent"); f.advance(RETENTION_MS); await f.bin.sweep();
	assert.deepEqual(f.opened, [["child", "write"], ["parent", "write"]]);
	assert.equal(await readFile(f.path("child"), "utf8"), "conversation child");
	assert(!f.headers.get("child").legacy);
});

test("an interrupted restore finishes on next startup", async t => {
	const f = await fixture(t); await f.add("restore");
	const original = f.ctx.workspaceRegistry.unarchiveSession;
	let fail = true;
	f.ctx.workspaceRegistry.unarchiveSession = async function(id) { if (fail) throw new Error("disk offline"); return original.call(this, id); };
	await f.start(); await f.bin.delete("restore"); await assert.rejects(f.bin.restore("restore"), /disk offline/);
	await f.bin.close(); fail = false; await f.start();
	assert.deepEqual(await f.bin.list(), []); assert(!f.archived.has("restore"));
	assert.equal(await readFile(f.path("restore"), "utf8"), "conversation restore");
});

test("delegated child logs follow their conversation; independent forks survive", async t => {
	const f = await fixture(t); await f.add("root");
	await f.add("delegate", { origin: "subagent", parentSession: "root" });
	await f.add("nested", { origin: "subagent", parentSession: "delegate" });
	await f.add("fork", { parentSession: "delegate", isSeeded: true });
	await f.start(); await f.ctx.agents.create({ sessionId: "root" }); await f.ctx.agents.create({ sessionId: "delegate" });
	await f.bin.delete("root");
	assert.deepEqual((await f.ctx.sessionQuery.listSessions()).map(row => row.header.id), ["fork"]);
	await assert.rejects(async () => f.ctx.sessionQuery.readSession("nested"), /Recycle Bin/);
	await f.bin.restore("root"); assert.equal((await f.ctx.sessionQuery.listSessions()).length, 4);
	await f.bin.delete("root"); f.advance(RETENTION_MS); await f.bin.sweep();
	for (const id of ["root", "delegate", "nested"]) await assert.rejects(readFile(f.path(id)), { code: "ENOENT" });
	assert.equal(await readFile(f.path("fork"), "utf8"), "conversation fork");
});

test("interrupted quarantine cleanup resumes without resurrecting or losing another chat", async t => {
	const f = await fixture(t); await f.add("crash"); await f.add("other"); await f.start(); await f.bin.delete("crash");
	const record = f.bin.records.get("crash"); await f.bin.save({ ...record, phase: "purging" });
	await rename(join(f.root, "project", "crash"), join(f.bin.entryDir(record), "session"));
	await f.bin.close(); f.advance(RETENTION_MS); await f.start();
	assert.deepEqual(await f.bin.list(), []); assert.equal(await readFile(f.path("other"), "utf8"), "conversation other");
});

test("refuses unknown native owners, unknown/subagent chats, and symlinked artifacts", async t => {
	const f = await fixture(t); await f.add("owned"); await f.add("child", { origin: "subagent" }); await f.start();
	f.live.set("owned", { id: "owned", header: f.headers.get("owned") });
	await assert.rejects(f.bin.delete("owned"), /Restart DSH once/); assert(!f.archived.has("owned"));
	await assert.rejects(f.bin.delete("missing"), /not found/); await assert.rejects(f.bin.delete("child"), /parent conversation/);
	f.live.delete("owned"); await f.bin.delete("owned");
	await rename(join(f.root, "project"), join(f.home, "real-project")); await symlink(join(f.home, "real-project"), join(f.root, "project"));
	f.advance(RETENTION_MS); await f.bin.sweep();
	assert.equal(await readFile(f.path("owned"), "utf8"), "conversation owned"); assert.equal((await f.bin.list()).length, 1);
});

test("concurrent restore and expiry serialize, and plugin unloading restores native methods", async t => {
	const f = await fixture(t); await f.add("race"); const original = f.ctx.agents.create; await f.start();
	await Promise.all([f.bin.delete("race"), f.bin.restore("race")]); assert.deepEqual(await f.bin.list(), []);
	await f.bin.close(); assert.equal(f.ctx.agents.create, original);
});

test("a new retention applies to later deletions and never moves an existing deadline", async t => {
	const f = await fixture(t), day = RETENTION_MS / 14; for (const id of ["before", "long", "short"]) await f.add(id);
	await f.start(); await f.bin.delete("before");
	await f.bin.setRetention(90); await f.bin.delete("long"); await f.bin.setRetention(7); await f.bin.delete("short");
	for (const days of [0, 8, "30", null, undefined]) await assert.rejects(f.bin.setRetention(days), error => error.status === 400);
	const kept = async () => Object.fromEntries((await f.bin.list()).map(row => [row.sessionId, (row.expiresAt - row.deletedAt) / day]));
	assert.deepEqual(await kept(), { before: 14, long: 90, short: 7 });
	await f.bin.close(); await f.start(); assert.equal(f.bin.retentionDays, 7); assert.deepEqual(await kept(), { before: 14, long: 90, short: 7 });
	f.advance(7 * day); assert.deepEqual(await kept(), { before: 14, long: 90 });
	f.advance(7 * day); assert.deepEqual(await kept(), { long: 90 });
	f.advance(76 * day - 1); await f.bin.restore("long"); assert.deepEqual(await kept(), {});
});

test("HTTP controls sit behind DSH's sign-in and require the same-origin application header, bounded JSON, and validated actions", async t => {
	const f = await fixture(t); await f.add("http"); await f.start(); const handler = recycleBinHandler(f.bin);
	// DSH checks the signed browser session before the handler runs
	// (process-auth-native sends real requests through it).
	const routes = [];
	registerRecycleBinRoute({ effect: fn => fn(), webServer: { register: route => routes.push(route) } }, f.bin);
	assert.deepEqual(routes.map(route => [route.path, route.auth, route.kind]), [["/dsh-enhanced/recycle-bin", "required", "exact"]]);
	const request = async (method, data, headers = {}) => {
		const chunks = data === undefined ? [] : [Buffer.from(typeof data === "string" ? data : JSON.stringify(data))];
		const req = { method, headers, async *[Symbol.asyncIterator]() { yield* chunks; } };
		let status, body;
		await handler(req, { writeHead(code) { status = code; }, end(value) { body = JSON.parse(value); } });
		return { status, ...body };
	};
	const headers = { "x-dsh-enhanced": "1", "content-type": "application/json" };
	assert.equal((await request("GET")).status, 403);
	assert.equal((await request("POST", { action: "delete", sessionId: "http" }, { "content-type": "application/json" })).status, 403);
	assert.equal((await f.bin.list()).length, 0);
	assert.equal((await request("POST", { action: "delete", sessionId: "http" }, { ...headers, "sec-fetch-site": "cross-site" })).status, 403);
	assert.equal((await request("POST", "bad", headers)).status, 400);
	assert.equal((await request("POST", "a".repeat(5000), headers)).status, 413);
	assert.equal((await request("POST", { action: "delete" }, headers)).status, 400);
	assert.equal((await request("POST", { action: "wipe", sessionId: "http" }, headers)).status, 400);
	assert.equal((await request("POST", { action: "delete", sessionId: "http" }, headers)).status, 200);
	assert.equal((await request("GET", undefined, headers)).items.length, 1);
	assert.equal((await request("POST", { action: "restore", sessionId: "http" }, headers)).status, 200);
	// Work in progress: the refusal carries what native archive reports.
	f.activity.set("http", [{ kind: "subagent", items: [{ id: "a1", label: "Explorer" }] }]);
	assert.deepEqual(await request("POST", { action: "delete", sessionId: "http" }, headers),
		{ status: 409, ok: false, error: "This chat has work in progress", code: "session-active", retentionDays: 14, activity: [{ kind: "subagent", items: [{ id: "a1", label: "Explorer" }] }] });
	assert.equal((await request("POST", { action: "retention", days: 8 }, headers)).status, 400);
	assert.equal((await request("POST", { action: "retention", days: 30 }, { "content-type": "application/json" })).status, 403);
	assert.deepEqual(await request("POST", { action: "retention", days: 30 }, headers), { status: 200, ok: true, retentionDays: 30 });
	const { retentionDays, retentionChoices } = await request("GET", undefined, headers); assert.deepEqual([retentionDays, retentionChoices], [30, [7, 14, 30, 90]]);
	assert.equal((await request("POST", { action: "delete", sessionId: "http" }, headers)).retentionDays, 30);
	assert.equal((await request("POST", { action: "delete", sessionId: "http", stopActivity: "yes" }, headers)).status, 400);
	assert.equal((await f.bin.list()).length, 0);
	assert.equal((await request("POST", { action: "delete", sessionId: "http", stopActivity: true }, headers)).status, 200);
	assert.equal((await f.bin.list()).length, 1);
});

test("another session backend is refused before anything is read or written", async t => {
	const f = await fixture(t); await f.add("a");
	const { root, locate, stat, list, open } = f.ctx.sessionPersistence;
	for (const sessionPersistence of [{ name: "sessionPersistence", root, locate, stat, list, open }, undefined]) {
		assert.throws(() => new RecycleBin({ ...f.ctx, sessionPersistence }, { now: () => 0 }), /requires DSH's local JSONL session persistence/);
	}
	assert.deepEqual(f.opened, []);
});
