import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TurnRecorder, UndoStore, applyTurn, describe, undoNote } from "../lib/turn-undo.js";

const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8" });
function setup(t, { repo = true } = {}) {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "dshe-undo-")));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const work = join(base, "work"), warnings = [];
	mkdirSync(work);
	const put = (path, data, mode) => { mkdirSync(join(work, path, ".."), { recursive: true }); writeFileSync(join(work, path), data); if (mode) chmodSync(join(work, path), mode); };
	const read = path => readFileSync(join(work, path), "utf8");
	if (repo) {
		git(work, "init", "-q");
		put(".gitignore", "ignored/\n");
		put("clean.txt", "clean\n"); put("dirty.txt", "committed\n"); put("gone.txt", "delete me\n"); put("run.sh", "#!/bin/sh\n", 0o755);
		git(work, "add", "."); git(work, "commit", "-qm", "start");
		put("dirty.txt", "local work\n");
	}
	const store = new UndoStore(join(base, "store"));
	const recorder = new TurnRecorder(store, "session-1", work, message => warnings.push(message));
	const turn = async (n, change) => { await recorder.begin(n); recorder.use(); await change(); await recorder.end(n); return store.load("session-1", n); };
	return { base, work, put, read, store, recorder, turn, warnings, at: path => join(work, path) };
}

test("undo and redo restore exact bytes, modes, created, deleted and renamed files without touching Git", async t => {
	const { work, put, read, store, turn, at } = setup(t);
	put("photo.bin", Buffer.from([0, 255, 13, 10, 0, 7]));
	const index = readFileSync(join(work, ".git/index")), objects = git(work, "count-objects", "-v");
	const record = await turn(1, () => {
		put("clean.txt", "changed\n"); put("dirty.txt", "agent\n"); put("photo.bin", Buffer.from([1, 0, 2]));
		unlinkSync(at("gone.txt")); put("new/deep/file.txt", "new\n"); chmodSync(at("run.sh"), 0o644);
	});
	assert.deepEqual(describe(record).files.map(f => [f.path, f.kind]), [["clean.txt", "edited"], ["dirty.txt", "edited"], ["gone.txt", "deleted"], ["new/deep/file.txt", "created"], ["photo.bin", "edited"], ["run.sh", "edited"]]);
	const undone = await applyTurn(store, record, "undo");
	assert.equal(undone.done.length, 6); assert.deepEqual([undone.skipped, undone.failed], [[], []]);
	assert.equal(read("clean.txt"), "clean\n"); assert.equal(read("dirty.txt"), "local work\n"); assert.equal(read("gone.txt"), "delete me\n");
	assert.deepEqual([...readFileSync(at("photo.bin"))], [0, 255, 13, 10, 0, 7]);
	assert.equal(statSync(at("run.sh")).mode & 0o777, 0o755); assert.equal(existsSync(at("new")), false);
	assert.deepEqual(readFileSync(join(work, ".git/index")), index); assert.equal(git(work, "count-objects", "-v"), objects);
	const again = await applyTurn(store, store.load("session-1", 1), "redo");
	assert.equal(again.done.length, 6);
	assert.equal(read("clean.txt"), "changed\n"); assert.equal(read("new/deep/file.txt"), "new\n"); assert.equal(existsSync(at("gone.txt")), false);
	assert.equal(statSync(at("run.sh")).mode & 0o777, 0o644);
	assert.equal(readdirSync(work).some(name => name.endsWith(".tmp")), false);
});

test("later changes are kept and reported; other files still undo", async t => {
	const { put, read, store, turn } = setup(t);
	const record = await turn(1, () => { put("clean.txt", "agent\n"); put("made.txt", "agent\n"); put("other.txt", "agent\n"); });
	put("clean.txt", "user fix\n"); put("made.txt", "user edit\n");
	const result = await applyTurn(store, record, "undo");
	assert.deepEqual(result.skipped.map(s => [s.path, s.reason]), [["clean.txt", "changed"], ["made.txt", "changed"]]);
	assert.deepEqual(result.done.map(d => d.path), ["other.txt"]);
	assert.equal(read("clean.txt"), "user fix\n"); assert.equal(read("made.txt"), "user edit\n");
});

test("turns undo newest first and an unchanged turn leaves no record", async t => {
	const { put, read, store, turn } = setup(t);
	const one = await turn(1, () => put("clean.txt", "one\n")), two = await turn(2, () => put("clean.txt", "two\n"));
	assert.equal(await turn(3, () => {}), null);
	assert.equal((await applyTurn(store, one, "undo")).skipped.length, 1);
	assert.equal(read("clean.txt"), "two\n");
	await applyTurn(store, two, "undo"); assert.equal(read("clean.txt"), "one\n");
	await applyTurn(store, store.load("session-1", 1), "undo"); assert.equal(read("clean.txt"), "clean\n");
});

test("files that existed before but were ignored are never deleted by an undo", async t => {
	const { put, read, store, turn, at } = setup(t);
	put("ignored/keep.txt", "precious\n"); put("ignored/edited.txt", "before\n");
	const old = new Date(Date.now() - 60_000);
	for (const file of ["ignored/keep.txt", "ignored/edited.txt"]) utimesSync(at(file), old, old);
	await new Promise(done => setTimeout(done, 1300));
	const record = await turn(1, () => { put(".gitignore", ""); put("ignored/edited.txt", "after\n"); });
	const files = describe(record).files;
	assert.deepEqual(files.map(f => [f.path, f.unavailable]), [[".gitignore", undefined], ["ignored/edited.txt", "unlisted"]]);
	await applyTurn(store, record, "undo");
	assert.equal(read("ignored/keep.txt"), "precious\n"); assert.equal(read("ignored/edited.txt"), "after\n"); assert.equal(read(".gitignore"), "ignored/\n");
});

test("a rename undoes on both sides", async t => {
	const { read, store, turn, at } = setup(t);
	const record = await turn(1, () => renameSync(at("clean.txt"), at("renamed.txt")));
	assert.deepEqual(describe(record).files.map(f => [f.path, f.kind]), [["clean.txt", "deleted"], ["renamed.txt", "created"]]);
	await applyTurn(store, record, "undo");
	assert.equal(read("clean.txt"), "clean\n"); assert.equal(existsSync(at("renamed.txt")), false);
});

test("file tools are covered outside Git and for ignored files", async t => {
	const plain = setup(t, { repo: false });
	plain.put("a.txt", "a\n");
	await plain.recorder.begin(1); plain.recorder.use();
	await plain.recorder.touch(plain.at("a.txt")); await plain.recorder.touch(plain.at("sub/b.txt"));
	plain.put("a.txt", "b\n"); plain.put("sub/b.txt", "b\n"); plain.put("shell.txt", "not seen\n");
	await plain.recorder.end(1);
	const record = plain.store.load("session-1", 1);
	assert.deepEqual(describe(record).files.map(f => [f.path, f.kind]), [["a.txt", "edited"], ["sub/b.txt", "created"]]);
	await applyTurn(plain.store, record, "undo");
	assert.equal(plain.read("a.txt"), "a\n"); assert.equal(existsSync(plain.at("sub/b.txt")), false);
	const repo = setup(t);
	repo.put("ignored/x.txt", "x\n");
	await repo.recorder.begin(1); repo.recorder.use(); await repo.recorder.touch(repo.at("ignored/x.txt"));
	repo.put("ignored/x.txt", "y\n"); await repo.recorder.end(1);
	await applyTurn(repo.store, repo.store.load("session-1", 1), "undo");
	assert.equal(repo.read("ignored/x.txt"), "x\n");
});

test("links: a link is restored as a link and a swapped folder cannot redirect a write", { skip: process.platform === "win32" }, async t => {
	const { base, put, read, store, turn, at } = setup(t);
	put("dir/file.txt", "inside\n"); symlinkSync("clean.txt", at("link"));
	const record = await turn(1, () => { put("dir/file.txt", "agent\n"); unlinkSync(at("link")); symlinkSync("dirty.txt", at("link")); });
	const outside = join(base, "outside"); mkdirSync(outside); writeFileSync(join(outside, "file.txt"), "agent\n");
	rmSync(at("dir"), { recursive: true }); symlinkSync(outside, at("dir"));
	const result = await applyTurn(store, record, "undo");
	assert.deepEqual(result.skipped.map(s => [s.path, s.reason]), [["dir/file.txt", "moved"]]);
	assert.equal(readFileSync(join(outside, "file.txt"), "utf8"), "agent\n"); assert.equal(readlinkSync(at("link")), "clean.txt");
	assert.equal(lstatSync(at("link")).isSymbolicLink(), true); assert.equal(read("clean.txt"), "clean\n");
});

test("converted line endings are refused instead of restored wrongly", async t => {
	const { work, put, read, store, turn } = setup(t);
	put(".gitattributes", "*.crlf text eol=crlf\n"); put("w.crlf", "one\r\ntwo\r\n");
	git(work, "add", "."); git(work, "commit", "-qm", "crlf");
	// A later turn in a new process: nothing is cached, and Git's object differs from the file.
	const record = await turn(1, () => put("w.crlf", "agent\r\n"));
	const file = describe(record).files.find(f => f.path === "w.crlf");
	if (file.unavailable) assert.equal(file.unavailable, "converted");
	else { await applyTurn(store, record, "undo"); assert.equal(read("w.crlf"), "one\r\ntwo\r\n"); }
});

test("a snapshot that outlasts its wait gives the turn up", async t => {
	const { put, store, recorder, warnings } = setup(t);
	recorder.run(() => new Promise(done => setTimeout(done, 150)));
	const begun = recorder.begin(1); recorder.use();
	await recorder.settled(20);
	put("clean.txt", "agent\n");
	await begun; await recorder.end(1);
	assert.equal(store.load("session-1", 1), null); assert.match(warnings[0], /took too long/);
	await recorder.begin(2); await recorder.settled(); recorder.use(); put("clean.txt", "next\n"); await recorder.end(2);
	assert.equal(store.load("session-1", 2).files.length, 1);
});

test("stored copies are private, verified, expired and limited by size", async t => {
	const { put, store, turn } = setup(t);
	const record = await turn(1, () => put("clean.txt", "x".repeat(2000)));
	const blob = store.blob(record.files[0].after.hash);
	if (process.platform !== "win32") { assert.equal(statSync(store.root).mode & 0o077, 0); assert.equal(statSync(blob).mode & 0o077, 0); }
	writeFileSync(blob, "tampered");
	await applyTurn(store, record, "undo");
	const redo = await applyTurn(store, store.load("session-1", 1), "redo");
	assert.equal(redo.failed.length, 1);
	assert.throws(() => store.folder("../escape")); assert.throws(() => store.blob("../../etc/passwd")); assert.equal(store.load("session-1", 99), null);
	const old = new Date(Date.now() - 2 * 60 * 60 * 1000); utimesSync(blob, old, old);
	assert.equal(store.prune().records, 1); assert.equal(existsSync(blob), true);
	store.prune({ now: Date.now() + 8 * 24 * 60 * 60 * 1000 });
	assert.equal(store.list("session-1").length, 0); assert.equal(existsSync(blob), false);
});

test("a turn does not claim what another chat did at the same time", async t => {
	const { work, put, read, store, recorder, at } = setup(t);
	const other = new TurnRecorder(store, "session-2", work), idle = new TurnRecorder(store, "session-3", work);
	await Promise.all([recorder.begin(1), other.begin(1), idle.begin(1)]); recorder.use(); other.use();
	await other.touch(at("clean.txt")); await recorder.touch(at("dirty.txt")); await other.touch(at("dirty.txt"));
	put("clean.txt", "other\n"); put("dirty.txt", "both\n"); put("shell.txt", "someone\n");
	await recorder.end(1); await other.end(1); await idle.end(1);
	assert.deepEqual(describe(store.load("session-1", 1)).files.map(f => f.path), ["dirty.txt", "shell.txt"]);
	assert.deepEqual(describe(store.load("session-2", 1)).files.map(f => f.path), ["clean.txt", "dirty.txt", "shell.txt"]);
	assert.equal(store.load("session-3", 1), null, "no tools, no undo");
	await applyTurn(store, store.load("session-1", 1), "undo"); assert.equal(read("clean.txt"), "other\n");
});

test("the agent's note names the files and the action", () => {
	const note = undoNote("undo", 4, Array.from({ length: 32 }, (_, i) => ({ path: "f" + i })));
	assert.match(note, /undid these file changes from turn 4/); assert.match(note, /and 2 more/);
	assert.match(undoNote("redo", 4, [{ path: "a" }]), /reapplied/);
});
