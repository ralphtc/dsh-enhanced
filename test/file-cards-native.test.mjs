// File cards on DSH's own file service: players, downloads and the "open with" list.
// The real workspace-files, session and filesystem services run in a disposable
// DSH_HOME, so a change of their contract shows up here.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { bootNativeWebHost } from "./native-web-host.mjs";
import { createSession } from "./support/session-data.mjs";
import { distinctApps, registerFileApps } from "../lib/file-apps.js";
import { registerPresentedMedia } from "../lib/presented-media.js";

const host = await bootNativeWebHost();
const { ctx, origin, imp } = host;
try {
	const mount = async (name, config) => { const plugin = await imp("@deepseek-ai/" + name); await ctx.plugin(plugin.default ?? plugin, config).await(); };
	const work = join(process.env.DSH_HOME, "work"), outside = join(process.env.DSH_HOME, "outside");
	mkdirSync(work); mkdirSync(outside);
	const game = join(work, 'my "game" é.html'), clip = join(work, "clip.mp4"), archive = join(outside, "all.zip"), far = join(outside, "far.mp4");
	const large = Buffer.alloc(40 * 1024 * 1024, 7); // Past DSH's own 32 MB limit for a whole-file read.
	writeFileSync(game, "<h1>game</h1>"); writeFileSync(clip, "0123456789"); writeFileSync(archive, large); writeFileSync(far, "far");
	symlinkSync(outside, join(work, "link"), "dir");

	await mount("dsh-session-store"); await mount("dsh-session-data-persisted"); await mount("dsh-session-projection");
	await mount("dsh-fs-local", {});
	await mount("dsh-sandbox-policy", { mode: "workspace-write", workspaceRoot: work });
	await mount("dsh-typert-registry");
	await mount("dsh-api-workspace-files", { nativeOpen: true });
	const session = await createSession(ctx, "cards", { meta: { cwd: work } });
	const files = [{ path: game }, { path: clip }, { path: archive }, { path: far }, { path: join(work, "gone.txt") }, { path: "clip.mp4" }];
	ctx.reflect.provide("sessionQuery", { async readEvent({ sessionId, seq }) {
		if (sessionId !== session.id || seq !== 3) throw new Error("Event not found.");
		return { target: { type: "deliverables/presented", data: { files } } };
	} });
	await ctx.plugin({ name: "file-cards-fixture", apply: registerPresentedMedia }).await();

	const cookie = await host.signIn();
	const base = origin + "/api/dsh-enhanced.presented-media?sessionId=" + session.id;
	const get = (query, headers = {}, method = "GET") => fetch(base + query, { method, headers: { cookie, ...headers } });
	const at = index => "&seq=3&index=" + index;

	const part = await get(at(1), { range: "bytes=2-5" });
	assert.deepEqual([part.status, part.headers.get("content-type"), await part.text()], [206, "video/mp4", "2345"]);
	assert.equal((await get(at(5))).status, 200, "a path relative to the session's folder");
	assert.equal(await (await get("&path=" + encodeURIComponent(clip))).text(), "0123456789", "the side panel's player");
	assert.equal((await get(at(3))).status, 404, "a player outside the workspace");
	assert.equal((await get("&path=" + encodeURIComponent(join(work, "link", "far.mp4")))).status, 404, "a link out of the workspace");
	assert.equal((await get(at(0))).status, 404, "a page is no player");
	console.log("PASS players stream workspace media through DSH's current file service");

	const saved = await get(at(0) + "&view=download");
	assert.equal(saved.status, 200);
	assert.equal(saved.headers.get("content-type"), "application/octet-stream", "a downloaded page never opens on DSH's own address");
	assert.equal(saved.headers.get("content-disposition"), `attachment; filename="my _game_ _.html"; filename*=UTF-8''my%20%22game%22%20%C3%A9.html`);
	assert.equal(await saved.text(), "<h1>game</h1>");
	assert.equal((await fetch(base + at(0) + "&view=download")).status, 401, "a download needs the sign-in");
	assert.equal((await get(at(4) + "&view=download", {}, "HEAD")).status, 404, "a file that is gone");
	assert.equal((await get("&path=" + encodeURIComponent(work) + "&view=download", {}, "HEAD")).status, 404, "a folder");
	assert.equal(await (await get("&view=download&path=" + encodeURIComponent(game))).text(), "<h1>game</h1>", "from the side panel");

	const head = await get(at(2) + "&view=download", {}, "HEAD");
	assert.deepEqual([head.status, head.headers.get("content-length")], [200, String(large.length)]);
	const whole = Buffer.from(await (await get(at(2) + "&view=download")).arrayBuffer());
	assert.ok(whole.equals(large), "a file past DSH's whole-file limit, delivered from outside the workspace");
	const tag = head.headers.get("etag");
	assert.match(tag, /^"/, "browsers resume only with a strong tag");
	const rest = await get(at(2) + "&view=download", { range: "bytes=" + (large.length - 5) + "-", "if-range": tag });
	assert.deepEqual([rest.status, (await rest.arrayBuffer()).byteLength], [206, 5]);
	const changed = await get(at(1) + "&view=download", { range: "bytes=5-", "if-range": '"older"' });
	assert.deepEqual([changed.status, await changed.text()], [200, "0123456789"], "a changed file is sent again in full");
	console.log("PASS downloads keep name and bytes at any size, resume, and need the sign-in");

	// Chrome registers two entries for one app on Linux; DSH's menus then show it twice.
	const app = (id, name, icon, preferred = false) => ({ id, name, default: preferred, icon });
	const listed = [app("/a/one.desktop", "Browser", "icon"), app("/a/two.desktop", "Browser", "icon", true), app("/a/other.desktop", "Browser", "other"), app("/a/text.desktop", "Text Editor", null)];
	assert.deepEqual(distinctApps(listed).map(row => row.id), ["/a/two.desktop", "/a/other.desktop", "/a/text.desktop"]);
	assert.equal(distinctApps(undefined), undefined);
	const service = ctx.desktopFiles, signal = new AbortController().signal;
	Reflect.set(service, "fileApplications", async () => listed);
	assert.equal((await service.applications({ path: game }, signal)).length, 4);
	const fiber = ctx.plugin({ name: "file-apps-fixture", apply: registerFileApps });
	await fiber.await();
	assert.deepEqual((await ctx.desktopFiles.applications({ path: game }, signal)).map(row => row.id), ["/a/two.desktop", "/a/other.desktop", "/a/text.desktop"]);
	await assert.rejects(ctx.desktopFiles.applications({ path: "" }, signal), /non-empty/, "DSH's own checks still run");
	await fiber.dispose();
	assert.equal((await ctx.desktopFiles.applications({ path: game }, signal)).length, 4, "removed with the plugin");
	console.log("PASS one row per app in every open-with menu");
	assert.equal(readFileSync(clip, "utf8"), "0123456789");
} finally {
	await host.dispose();
}
