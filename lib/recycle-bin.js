// This adapter keeps durable tombstones, uses native archive/stop semantics,
// and removes an expired JSONL directory only under its backend write lease.
import { mkdir, readdir, readFile, open, rename, rm, lstat, realpath } from "node:fs/promises";
import { dirname, join, relative, resolve, sep, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { defineDomain } from "@deepseek-ai/dsh-storage-domain";
import { z } from "zod";
import { authorizeControl } from "./process-controls.js";
import { JsonlSessionPersistence } from "@deepseek-ai/dsh-session-persistence-jsonl";

const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_DAYS = Object.freeze([7, 14, 30, 90]), DEFAULT_RETENTION_DAYS = 14;
export const RETENTION_MS = DEFAULT_RETENTION_DAYS * DAY_MS;
// Its own record: an older build can still read the other settings.
export const recycleBinDomain = defineDomain({
	name: "dsh_enhanced_recycle_bin", version: 1,
	global: { schema: z.object({ retentionDays: z.union(RETENTION_DAYS.map(days => z.literal(days))) }).strict(), initial: Object.freeze({ retentionDays: DEFAULT_RETENTION_DAYS }) }, tables: {}
});
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const phases = new Set(["deleting", "deleted", "restoring", "purging"]);
export class RecycleBinError extends Error {
	constructor(message, status = 409, details) { super(message); this.status = status; if (details) this.details = details; }
}
/** Native activity entries, reduced to what the browser dialog shows. */
function plainActivity(activity) {
	return activity.map(entry => ({
		kind: String(entry.kind),
		...(Array.isArray(entry.items) ? { items: entry.items.map(item => ({ id: String(item.id), ...(typeof item.label === "string" ? { label: item.label } : {}) })) } : {})
	}));
}
async function exists(path) {
	try { return await lstat(path); } catch (error) { if (error.code === "ENOENT") return undefined; throw error; }
}
async function syncDirectory(path) {
	const fd = await open(path, "r");
	try { await fd.sync(); } finally { await fd.close(); }
}
async function atomicJson(path, value) {
	const tmp = path + "." + randomUUID() + ".tmp";
	const fd = await open(tmp, "wx", 0o600);
	try { await fd.writeFile(JSON.stringify(value)); await fd.sync(); }
	finally { await fd.close(); }
	try { await rename(tmp, path); await syncDirectory(dirname(path)); }
	finally { await rm(tmp, { force: true }); }
}
function patchMethod(target, key, decorate, cleanup) {
	const descriptor = Object.getOwnPropertyDescriptor(target, key);
	const original = target[key];
	if (typeof original !== "function") throw new Error("Unsupported DSH service method: " + key);
	const wrapped = decorate(original);
	Object.defineProperty(target, key, { configurable: true, writable: true, value: wrapped });
	cleanup.push(() => {
		if (Object.getOwnPropertyDescriptor(target, key)?.value !== wrapped) return;
		if (descriptor) Object.defineProperty(target, key, descriptor);
		else delete target[key];
	});
}

export class RecycleBin {
	constructor(ctx, { now = Date.now, settings, ownFolder } = {}) {
		this.settings = settings; // { get, set } for { retentionDays }
		this.ownFolder = ownFolder; // (header) => the folder that belongs to this chat alone | undefined
		this.ctx = ctx;
		this.now = now;
		this.records = new Map();
		this.hiddenIds = new Set();
		this.handles = new Map();
		this.admissions = new Map();
		this.cleanup = [];
		this.tail = Promise.resolve();
		this.closed = false;
		const persistence = ctx.sessionPersistence;
		// Fail closed on a different backend rather than guessing its file layout.
		if (!(persistence instanceof JsonlSessionPersistence) || typeof persistence.root !== "string" || typeof persistence.locate !== "function") {
			throw new Error("Recycle Bin requires DSH's local JSONL session persistence");
		}
		this.sessionRoot = resolve(persistence.root);
		this.root = join(dirname(this.sessionRoot), "dsh-enhanced", "recycle-bin");
		this.rawOpen = persistence.open.bind(persistence);
		this.rawList = persistence.list.bind(persistence);
		this.unarchive = ctx.workspaceRegistry.unarchiveSession.bind(ctx.workspaceRegistry);
	}
	get retentionDays() { return this.settings?.get().retentionDays ?? DEFAULT_RETENTION_DAYS; }
	/** Applies to chats deleted from now on: every chat in the bin keeps the deadline it was given. */
	setRetention(days) {
		return this.serialize(async () => {
			if (!RETENTION_DAYS.includes(days)) throw new RecycleBinError("Keep deleted chats for " + RETENTION_DAYS.join(", ") + " days", 400);
			if (!this.settings) throw new RecycleBinError("Recycle Bin settings are unavailable", 503);
			await this.settings.set(Object.freeze({ retentionDays: days }));
		});
	}
	async init() {
		await mkdir(this.root, { recursive: true, mode: 0o700 });
		if (await realpath(this.root) !== this.root) throw new Error("Recycle Bin directory must not contain symlinks");
		for (const entry of await readdir(this.root, { withFileTypes: true })) {
			if (!UUID.test(entry.name)) continue;
			if (!entry.isDirectory()) throw new Error("Invalid Recycle Bin entry " + entry.name);
			const record = JSON.parse(await readFile(join(this.root, entry.name, "record.json"), "utf8"));
			this.validate(record, entry.name);
			if (this.records.has(record.id)) throw new Error("Duplicate Recycle Bin session " + record.id);
			this.records.set(record.id, record);
		}
		this.updateHiddenIds();
		this.installGuards();
		await this.sweep();
		return this;
	}
	validate(record, binId) {
		if (record?.version !== 1 || record.binId !== binId || typeof record.id !== "string" || !record.id || record.header?.id !== record.id ||
			!Number.isSafeInteger(record.deletedAt) || record.deletedAt < 0 || !RETENTION_DAYS.some(days => record.expiresAt === record.deletedAt + days * DAY_MS) ||
			!phases.has(record.phase) || typeof record.title !== "string" || typeof record.wasArchived !== "boolean" || typeof record.wasPinned !== "boolean") {
			throw new Error("Invalid Recycle Bin metadata " + binId + "; preserved for repair");
		}
		this.sessionDir(record.header);
		if (record.descendants !== undefined && (!Array.isArray(record.descendants) || record.descendants.some(header => header.origin !== "subagent" || typeof header.id !== "string"))) throw new Error("Invalid Recycle Bin descendants");
		for (const header of record.descendants ?? []) this.sessionDir(header);
	}
	memberHeaders(record) { return [record.header, ...(record.descendants ?? [])]; }
	updateHiddenIds() { this.hiddenIds = new Set([...this.records.values()].flatMap(record => this.memberHeaders(record).map(header => header.id))); }
	sessionDir(header) {
		const location = this.ctx.sessionPersistence.locate(header);
		if (location?.kind !== "jsonl" || !/^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/.test(basename(location.path))) throw new Error("Unsupported Session artifact location");
		const dir = dirname(resolve(location.path));
		const parts = relative(this.sessionRoot, dir).split(sep);
		if (parts.length !== 2 || parts.some(part => !part || part === "." || part === "..")) throw new Error("Session artifact is outside its storage root");
		return dir;
	}
	async safeDirectory(path) {
		const info = await exists(path);
		if (!info) return false;
		if (!info.isDirectory() || info.isSymbolicLink() || await realpath(path) !== path) throw new Error("Refusing an unexpected or symlinked Session directory");
		return true;
	}
	entryDir(record) { return join(this.root, record.binId); }
	async save(record) {
		await mkdir(this.entryDir(record), { recursive: true, mode: 0o700 });
		await atomicJson(join(this.entryDir(record), "record.json"), record);
		await syncDirectory(this.root);
		this.records.set(record.id, record);
		this.updateHiddenIds();
	}
	async forget(record) {
		await rm(this.entryDir(record), { recursive: true });
		await syncDirectory(this.root);
		this.records.delete(record.id);
		this.updateHiddenIds();
	}
	serialize(operation) {
		if (this.closed) return Promise.reject(new RecycleBinError("Recycle Bin is reloading; try again", 503));
		const result = this.tail.then(operation);
		this.tail = result.catch(() => {});
		return result;
	}
	assertAvailable(id) {
		if (this.hiddenIds.has(id)) throw new RecycleBinError("This chat is in the Recycle Bin. Recover it in Settings before opening it.", 410);
	}
	installGuards() {
		const bin = this;
		const wrap = (target, key, decorator) => patchMethod(target, key, decorator, this.cleanup);
		// Preserve each call's Cordis service receiver/carrier. Handles retain their
		// native owner too; its disposer is idempotent when that owner later unloads.
		for (const method of ["create", "resume"]) wrap(this.ctx.agents, method, original => function(options, ...args) {
			const id = options?.sessionId ?? options?.resumeSessionId;
			bin.assertAvailable(id);
			const parentId = options?.parentAgent?.id;
			bin.assertAvailable(parentId);
			const task = (async () => {
				const handle = await original.call(this, options, ...args);
				if (bin.hiddenIds.has(handle.agent.id) || bin.hiddenIds.has(parentId)) { await handle.dispose(); bin.assertAvailable(parentId); bin.assertAvailable(handle.agent.id); }
				bin.handles.set(handle.agent.id, handle);
				return handle;
			})();
			const pending = bin.admissions.get(id) ?? new Set();
			pending.add(task); bin.admissions.set(id, pending);
			const settled = () => { pending.delete(task); if (!pending.size) bin.admissions.delete(id); };
			task.then(settled, settled);
			return task;
		});
		wrap(this.ctx.sessionPersistence, "open", original => function(id, access, ...args) {
			if (access === "write") bin.assertAvailable(id);
			return original.call(this, id, access, ...args);
		});
		wrap(this.ctx.sessionPersistence, "create", original => function(header, ...args) {
			bin.assertAvailable(header.id); return original.call(this, header, ...args);
		});
		wrap(this.ctx.workspaceRegistry, "unarchiveSession", original => function(id, ...args) {
			bin.assertAvailable(id); return original.call(this, id, ...args);
		});
		for (const method of ["listSessions", "filterSessions"]) wrap(this.ctx.sessionQuery, method, original => async function(...args) {
			return (await original.apply(this, args)).filter(row => !bin.hiddenIds.has(row.header.id));
		});
		wrap(this.ctx.sessionQuery, "searchSessions", original => async function(...args) {
			const page = await original.apply(this, args);
			return { ...page, items: page.items.filter(row => !bin.hiddenIds.has(row.header.id)) };
		});
		for (const method of ["observeSession", "readSession", "readTitle", "readTitleSnapshot", "readSurface", "listEvents", "filterEvents", "traceSession", "searchEvents", "traceEvent", "readEvent"]) {
			wrap(this.ctx.sessionQuery, method, original => function(id, ...args) {
				bin.assertAvailable(typeof id === "string" ? id : id?.sessionId);
				return original.call(this, id, ...args);
			});
		}
	}
	list() {
		return this.serialize(async () => {
			await this.sweepEntries();
			return [...this.records.values()].sort((a, b) => b.deletedAt - a.deletedAt).map(record => ({
				sessionId: record.id, title: record.title, deletedAt: record.deletedAt,
				expiresAt: record.expiresAt, recoverable: this.now() < record.expiresAt && record.phase !== "purging",
				...(record.error ? { error: record.error } : {})
			}));
		});
	}
	/**
	 * The work native archive would refuse over: the same
	 * `workspace/session-activity` waterfall, asked once. An archived chat is
	 * not asked, as native archive does not ask (its work was stopped then).
	 */
	async activityOf(id) {
		if (this.ctx.workspaceRegistry.archivedSessionIds.includes(id)) return [];
		return plainActivity(await this.ctx.waterfall("workspace/session-activity", { sessionId: id }, () => Promise.resolve([])));
	}
	/**
	 * Move a chat to the bin. Like native archive, a chat with work in progress
	 * is refused (409, code "session-active", with the activity) unless
	 * `stopActivity` is set; then that work is stopped through archive.
	 */
	delete(id, { stopActivity = false } = {}) {
		return this.serialize(async () => {
			if (this.records.has(id)) return; // Retry must not extend the deadline.
			const live = this.ctx.sessions.get(id);
			if (live && (!this.handles.has(id) || this.handles.get(id).agent !== this.ctx.agents.get(id))) {
				throw new RecycleBinError("Restart DSH once before deleting a chat opened before this plugin loaded. The chat has not been changed.");
			}
			const header = live?.header ?? (await this.ctx.sessionPersistence.stat(id))?.header;
			if (!header) throw new RecycleBinError("Chat not found", 404);
			if (header.origin === "subagent") throw new RecycleBinError("Delete the parent conversation instead of a delegated agent's chat.");
			if (!stopActivity) {
				const activity = await this.activityOf(id);
				if (activity.length) throw new RecycleBinError("This chat has work in progress", 409, { code: "session-active", activity, retentionDays: this.retentionDays });
			}
			const title = await this.ctx.sessionQuery.readTitle(id);
			const deletedAt = this.now();
			const record = { version: 1, binId: randomUUID(), id, header, title: title?.title || "Untitled chat", deletedAt,
				expiresAt: deletedAt + this.retentionDays * DAY_MS, phase: "deleting",
				wasArchived: this.ctx.workspaceRegistry.archivedSessionIds.includes(id), wasPinned: this.ctx.workspaceRegistry.pinnedSessionIds.includes(id), descendants: await this.descendantsOf(id) };
			this.sessionDir(header);
			await this.save(record); // Intent reaches disk before any visibility/lifecycle change.
			try { await this.finishDelete(record); }
			catch (error) {
				await this.save({ ...record, error: error.message });
				throw new RecycleBinError("Deletion is pending safely in the Recycle Bin: " + error.message);
			}
		});
	}
	async finishDelete(record) {
		await this.ctx.workspaceRegistry.archiveSession(record.id, { stopActivity: true });
		await Promise.allSettled([...(this.admissions.get(record.id) ?? [])]);
		const handle = this.handles.get(record.id);
		const live = this.ctx.agents.get(record.id);
		if (live && handle?.agent !== live) throw new Error("Chat still has an owner; restart DSH to complete deletion");
		if (handle && handle.agent === live) {
			await this.ctx.sessions.flush(handle.agent.session);
			await handle.dispose();
			this.handles.delete(record.id);
		}
		// Catch children that completed publication while the root was stopping.
		const children = new Map((record.descendants ?? []).map(header => [header.id, header]));
		for (const header of await this.descendantsOf(record.id)) children.set(header.id, header);
		record = { ...record, descendants: [...children.values()] };
		await this.save(record);
		for (const header of this.memberHeaders(record)) {
			const child = this.ctx.agents.get(header.id), owned = this.handles.get(header.id);
			if (child && owned?.agent === child) { await this.ctx.sessions.flush(child.session); await owned.dispose(); this.handles.delete(header.id); }
			if (this.ctx.sessions.get(header.id)) throw new Error("Chat is still attached; cleanup will retry");
		}
		await this.save({ ...record, phase: "deleted", error: undefined });
		for (const header of this.memberHeaders(record)) this.ctx.emit("api-session/removed", header.id);
	}
	async descendantsOf(id) {
		const headers = new Map((await this.rawList()).map(row => [row.header.id, row.header]));
		for (const session of this.ctx.sessions.list()) headers.set(session.id, session.header);
		const family = new Set([id]), children = [];
		let changed = true;
		while (changed) {
			changed = false;
			for (const header of headers.values()) if (header.origin === "subagent" && family.has(header.parentSession) && !family.has(header.id)) {
				family.add(header.id); children.push(header); changed = true;
			}
		}
		return children;
	}
	restore(id) {
		return this.serialize(async () => {
			const record = this.records.get(id);
			if (!record) throw new RecycleBinError("Chat is no longer in the Recycle Bin", 404);
			if (this.now() >= record.expiresAt || record.phase === "purging") {
				try { await this.purge(record); } catch { /* Sweep retries; expired chats never become recoverable again. */ }
				throw new RecycleBinError("This chat's recovery period has expired", 410);
			}
			await this.finishRestore({ ...record, phase: "restoring", error: undefined });
		});
	}
	async finishRestore(record) {
		await this.save(record);
		if (!await this.ctx.sessionPersistence.stat(record.id)) throw new Error("The stored chat is missing; its recovery metadata has been preserved");
		if (!record.wasArchived) await this.unarchive(record.id);
		// Native pin validates the log directly; startup can retry this intent.
		if (record.wasPinned) await this.ctx.workspaceRegistry.pinSession(record.id);
		await this.forget(record);
		const snapshot = await this.ctx.sessionController.list({}, new AbortController().signal);
		const family = new Set(this.memberHeaders(record).map(header => header.id));
		for (const summary of snapshot.items) if (family.has(summary.sessionId)) this.ctx.emit("api-session/added", summary);
	}
	async preserveLegacyDescendants(id) {
		// Pre-current fork generations can refer to their parent's physical log.
		// A write-open publishes the native migration before its source disappears.
		const records = await this.rawList();
		const visit = async (parent, seen = new Set()) => {
			if (seen.has(parent)) throw new Error("Cyclic Session lineage; cleanup deferred");
			seen.add(parent);
			for (const row of records) if (row.header.parentSession === parent) {
				if (row.formatStatus === "migration-required") {
					const handle = await this.rawOpen(row.header.id, "write");
					try { await handle.flush(); } finally { await handle.close(); }
				}
				await visit(row.header.id, new Set(seen));
			}
		};
		await visit(id);
	}
	async purge(record) {
		if (record.phase !== "purging") {
			await this.preserveLegacyDescendants(record.id);
			record = { ...record, phase: "purging", error: undefined };
			await this.save(record);
		}
		const family = this.memberHeaders(record);
		if (family.some(header => this.ctx.sessions.get(header.id))) throw new Error("Expired chat is still attached; cleanup deferred until its owner exits");
		for (const [index, header] of family.entries()) {
			const source = this.sessionDir(header);
			const staged = join(this.entryDir(record), index === 0 ? "session" : "child-" + index);
			if (await this.safeDirectory(source)) {
				if (await exists(staged)) throw new Error("Conflicting cleanup artifacts; preserved for repair");
				const handle = await this.rawOpen(header.id, "write");
				try {
					await handle.flush();
					await rename(source, staged); // Atomic quarantine, with the backend lease still held.
					await syncDirectory(dirname(source));
					await syncDirectory(this.entryDir(record));
				} finally { await handle.close(); }
			}
			if (await this.safeDirectory(staged)) await rm(staged, { recursive: true });
			// The cache is derived, but contains titles/text and should expire too.
			const cache = this.ctx.storageDomain.get("session_projcache");
			if (cache) await cache.table("sessions").delete(header.id);
			await this.unarchive(header.id);
			await this.ctx.workspaceRegistry.unpinSession(header.id);
		}
		// A chat's own folder stays in place while the chat can be recovered, and goes with it. Last, so
		// that files which cannot be removed never keep the conversation: the next sweep tries them again.
		const folder = this.ownFolder?.(record.header);
		if (folder && await this.safeDirectory(folder)) await rm(folder, { recursive: true });
		await this.forget(record);
		for (const header of family) this.ctx.emit("api-session/removed", header.id);
	}
	sweep() { return this.serialize(() => this.sweepEntries()); }
	async sweepEntries() {
		for (const record of [...this.records.values()]) {
			try {
				if (record.phase === "restoring") await this.finishRestore(record);
				else {
					if (record.phase === "deleting") await this.finishDelete(record);
					if (this.now() >= record.expiresAt || record.phase === "purging") await this.purge(this.records.get(record.id) ?? record);
				}
			} catch (error) {
				const current = this.records.get(record.id);
				if (current) await this.save({ ...current, error: error.message });
				this.ctx.logger?.warn("Recycle Bin: " + record.id + ": " + error.message);
			}
		}
	}
	async close() {
		this.closed = true;
		await this.tail;
		for (const cleanup of this.cleanup.reverse()) cleanup();
		this.cleanup = [];
	}
}

export function recycleBinHandler(bin) {
	return async (req, res) => {
		const send = (status, body) => {
			res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
			res.end(JSON.stringify(body));
		};
		try {
			// Same-origin application requests only. A custom header plus JSON
			// prevents cross-origin forms/scripts from issuing destructive calls.
			if (!authorizeControl(bin.ctx, req, res, (_res, status, body) => send(status, body))) return;
			if (req.method === "GET") {
				const items = await bin.list();
				return send(200, { ok: true, retentionDays: bin.retentionDays, retentionChoices: RETENTION_DAYS, items });
			}
			if (req.method !== "POST") return send(405, { ok: false, error: "GET or POST required" });
			if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) throw new RecycleBinError("JSON required", 415);
			const chunks = [];
			let size = 0;
			for await (const chunk of req) {
				const bytes = Buffer.from(chunk);
				size += bytes.length;
				if (size > 4096) throw new RecycleBinError("Request too large", 413);
				chunks.push(bytes);
			}
			let data;
			try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new RecycleBinError("Invalid JSON", 400); }
			if (data?.action === "retention") {
				await bin.setRetention(data.days);
				return send(200, { ok: true, retentionDays: bin.retentionDays });
			}
			if (typeof data?.sessionId !== "string" || !data.sessionId || data.sessionId.length > 1024) throw new RecycleBinError("A sessionId is required", 400);
			if (data.stopActivity !== undefined && typeof data.stopActivity !== "boolean") throw new RecycleBinError("stopActivity must be true or false", 400);
			if (data.action === "delete") await bin.delete(data.sessionId, { stopActivity: data.stopActivity === true });
			else if (data.action === "restore") await bin.restore(data.sessionId);
			else throw new RecycleBinError("Unknown Recycle Bin action", 400);
			send(200, { ok: true });
		} catch (error) { send(error.status ?? 500, { ok: false, error: error.message, ...error.details }); }
	};
}

/** The browser route, admitted by DSH's sign-in before the handler's own checks. */
export function registerRecycleBinRoute(ctx, bin) {
	ctx.effect(() => ctx.webServer.register({ auth: "required", kind: "exact", path: "/dsh-enhanced/recycle-bin", handler: recycleBinHandler(bin) }), "dsh-enhanced recycle-bin route");
}

export const recycleBinPlugin = {
	name: "dsh-enhanced-recycle-bin",
	inject: ["agents", "sessions", "sessionPersistence", "sessionQuery", "workspaceRegistry", "sessionController", "storageDomain", "webServer"],
	async apply(ctx, { ownFolder } = {}) {
		const domain = await ctx.storageDomain.open(recycleBinDomain);
		ctx.effect(() => () => domain.close(), "dsh-enhanced recycle-bin settings");
		const bin = new RecycleBin(ctx, { settings: domain.global, ownFolder });
		// One web owner per data root. Session locks below separately protect
		// against other CLI/process writers during permanent cleanup.
		await mkdir(bin.root, { recursive: true, mode: 0o700 });
		if (await realpath(bin.root) !== bin.root) throw new Error("Recycle Bin directory must not contain symlinks");
		const lock = await open(join(bin.root, ".manager.lock"), "a", 0o600);
		try {
			const { tryLockExclusive } = await import("@deepseek-ai/node-addon-system/flock");
			await tryLockExclusive(lock.fd);
		} catch (error) { await lock.close(); throw new Error("Cannot own the Recycle Bin; another DSH instance may be managing it: " + error.message); }
		ctx.effect(() => async () => { await bin.close(); await lock.close(); }, "dsh-enhanced recycle-bin lifetime");
		await bin.init();
		registerRecycleBinRoute(ctx, bin);
		ctx.effect(() => {
			const timer = setInterval(() => bin.sweep().catch(error => ctx.logger.warn("Recycle Bin cleanup: " + error.message)), 60_000);
			timer.unref();
			return () => clearInterval(timer);
		}, "dsh-enhanced recycle-bin expiry");
	}
};
