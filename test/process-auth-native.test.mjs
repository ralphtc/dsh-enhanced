// DSH checks the signed browser session before a route handler runs
// (route auth: "required"). This mounts enhanced's real apply() and the
// Recycle Bin route on a real DSH web host with the default Token sign-in, in
// a disposable DSH_HOME, and sends real HTTP requests. No production home,
// credentials or running server are touched.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { bootNativeWebHost } from "./native-web-host.mjs";

const host = await bootNativeWebHost();
const { ctx, origin, imp } = host;
try {
	const { Service } = await imp("@deepseek-ai/cordis");
	const { apply } = await import("../lib/index.js");
	const { registerRecycleBinRoute } = await import("../lib/recycle-bin.js");
	let reads = 0, lists = 0, eventReads = 0;
	const workspaceRoot = join(process.env.DSH_HOME, "workspace");
	const final = join(workspaceRoot, "final", "finished.mp4");
	const audio = join(workspaceRoot, "sound.wav");
	const speech = join(workspaceRoot, "speech.wav");
	const outside = join(process.env.DSH_HOME, "outside.mp4");
	mkdirSync(join(workspaceRoot, "final"), { recursive: true });
	writeFileSync(final, "0123456789");
	writeFileSync(audio, "RIFF WAVE");
	const wav = Buffer.alloc(44 + 44100 * 2);
	wav.write("RIFF");
	wav.writeUInt32LE(wav.length - 8, 4);
	wav.write("WAVEfmt ", 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(44100, 24);
	wav.writeUInt32LE(88200, 28);
	wav.writeUInt16LE(2, 32);
	wav.writeUInt16LE(16, 34);
	wav.write("data", 36);
	wav.writeUInt32LE(wav.length - 44, 40);
	writeFileSync(speech, wav);
	writeFileSync(outside, "outside");
	symlinkSync(process.env.DSH_HOME, join(workspaceRoot, "link"), "dir");
	class FixtureTools extends Service { constructor(c) { super(c, "tools"); } register() { return () => {}; } }
	class FixtureFs extends Service {
		constructor(c) { super(c, "fs"); }
		async resolve() { reads++; return {}; }
		async stat() { return null; }
		processPathFromHostPath(path) { return path; }
	}
	class FixtureWorkingDirectory extends Service { constructor(c) { super(c, "workingDirectory"); } async ensure() { return process.env.DSH_HOME; } }
	class FixtureSessionQuery extends Service {
		constructor(c) { super(c, "sessionQuery"); }
		async readEvent({ sessionId, seq }) {
			eventReads++;
			if (sessionId !== "session-video" || seq !== 14) throw new Error("Event not found.");
			return { target: { type: "deliverables/presented", data: { files: [
				{ path: final }, { path: outside }, { path: join(workspaceRoot, "link", "outside.mp4") }, { path: "notes.txt" }, { path: audio }, { path: speech }
			] } } };
		}
	}
	class FixtureWorkspaceFiles extends Service {
		constructor(c) { super(c, "workspaceFiles"); }
		async scopeOf() { return { workspaceRoot }; }
		async stat(_scope, path) { statSync(path); return { absolutePath: path }; }
	}
	await ctx.plugin(c => {
		new FixtureTools(c);
		new FixtureFs(c);
		new FixtureWorkingDirectory(c);
		new FixtureSessionQuery(c);
		new FixtureWorkspaceFiles(c);
	});
	const enhanced = ctx.plugin({ name: "dsh-enhanced-fixture", inject: ["tools", "webServer", "fs", "workingDirectory"], apply });
	await enhanced.await();
	const bin = ctx.plugin({ name: "recycle-bin-route-fixture", inject: ["webServer"],
		apply: (c) => registerRecycleBinRoute(c, { ctx: c, async list() { lists++; return []; }, async delete() {}, async restore() {} }) });
	await bin.await();

	const cookie = await host.signIn();
	const client = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
	const header = client.match(/"(X-Dsh-[^"]*Enhanced)": "1"/)[1];
	const call = (path, { headers = {}, method = "GET", body } = {}) => fetch(origin + path, { method, redirect: "manual", headers, body });
	// fetch() drops a Host header (forbidden name); node:http sends it.
	const foreign = (path, headers) => new Promise((resolve, reject) => {
		const req = request(origin + path, { headers: { ...headers, host: "other.invalid" } }, (res) => { res.resume(); resolve(res.statusCode); });
		req.on("error", reject); req.end();
	});

	const routes = [["/dsh-enhanced/process", 200], ["/dsh-enhanced/recycle-bin", 200], ["/dsh-enhanced/compaction", 200],
		["/dsh-enhanced/ui-preferences", 200], ["/show-image?path=/fixture.png", 422]];
	for (const [path, ok] of routes) {
		const signed = { cookie, [header]: "1" };
		assert.equal((await call(path, { headers: { [header]: "1" } })).status, 401, path + " without a sign-in");
		assert.equal((await call(path, { headers: { ...signed, cookie: cookie + "tampered" } })).status, 401, path + " with a tampered cookie");
		assert.ok([401, 403].includes(await foreign(path, signed)), path + " for a foreign host");
		assert.equal((await call(path, { headers: { ...signed, "sec-fetch-site": "cross-site" } })).status, 403, path + " cross-site");
		assert.equal((await call(path, { headers: signed })).status, ok, path + " signed in");
	}
	// Controls also need the custom header, which a form or link cannot send.
	for (const path of ["/dsh-enhanced/process", "/dsh-enhanced/recycle-bin"]) {
		assert.equal((await call(path, { headers: { cookie } })).status, 403, path + " without the custom header");
		assert.equal((await call(path, { headers: { cookie, "x-dsh-chat-enhanced": "1" } })).status, 403, path + " with the old header name");
	}
	// A stale shutdown is refused; nothing exits.
	const stale = await call("/dsh-enhanced/process", { method: "POST", headers: { cookie, [header]: "1", "content-type": "application/json" },
		body: JSON.stringify({ action: "shutdown", pid: process.pid, boot: -1 }) });
	assert.equal(stale.status, 409);
	assert.equal(reads, 1, "only the signed-in image request reaches the filesystem");
	assert.equal(lists, 1, "only the signed-in Recycle Bin request lists anything");
	console.log("PASS DSH's sign-in admits enhanced's routes: no, tampered or foreign sign-in and cross-site requests stop before any work; controls also need the custom header");

	const video = "/api/dsh-enhanced.presented-media?sessionId=session-video&seq=14&index=";
	const ranged = { cookie, range: "bytes=2-5" };
	assert.equal((await call(video + "0", { headers: { range: ranged.range } })).status, 401);
	assert.equal((await call(video + "0", { headers: { ...ranged, cookie: cookie + "tampered" } })).status, 401);
	assert.equal(eventReads, 0, "signed-out requests cannot look up presentations");
	const part = await call(video + "0", { headers: ranged });
	assert.equal(part.status, 206);
	assert.equal(part.headers.get("content-type"), "video/mp4");
	assert.equal(part.headers.get("content-range"), "bytes 2-5/10");
	assert.equal(await part.text(), "2345");
	const head = await call(video + "0", { method: "HEAD", headers: { cookie } });
	assert.equal(head.status, 200);
	assert.equal(head.headers.get("content-length"), "10");
	assert.equal(head.body, null);
	assert.equal((await call(video + "0", { headers: { cookie, range: "bytes=100-" } })).status, 416);
	for (const index of [1, 2, 3, 6]) {
		assert.equal((await call(video + index, { headers: ranged })).status, 404);
	}
	assert.equal((await call(video + "0&view=download", { headers: { cookie } })).status, 400);
	assert.equal(head.headers.get("content-disposition"), null);
	assert.equal((await call(video + "0&view=poster", { headers: { cookie } })).status, 404, "a broken MP4 cannot produce a thumbnail");
	assert.equal((await call(video + "4&view=poster", { headers: { cookie } })).status, 404);
	const audioPart = await call(video + "4", { headers: { cookie, range: "bytes=0-3" } });
	assert.equal(audioPart.status, 206);
	assert.equal(audioPart.headers.get("content-type"), "audio/wav");
	assert.equal(await audioPart.text(), "RIFF");
	const audioHead = await call(video + "4", { method: "HEAD", headers: { cookie } });
	assert.equal(audioHead.status, 200);
	assert.equal(audioHead.headers.get("content-type"), "audio/wav");
	assert.equal(audioHead.headers.get("accept-ranges"), "bytes");
	const audioTail = await call(video + "4", { headers: { cookie, range: "bytes=-4", "sec-fetch-dest": "audio" } });
	assert.equal(audioTail.status, 206);
	assert.equal(audioTail.headers.get("content-range"), "bytes 5-8/9");
	assert.equal(await audioTail.text(), "WAVE");
	// Smaller copies for remote devices belong to the remote layer now; this route serves originals with standard validators.
	assert.equal((await call(video + "5&view=audio-preview", { headers: { cookie } })).status, 400);
	const validated = await call(video + "5", { method: "HEAD", headers: { cookie } });
	assert.match(validated.headers.get("etag") ?? "", /^W\/"[0-9a-f]+-[0-9a-f]+-[0-9a-f]+"$/);
	assert.ok(!Number.isNaN(Date.parse(validated.headers.get("last-modified") ?? "")));
	assert.deepEqual(Buffer.from(await (await call(video + "5", { headers: { cookie } })).arrayBuffer()), wav);
	assert.equal((await call(video + "x", { headers: ranged })).status, 400);
	assert.equal((await call(video.replace("seq=14", "seq=15") + "0", { headers: ranged })).status, 404);
	assert.equal(await (await call(video + "0&path=" + encodeURIComponent(outside), { headers: ranged })).text(), "2345");
	console.log("PASS presented audio and video use the owner-authenticated event and workspace, with bounded byte ranges; a presentation's coordinates win over a path");

	// The side panel's player names a workspace file by path: the same sign-in, workspace and media-type checks, no presentation lookup.
	const byPath = "/api/dsh-enhanced.presented-media?sessionId=session-video&path=";
	assert.equal((await call(byPath + encodeURIComponent(final), { headers: { range: ranged.range } })).status, 401);
	const lookups = eventReads;
	const named = await call(byPath + encodeURIComponent(final), { headers: ranged });
	assert.equal(named.status, 206);
	assert.equal(named.headers.get("content-range"), "bytes 2-5/10");
	assert.equal(await named.text(), "2345");
	assert.equal((await (await call(byPath + encodeURIComponent(audio), { headers: { cookie, range: "bytes=0-3" } })).text()), "RIFF");
	assert.equal(eventReads, lookups, "a path request reads no presentation");
	assert.equal((await call(byPath + encodeURIComponent(outside), { headers: ranged })).status, 404, "a file outside the workspace");
	assert.equal((await call(byPath + encodeURIComponent(join(workspaceRoot, "link", "outside.mp4")), { headers: ranged })).status, 404, "a link out of the workspace");
	assert.equal((await call(byPath + encodeURIComponent(join(workspaceRoot, "notes.txt")), { headers: ranged })).status, 404, "a file that is not audio or video");
	assert.equal((await call(byPath, { headers: ranged })).status, 400, "an empty path");
	console.log("PASS the side panel's path form streams only workspace audio and video, signed in, with byte ranges");
} finally {
	await host.dispose();
}
