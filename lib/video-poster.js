import { spawn } from "node:child_process";

const MAX_BYTES = 512 * 1024;
const SCALE = "scale=w='max(1,round(min(720,720*dar)))':h='max(1,round(min(720,720/dar)))',setsar=1";

function firstFrame(fd, mime) {
	return new Promise(resolve => {
		const mp4 = mime === "video/mp4";
		// The decoder receives only the already-open file. Seeking through fd: also
		// supports MP4s whose index is at the end, without allowing secondary inputs.
		const child = spawn("ffmpeg", [
			"-loglevel", "error", "-nostdin", "-max_alloc", "67108864", "-threads", "1", "-filter_threads", "1",
			"-protocol_whitelist", "fd", ...(mp4 ? ["-enable_drefs", "0"] : []), "-fd", "0",
			"-f", mp4 ? "mov" : "matroska", "-i", "fd:", "-map", "0:v:0", "-an", "-sn", "-frames:v", "1",
			"-vf", SCALE, "-pix_fmt", "yuvj444p", "-q:v", "4", "-c:v", "mjpeg", "-f", "image2pipe", "pipe:1"
		], { stdio: [fd, "pipe", "ignore"], timeout: 6000, killSignal: "SIGKILL", windowsHide: true });
		const chunks = [];
		let bytes = 0;
		child.stdout.on("data", chunk => {
			bytes += chunk.length;
			if (bytes > MAX_BYTES) child.kill("SIGKILL");
			else chunks.push(chunk);
		});
		child.once("error", () => resolve(null));
		child.once("close", code => resolve(code === 0 && bytes > 0 && bytes <= MAX_BYTES ? Buffer.concat(chunks, bytes) : null));
	});
}

/** Share in-flight thumbnails and cap CPU work and memory for long chats. */
export function createVideoPosters() {
	const cache = new Map();
	let queued = 0;
	let tail = Promise.resolve();
	return (key, fd, mime) => {
		const previous = cache.get(key);
		if (previous) return previous;
		if (queued >= 12) return null;
		queued++;
		const task = tail.then(() => firstFrame(fd, mime)).catch(() => null).then(poster => {
			queued--;
			if (!poster && cache.get(key) === task) cache.delete(key);
			return poster;
		});
		tail = task;
		cache.set(key, task);
		if (cache.size > 32) cache.delete(cache.keys().next().value);
		return task;
	};
}

function probeSize(fd, mime) {
	return new Promise(resolve => {
		const mp4 = mime === "video/mp4";
		const child = spawn("ffprobe", [
			"-loglevel", "error", "-protocol_whitelist", "fd", ...(mp4 ? ["-enable_drefs", "0"] : []),
			"-f", mp4 ? "mov" : "matroska", "-select_streams", "v:0",
			"-show_entries", "stream=width,height,sample_aspect_ratio:stream_side_data=rotation", "-of", "json", "fd:"
		], { stdio: [fd, "pipe", "ignore"], timeout: 4000, killSignal: "SIGKILL", windowsHide: true });
		let out = "";
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", chunk => { if (out.length < 16384) out += chunk; });
		child.once("error", () => resolve(null));
		child.once("close", code => {
			try {
				const stream = code === 0 ? JSON.parse(out).streams?.[0] : null;
				let width = Number(stream?.width), height = Number(stream?.height);
				if (!(width > 0 && height > 0)) return resolve(null);
				const [sarW, sarH] = String(stream.sample_aspect_ratio ?? "1:1").split(":").map(Number);
				if (sarW > 0 && sarH > 0) width = width * sarW / sarH;
				const rotation = Math.abs(Number(stream.side_data_list?.find(d => d.rotation !== undefined)?.rotation ?? 0)) % 180;
				if (rotation === 90) [width, height] = [height, width];
				resolve({ width: Math.round(width), height: Math.round(height) });
			} catch { resolve(null); }
		});
	});
}

/** Display size of a video (pixel aspect and rotation applied), cached by file identity; null when unknown. */
export function createVideoSizes() {
	const cache = new Map();
	return (key, fd, mime) => {
		if (cache.has(key)) return cache.get(key);
		const task = probeSize(fd, mime).catch(() => null);
		cache.set(key, task);
		if (cache.size > 256) cache.delete(cache.keys().next().value);
		return task;
	};
}
