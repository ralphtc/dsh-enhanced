// The media route's display-size probe (pixel aspect and rotation applied) and restart-log rotation.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVideoSizes } from "../lib/video-poster.js";

const dir = mkdtempSync(join(tmpdir(), "dshe-video-size-"));
try {
	const make = (name, filter, extra = []) => {
		const out = join(dir, name);
		const r = spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=" + filter + ":d=0.2", ...extra, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y", out]);
		assert.equal(r.status, 0, String(r.stderr));
		return out;
	};
	const sizes = createVideoSizes();
	const probe = async (file, mime = "video/mp4") => { const f = await open(file); try { return await sizes(file, f.fd, mime); } finally { await f.close(); } };
	assert.deepEqual(await probe(make("landscape.mp4", "320x180")), { width: 320, height: 180 });
	assert.deepEqual(await probe(make("portrait.mp4", "180x320")), { width: 180, height: 320 });
	const rotated = join(dir, "rotated.mp4");
	assert.equal(spawnSync("ffmpeg", ["-loglevel", "error", "-display_rotation:v:0", "90", "-i", make("plain.mp4", "320x180"), "-c", "copy", "-y", rotated]).status, 0);
	assert.deepEqual(await probe(rotated), { width: 180, height: 320 }, "rotation swaps the sides");
	const bogus = join(dir, "bogus.mp4"); writeFileSync(bogus, "not a video");
	assert.equal(await probe(bogus), null, "an unreadable file reports no size");
	console.log("PASS video display size: landscape, portrait, rotated and unreadable");

	const { rotateRestartLog } = await import("../lib/index.js");
	const log = join(dir, "dsh-restart.log");
	writeFileSync(log, "x".repeat(100));
	rotateRestartLog(log, 1000);
	assert.ok(existsSync(log) && !existsSync(log + ".1"), "a small log stays");
	writeFileSync(log, "y".repeat(2000));
	rotateRestartLog(log, 1000);
	assert.ok(!existsSync(log) && statSync(log + ".1").size === 2000, "a large log moves to .1");
	rotateRestartLog(join(dir, "missing.log"), 1000);
	console.log("PASS restart log: kept below the limit, moved to .1 above it, missing file ignored");
} finally { rmSync(dir, { recursive: true, force: true }); }
