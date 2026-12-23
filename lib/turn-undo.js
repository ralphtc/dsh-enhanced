// Undo and redo the file changes of one turn.
//
// Each top-level turn is compared at its start and end. Inside a Git work tree, Git only lists
// the tracked and untracked files; contents are kept byte for byte in this plugin's own store, so
// the repository, its index and its history are never written. Everywhere else, and for ignored
// files, the file tools' targets are captured just before they change.
//
// A file is only written back when it still holds what the turn left behind. Anything changed
// since then is reported and left alone.
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, readlink, realpath, rename, rm, rmdir, symlink, utimes, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { dshHomePath } from "@deepseek-ai/dsh-home-paths";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { authorizeControl } from "./process-controls.js";
import { featureEnabled, featurePreferences } from "./ui-preferences.js";

export const UNDO_LIMITS = Object.freeze({
	maxFiles: 50_000, maxSnapshotBytes: 512 * 1024 * 1024,
	gitTimeoutMs: 15_000, waitMs: 20_000, parallel: 48, maxRoots: 4, maxListed: 500
});
export const UNDO_ROUTE = "/dsh-enhanced/undo";
const maxFileBytes = () => featurePreferences().undoFileSize * 1024 * 1024;
const SAFE_ID = /^[a-zA-Z0-9][\w.-]{0,127}$/;
const HASH = /^[0-9a-f]{64}$/;

const missing = error => error?.code === "ENOENT" || error?.code === "ENOTDIR";
const signature = info => [info.size, info.mtimeNs, info.ctimeNs, info.ino].join(":");
const same = (a, b) => a === null || b === null ? a === b : a.link !== undefined || b.link !== undefined
	? a.link === b.link : a.hash === b.hash && a.mode === b.mode;

async function pool(items, task, width = UNDO_LIMITS.parallel) {
	const queue = items[Symbol.iterator]();
	await Promise.all(Array.from({ length: width }, async () => {
		for (const item of queue) await task(item);
	}));
}

/** Run Git without prompts, hooks, optional locks or a file-system monitor; resolves null when it fails. */
function git(cwd, args, { encoding = "utf8", maxBuffer = 64 * 1024 * 1024 } = {}) {
	return new Promise(done => {
		const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
		execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", ...args], {
			cwd, encoding, maxBuffer, timeout: UNDO_LIMITS.gitTimeoutMs, killSignal: "SIGKILL", windowsHide: true,
			env: { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" }
		}, (error, stdout) => done(error ? null : stdout));
	});
}

/** Content-addressed file bytes plus one record per turn, private to the DSH user. */
export class UndoStore {
	constructor(root) {
		this.root = root;
		this.blobs = join(root, "blobs");
		this.sessions = join(root, "sessions");
		for (const path of [root, this.blobs, this.sessions]) mkdirSync(path, { recursive: true, mode: 0o700 });
		try { chmodSync(root, 0o700); } catch { /* not supported on every file system */ }
	}
	blob(hash) {
		if (!HASH.test(hash)) throw new Error("Invalid stored file.");
		return join(this.blobs, hash.slice(0, 2), hash);
	}
	async put(bytes) {
		const hash = createHash("sha256").update(bytes).digest("hex"), path = this.blob(hash);
		// A fresh time keeps cleanup away from a copy that a running turn is about to use again.
		try { const now = new Date(); await utimes(path, now, now); return hash; } catch (error) { if (!missing(error)) throw error; }
		await mkdir(dirname(path), { recursive: true, mode: 0o700 });
		const temporary = path + "." + randomUUID() + ".tmp";
		try { await writeFile(temporary, bytes, { mode: 0o600, flag: "wx" }); await rename(temporary, path); }
		finally { await rm(temporary, { force: true }); }
		return hash;
	}
	async read(hash) {
		const bytes = await readFile(this.blob(hash));
		if (createHash("sha256").update(bytes).digest("hex") !== hash) throw new Error("The stored copy is damaged.");
		return bytes;
	}
	folder(session) {
		if (!SAFE_ID.test(session)) throw new Error("Invalid session.");
		return join(this.sessions, session);
	}
	save(record) {
		const folder = this.folder(record.session);
		mkdirSync(folder, { recursive: true, mode: 0o700 });
		const path = join(folder, record.turn + ".json"), temporary = path + "." + randomUUID() + ".tmp";
		try { writeFileSync(temporary, JSON.stringify(record), { mode: 0o600, flag: "wx" }); renameSync(temporary, path); }
		finally { rmSync(temporary, { force: true }); }
	}
	load(session, turn) {
		if (!Number.isSafeInteger(turn) || turn < 0) return null;
		try {
			const record = JSON.parse(readFileSync(join(this.folder(session), turn + ".json"), "utf8"));
			return record?.version === 1 && record.session === session && record.turn === turn && Array.isArray(record.files) ? record : null;
		} catch { return null; }
	}
	list(session) {
		let names = [];
		try { names = readdirSync(this.folder(session)); } catch { return []; }
		return names.map(name => /^(\d+)\.json$/.exec(name)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b)
			.map(turn => this.load(session, turn)).filter(Boolean);
	}
	usage() {
		let bytes = 0, turns = 0;
		for (const group of readdirSync(this.blobs)) for (const name of readdirSync(join(this.blobs, group))) {
			try { bytes += statSync(join(this.blobs, group, name)).size; } catch { /* removed meanwhile */ }
		}
		for (const session of readdirSync(this.sessions)) {
			try { turns += readdirSync(join(this.sessions, session)).filter(name => /^\d+\.json$/.test(name)).length; } catch { /* removed meanwhile */ }
		}
		return { bytes, turns };
	}
	/** Remove everything. Only safe while no turn is being recorded or changed. */
	clear() {
		known.clear();
		for (const folder of [this.sessions, this.blobs]) for (const name of readdirSync(folder)) rmSync(join(folder, name), { recursive: true, force: true });
	}
	/** Drop expired records, then the oldest ones over the size limit, then unreferenced copies. */
	prune({ keep = new Set(), now = Date.now(), maxAgeMs = 7 * 24 * 60 * 60 * 1000, maxBytes = 2 * 1024 ** 3 } = {}) {
		const records = [];
		for (const session of readdirSync(this.sessions)) {
			if (!SAFE_ID.test(session)) continue;
			for (const record of this.list(session)) records.push({ path: join(this.folder(session), record.turn + ".json"), at: record.at,
				hashes: record.files.flatMap(file => [file.before?.hash, file.after?.hash]).filter(Boolean) });
		}
		records.sort((a, b) => b.at - a.at);
		const sizes = new Map(), used = new Set(keep);
		for (const group of readdirSync(this.blobs)) for (const name of readdirSync(join(this.blobs, group))) {
			const path = join(this.blobs, group, name);
			try { const info = statSync(path); sizes.set(name, { path, size: info.size, at: info.mtimeMs }); } catch { /* removed meanwhile */ }
		}
		let total = 0;
		for (const hash of used) total += sizes.get(hash)?.size ?? 0;
		for (const record of records) {
			const fresh = record.hashes.filter(hash => !used.has(hash));
			const added = [...new Set(fresh)].reduce((sum, hash) => sum + (sizes.get(hash)?.size ?? 0), 0);
			if (now - record.at > maxAgeMs || total + added > maxBytes) { rmSync(record.path, { force: true }); continue; }
			total += added;
			for (const hash of fresh) used.add(hash);
		}
		// A copy written moments ago may belong to a record that is still being assembled.
		for (const [name, { path, at }] of sizes) if (!used.has(name) && now - at > 60 * 60 * 1000) rmSync(path, { force: true });
		for (const session of readdirSync(this.sessions)) {
			try { if (!readdirSync(join(this.sessions, session)).length) rmSync(join(this.sessions, session), { recursive: true }); } catch { /* in use */ }
		}
		return { records: records.length, bytes: total };
	}
}

/** Read one path as { hash, mode, size } or { link }, null when absent, or { lost } when it cannot be kept. */
export async function capture(store, path, info) {
	try {
		info ??= await lstat(path, { bigint: true });
		if (info.isSymbolicLink()) return { link: await readlink(path) };
		if (!info.isFile()) return { lost: "type" };
		if (info.size > BigInt(maxFileBytes())) return { lost: "large" };
		const bytes = await readFile(path);
		return { hash: await store.put(bytes), mode: Number(info.mode & 0o777n), size: bytes.length };
	} catch (error) { return missing(error) ? null : { lost: "unreadable" }; }
}

/** The listed files of one Git work tree, or null when Git cannot list them within the limits. */
async function listWorkTree(root) {
	const [stage, dirty, untracked] = await Promise.all([
		git(root, ["ls-files", "-z", "--stage"]),
		git(root, ["diff-files", "-z", "--name-only", "--no-ext-diff"]),
		git(root, ["ls-files", "-z", "--others", "--exclude-standard"])
	]);
	if (stage === null || dirty === null || untracked === null) return null;
	const files = new Map();
	for (const entry of stage.split("\0")) {
		const match = /^(\d+) ([0-9a-f]+) \d\t([\s\S]+)$/.exec(entry);
		// 160000 is a nested repository, which keeps its own files.
		if (match && match[1] !== "160000") files.set(match[3], { oid: match[2] });
	}
	for (const path of dirty.split("\0")) if (path && files.has(path)) files.set(path, {});
	for (const path of untracked.split("\0")) if (path && !path.endsWith("/")) files.set(path, {});
	return files.size > UNDO_LIMITS.maxFiles ? null : files;
}

// Unchanged files are not read again: path -> { signature, hash } for the most recent work trees.
const known = new Map();
function cacheFor(root) {
	const cache = known.get(root) ?? new Map();
	known.delete(root); known.set(root, cache);
	if (known.size > UNDO_LIMITS.maxRoots) known.delete(known.keys().next().value);
	return cache;
}
const cachedHashes = () => new Set([...known.values()].flatMap(cache => [...cache.values()].map(entry => entry.hash)));

/** Signature, and where needed content, of every listed file: Map(path -> { sig, state? , oid?, mode, size }). */
async function snapshot(store, root) {
	const files = await listWorkTree(root);
	if (!files) return null;
	const cache = cacheFor(root), entries = new Map();
	let budget = UNDO_LIMITS.maxSnapshotBytes;
	await pool(files, async ([path, { oid }]) => {
		const full = join(root, path);
		let info;
		try { info = await lstat(full, { bigint: true }); } catch { return; }
		const sig = signature(info), entry = { sig, ino: info.ino, mode: Number(info.mode & 0o777n), size: Number(info.size) };
		const hit = cache.get(path);
		if (hit?.sig === sig) entry.state = { hash: hit.hash, mode: entry.mode, size: entry.size };
		else if (oid && info.isFile()) entry.oid = oid;
		else if (info.isFile() && (budget -= entry.size) < 0) entry.state = { lost: "large" };
		else {
			entry.state = await capture(store, full, info);
			if (entry.state?.hash) cache.set(path, { sig, hash: entry.state.hash });
		}
		entries.set(path, entry);
	});
	return entries;
}

/** Content a clean tracked file had: Git's object, accepted only when its size is what was on disk. */
async function committed(store, root, entry) {
	if (entry.size > maxFileBytes()) return { lost: "large" };
	const bytes = await git(root, ["cat-file", "blob", entry.oid], { encoding: "buffer", maxBuffer: maxFileBytes() + 1 });
	if (!bytes || bytes.length !== entry.size) return { lost: "converted" };
	return { hash: await store.put(bytes), mode: entry.mode, size: bytes.length };
}

/** The same path with every existing parent folder resolved, so links cannot hide where it is. */
async function canonical(path) {
	const rest = [basename(path)];
	for (let folder = dirname(path); ; folder = dirname(folder)) {
		try { return join(await realpath(folder), ...rest); }
		catch (error) {
			if (!missing(error) || dirname(folder) === folder) return path;
			rest.unshift(basename(folder));
		}
	}
}

// Files recently changed by file tools, so a turn does not claim what another chat did meanwhile.
const claims = [];
function claim(owner, path) {
	const now = Date.now();
	while (claims.length && (claims.length >= 5000 || now - claims[0].at > 24 * 60 * 60 * 1000)) claims.shift();
	claims.push({ owner, path, at: now });
}

/** Watches the turns of one session. Work is chained, so a snapshot never overlaps the next one. */
export class TurnRecorder {
	constructor(store, session, cwd, warn = () => {}) {
		Object.assign(this, { store, session, cwd, warn, open: null, working: 0, chain: Promise.resolve() });
	}
	/** A turn that ran no tool changed no files, whatever happened around it. */
	use() { this.used = true; }
	run(task) {
		this.working++;
		const next = this.chain.then(task).catch(error => { this.warn("dsh-enhanced: a turn cannot be undone: " + (error?.message ?? error)); this.open = null; }).finally(() => { this.working--; });
		this.chain = next;
		return next;
	}
	/**
	 * Wait for pending snapshots. A tool is never held for longer than the limit; past it the
	 * turn is given up, because a late snapshot could record the tool's own changes as the start.
	 */
	async settled(waitMs = UNDO_LIMITS.waitMs) {
		const { turn } = this;
		let timer;
		const late = await Promise.race([this.chain.then(() => false), new Promise(done => { timer = setTimeout(done, waitMs, true); timer.unref?.(); })]);
		clearTimeout(timer);
		if (late && this.expired !== turn) {
			this.expired = turn;
			this.warn("dsh-enhanced: turn " + turn + " cannot be undone: saving its starting files took too long");
		}
	}
	begin(turn, cwd = this.cwd) {
		this.turn = turn;
		return this.run(async () => {
			this.cwd = cwd;
			const at = Date.now(), top = (await git(cwd, ["rev-parse", "--show-toplevel"]))?.replace(/\r?\n$/, "");
			const root = top ? await realpath(top) : null;
			this.used = false;
			this.open = { turn, at, cwd, root, files: root ? await snapshot(this.store, root) : null, touched: new Map() };
		});
	}
	/** Keep a file tool's target as it is now, once per turn. */
	touch(target) {
		return this.run(async () => {
			const path = await canonical(target);
			if (!this.open || this.open.touched.has(path)) return;
			claim(this.session, path);
			this.open.touched.set(path, await capture(this.store, path));
		});
	}
	end(turn) {
		return this.run(async () => {
			const open = this.open;
			this.open = null;
			if (!open || open.turn !== turn || this.expired === turn || !this.used) return;
			const changes = new Map();
			if (open.files) await this.compare(open, changes);
			for (const { owner, path, at } of claims) if (owner !== this.session && at >= open.at && !open.touched.has(path)) changes.delete(path);
			for (const [path, before] of open.touched) {
				const listed = changes.get(path);
				if (listed ? !listed.before?.lost : open.root && open.files?.has(relative(open.root, path).split(sep).join("/"))) continue;
				const after = await capture(this.store, path);
				if (same(before, after)) changes.delete(path); else changes.set(path, { path, before, after });
			}
			const files = [...changes.values()].sort((a, b) => a.path < b.path ? -1 : 1);
			if (!files.length) return;
			this.store.save({ version: 1, session: this.session, turn, at: open.at, cwd: open.cwd, root: open.root, files });
			return files.length;
		});
	}
	async compare(open, changes) {
		const { root, files: before } = open, after = await snapshot(this.store, root);
		if (!after) throw new Error("the changed files could not be listed");
		const inodes = new Set([...before.values()].map(entry => entry.ino));
		await pool(new Set([...before.keys(), ...after.keys()]), async path => {
			const old = before.get(path), full = join(root, path);
			let now = after.get(path);
			if (old && now?.sig === old.sig) return;
			let info;
			try { info = await lstat(full, { bigint: true }); } catch (error) { if (!missing(error)) return; }
			if (old && info && signature(info) === old.sig) return; // still there, only no longer listed
			if (!old && info) {
				const born = Number(info.birthtimeNs / 1_000_000n), changed = Number(info.ctimeNs / 1_000_000n);
				if (changed < open.at) return; // it was ignored before and did not change
				// Listed for the first time. Only a file made or renamed in this turn may be removed by an undo.
				if (!(born >= open.at - 1000) && !inodes.has(info.ino)) return void changes.set(full, { path: full, before: { lost: "unlisted" }, after: now?.state ?? await capture(this.store, full, info) });
			}
			const was = !old ? null : old.state ?? await committed(this.store, root, old);
			const is = !info ? null : now?.state ?? await capture(this.store, full, info);
			if (!same(was, is)) changes.set(full, { path: full, before: was, after: is });
		}, 16);
	}
}

const restorable = file => !file.before?.lost && !file.after?.lost;
function kindOf(file) { return file.before === null ? "created" : file.after === null ? "deleted" : "edited"; }
function display(record, path) {
	const inside = relative(record.root ?? record.cwd, path);
	if (inside && !inside.startsWith("..") && resolve(record.root ?? record.cwd, inside) === path) return inside.split(sep).join("/");
	const home = relative(homedir(), path);
	return home && !home.startsWith("..") ? "~/" + home.split(sep).join("/") : path;
}
export const describe = record => ({
	turn: record.turn, at: record.at, total: record.files.length,
	files: record.files.slice(0, UNDO_LIMITS.maxListed).map((file, index) => ({
		index, path: display(record, file.path), kind: kindOf(file), undone: file.undone === true,
		...(restorable(file) ? {} : { unavailable: file.before?.lost ?? file.after?.lost })
	}))
});

/** Put the selected files back to the turn's start ("undo") or end ("redo"). */
export async function applyTurn(store, record, action, indexes) {
	const chosen = indexes ? new Set(indexes) : null, result = { done: [], skipped: [], failed: [] };
	for (const [index, file] of record.files.entries()) {
		if (chosen && !chosen.has(index)) continue;
		const name = display(record, file.path);
		if (!restorable(file)) { if (chosen) result.skipped.push({ path: name, reason: "unavailable" }); continue; }
		const [from, to] = action === "undo" ? [file.after, file.before] : [file.before, file.after];
		if ((file.undone === true) === (action === "undo")) continue;
		try {
			const folder = dirname(file.path), current = await capture(store, file.path);
			if (!same(current, to)) {
				if (current?.lost || !same(current, from)) { result.skipped.push({ path: name, reason: "changed" }); continue; }
				if (to === null) {
					await rm(file.path);
					await removeEmptyFolders(folder, record);
				} else {
					await mkdir(folder, { recursive: true });
					// A folder swapped for a link must not redirect the write.
					if (await realpath(folder) !== folder) { result.skipped.push({ path: name, reason: "moved" }); continue; }
					const temporary = join(folder, "." + basename(file.path).slice(0, 80) + "." + randomUUID() + ".tmp");
					try {
						if (to.link !== undefined) await symlink(to.link, temporary);
						else { await writeFile(temporary, await store.read(to.hash), { flag: "wx", mode: to.mode }); await chmod(temporary, to.mode); }
						await rename(temporary, file.path);
					} finally { await rm(temporary, { force: true }); }
				}
			}
			file.undone = action === "undo";
			result.done.push({ path: name, kind: kindOf(file) });
		} catch (error) { result.failed.push({ path: name, reason: error?.code ?? "error" }); }
	}
	store.save(record);
	return result;
}

/** Remove folders the turn created and an undo just emptied. */
async function removeEmptyFolders(folder, record) {
	const top = record.root ?? record.cwd;
	while (folder !== top && folder.startsWith(top + sep)) {
		try {
			if ((await lstat(folder)).birthtimeMs < record.at - 1000) return;
			await rmdir(folder);
		} catch { return; }
		folder = dirname(folder);
	}
}

export function undoNote(action, turn, files) {
	const shown = files.slice(0, 30).map(file => "- " + file.path);
	if (files.length > shown.length) shown.push(`- and ${files.length - shown.length} more`);
	return `The user ${action === "undo" ? "undid" : "reapplied"} these file changes from turn ${turn} in the DSH interface:\n${shown.join("\n")}\n`
		+ "The files on disk changed accordingly. Read a file again before relying on its earlier content.";
}

export function registerTurnUndo(ctx, { sendJson, readBody, root = dshHomePath("dsh-enhanced", "undo") }) {
	let store = null;
	const open = () => store ??= new UndoStore(root);
	const recorders = new Map(), actors = new WeakMap(), notes = new Map(), busy = new Set();
	const warn = message => ctx.logger?.warn?.(message);
	let pruned = 0, rules = "";
	const prune = () => {
		const { undoDays, undoStorage } = featurePreferences(), current = undoDays + ":" + undoStorage;
		if (current === rules && Date.now() - pruned < 30 * 60 * 1000) return;
		pruned = Date.now(); rules = current;
		const keep = cachedHashes();
		for (const { open: turn } of recorders.values()) {
			for (const entry of turn?.files?.values() ?? []) if (entry.state?.hash) keep.add(entry.state.hash);
			for (const state of turn?.touched.values() ?? []) if (state?.hash) keep.add(state.hash);
		}
		try { open().prune({ keep, maxAgeMs: undoDays * 24 * 60 * 60 * 1000, maxBytes: undoStorage * 1024 ** 3 }); } catch (error) { warn("dsh-enhanced: old undo copies could not be removed: " + error.message); }
	};
	const recorderFor = session => {
		const { id } = session, { cwd, origin, delegationDepth } = session.header ?? {};
		if (!featureEnabled("turnUndo") || origin === "subagent" || (delegationDepth ?? 0) > 0 || !SAFE_ID.test(id)) return null;
		const folder = ctx.get?.("workingDirectory")?.get?.(session) ?? cwd;
		if (typeof folder !== "string") return null;
		let recorder = recorders.get(session);
		if (!recorder) recorders.set(session, recorder = new TurnRecorder(open(), id, folder, warn));
		recorder.next = folder;
		return recorder;
	};
	ctx.on?.("session/event", (session, event) => {
		if (event.type === "turn/start") {
			const recorder = recorderFor(session);
			recorder?.begin(event.data.turn, recorder.next);
		} else if (event.type === "turn/end") recorders.get(session)?.end(event.data.turn)?.then(prune);
	});
	ctx.on?.("session/disposed", session => { recorders.delete(session); });
	ctx.on?.("tools/pre-execute", async (exec, next) => {
		const recorder = exec.host === undefined ? recorders.get(exec.agent?.session) : undefined;
		if (recorder) { actors.set(exec, recorder); await recorder.settled(); recorder.use(); }
		return next();
	});
	ctx.inject?.(["fs"], scope => {
		for (const name of ["fs/write-intent", "fs/edit-intent", "fs/delete-intent"]) scope.on(name, async (target, actor, next) => {
			const intent = await next();
			const recorder = actor && actors.get(actor);
			if (recorder) { recorder.touch(scope.fs.processPath(target)); await recorder.settled(); }
			return intent;
		}, { prepend: true });
	});
	// Tell the agent once, with the user's next message, that files no longer match what it wrote.
	ctx.inject?.(["agents"], scope => scope.on("agent/pre-step", async ({ agent, messages }, next) => {
		const decision = await next(), pending = notes.get(agent.session.id);
		if (!pending || decision.kind === "reject" || !decision.messages.length) return decision;
		notes.delete(agent.session.id);
		const at = decision.messages.findLastIndex(message => messages.includes(message)) + 1;
		const note = createUserMessage({ source: { kind: "dsh-enhanced-undo", form: "notice", summary: "File changes undone or reapplied" },
			content: [{ type: "text", text: pending.join("\n\n") }] });
		return { ...decision, messages: decision.messages.toSpliced(at, 0, note) };
	}));

	const handler = async (req, res) => {
		if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, error: "Use GET or POST." });
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		if (req.method === "GET") {
			const query = new URL(req.url, "http://localhost").searchParams, id = query.get("session") ?? "";
			if (query.has("usage")) return sendJson(res, 200, { ok: true, ...open().usage() });
			if (!SAFE_ID.test(id)) return sendJson(res, 400, { ok: false, error: "Unknown session." });
			for (const [session, recorder] of recorders) if (session.id === id) await recorder.settled();
			return sendJson(res, 200, { ok: true, enabled: featureEnabled("turnUndo"), turns: featureEnabled("turnUndo") ? open().list(id).map(describe) : [] });
		}
		if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { ok: false, error: "Expected application/json." });
		let body;
		try {
			const raw = await readBody(req, res, 64 * 1024);
			if (raw === null) return;
			body = JSON.parse(raw.toString("utf8"));
		} catch { return sendJson(res, 400, { ok: false, error: "Expected a JSON object." }); }
		const { session: id, turn, action, files } = body ?? {};
		if (action === "clear") {
			if (busy.size || [...recorders.values()].some(recorder => recorder.open || recorder.working)) return sendJson(res, 409, { ok: false, code: "running", error: "Wait for running agents to finish, then try again." });
			try { open().clear(); } catch (error) { warn("dsh-enhanced: saved versions could not be deleted: " + error.message); return sendJson(res, 500, { ok: false, error: "The saved versions could not be deleted." }); }
			return sendJson(res, 200, { ok: true, ...open().usage() });
		}
		if (typeof id !== "string" || !SAFE_ID.test(id) || !["undo", "redo"].includes(action)
			|| (files !== undefined && !(Array.isArray(files) && files.every(Number.isSafeInteger)))) return sendJson(res, 400, { ok: false, error: "Choose a turn and its files." });
		const live = ctx.get?.("sessions")?.get(id);
		if (live && ctx.get?.("agents")?.get(id)?.status === "running") return sendJson(res, 409, { ok: false, code: "running", error: "Wait for the agent to finish, or stop it first." });
		if (busy.has(id)) return sendJson(res, 409, { ok: false, code: "busy", error: "Another undo is still running." });
		busy.add(id);
		try {
			if (live) await recorders.get(live)?.settled();
			const record = open().load(id, turn);
			if (!record) return sendJson(res, 404, { ok: false, code: "gone", error: "The saved copies of this turn are no longer available." });
			const result = await applyTurn(open(), record, action, files);
			if (result.done.length && featurePreferences().undoNotice) notes.set(id, [...notes.get(id) ?? [], undoNote(action, turn, result.done)].slice(-6));
			return sendJson(res, 200, { ok: true, ...result, record: describe(record) });
		} catch (error) {
			warn("dsh-enhanced: undo failed: " + (error?.message ?? error));
			return sendJson(res, 500, { ok: false, error: "The change could not be completed." });
		} finally { busy.delete(id); }
	};
	ctx.effect(() => ctx.webServer.register({ auth: "required", kind: "exact", path: UNDO_ROUTE, handler }), "dsh-enhanced undo route");
}
