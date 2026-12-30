import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { createVideoPosters, createVideoSizes } from "./video-poster.js";

const ROUTE = "/api/dsh-enhanced.presented-media";
const TYPES = new Map([
	[".mp4", "video/mp4"], [".webm", "video/webm"],
	[".mp3", "audio/mpeg"], [".m4a", "audio/mp4"], [".aac", "audio/aac"], [".wav", "audio/wav"],
	[".ogg", "audio/ogg"], [".oga", "audio/ogg"], [".opus", "audio/ogg"], [".flac", "audio/flac"]
]);

function coordinate(value) {
	return /^\d+$/.test(value ?? "") && Number.isSafeInteger(Number(value)) ? Number(value) : undefined;
}

/** Return a single byte range, false for an unsatisfiable range, or null for the full file. */
function byteRange(header, size) {
	const match = /^bytes=(\d*)-(\d*)$/.exec((header ?? "").trim());
	if (!match || (!match[1] && !match[2])) return null;
	const [, first, last] = match;
	const start = first ? Number(first) : Math.max(0, size - Number(last));
	const end = first && last ? Math.min(size - 1, Number(last)) : size - 1;
	return start <= end && start < size ? { start, end } : false;
}

/** The session's local folders and the file's verified path. DSH 0.4 takes a location; earlier versions take one root and a path. */
async function locate(ctx, scope, path, signal) {
	if (!Array.isArray(scope.roots)) {
		return { roots: [scope.workspaceRoot], absolutePath: (await ctx.workspaceFiles.stat(scope, path, signal)).absolutePath };
	}
	const roots = scope.roots.filter(root => root.host.kind === "local").map(root => root.rootDir);
	// A relative path does not say which of several folders it means.
	if (!roots.length || (roots.length > 1 && !isAbsolute(path))) return { roots };
	return { roots, absolutePath: (await ctx.workspaceFiles.stat(scope, { path: resolve(roots[0], path) }, signal)).absolutePath };
}

async function insideOne(roots, localPath) {
	for (const root of roots) {
		const fromRoot = relative(await realpath(root), localPath);
		if (fromRoot && fromRoot !== ".." && !fromRoot.startsWith(".." + sep) && !isAbsolute(fromRoot)) return true;
	}
	return false;
}

/** Keep the file's own name, also in browsers that only read the plain form. */
function attachment(path) {
	const name = basename(path);
	const encoded = encodeURIComponent(name).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
	return `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, "_")}"; filename*=UTF-8''${encoded}`;
}

/**
 * Stream one file of a session: the file a durable presentation names (`seq` and `index`), or one named
 * by `path` for the side panel. Players get audio and video inside the workspace. `view=download` saves
 * any file DSH lets the session's owner read, at any size.
 */
async function presentedMedia(ctx, request, videoPoster, videoSize = null) {
	const query = new URL(request.url).searchParams;
	const sessionId = query.get("sessionId");
	const seq = coordinate(query.get("seq"));
	const index = coordinate(query.get("index"));
	const named = query.get("path");
	const view = query.get("view");
	const byPath = named !== null && !query.has("seq") && !query.has("index");
	if (!sessionId || (byPath ? named === "" : seq === undefined || index === undefined) || (view !== null && view !== "poster" && view !== "download")) {
		return new Response(null, { status: 400 });
	}

	const missing = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
	const { signal } = request;
	let file;
	try {
		let path = named;
		if (!byPath) {
			const { target } = await ctx.sessionQuery.readEvent({ sessionId, seq, before: 0, after: 0 }, signal);
			const files = target.type === "deliverables/presented" ? target.data?.files : null;
			path = Array.isArray(files) ? files[index]?.path : null;
		}
		if (typeof path !== "string") return missing();
		const download = view === "download";
		const mime = TYPES.get(extname(path).toLowerCase()) ?? (download ? "application/octet-stream" : null);
		if (!mime) return missing();
		if (view === "poster" && !mime.startsWith("video/")) return missing();

		const scope = await ctx.workspaceFiles.scopeOf(sessionId, signal);
		if (!scope) return missing();
		const { roots, absolutePath } = await locate(ctx, scope, path, signal);
		if (!absolutePath || ctx.fs.processPathFromHostPath(absolutePath) !== absolutePath) return missing();
		const localPath = await realpath(absolutePath);
		if (!download && !await insideOne(roots, localPath)) return missing();

		signal.throwIfAborted();
		file = await open(localPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
		const info = await file.stat();
		if (!info.isFile()) return missing();
		if (process.platform === "linux" && await realpath("/proc/self/fd/" + file.fd) !== localPath) return missing();
		if (view === "poster") {
			const key = JSON.stringify([localPath, info.dev, info.ino, info.size, info.mtimeMs]);
			const poster = await videoPoster(key, file.fd, mime);
			return poster ? new Response(request.method === "HEAD" ? null : poster, { headers: {
				"Content-Type": "image/jpeg", "Content-Length": String(poster.length), "Cache-Control": "private, no-cache",
				"X-Content-Type-Options": "nosniff"
			} }) : missing();
		}
		// Standard validators let any cache in front of DSH (a proxy keeping smaller copies, say) tell a changed file.
		// Browsers resume an interrupted download only with a strong tag.
		const tag = `"${info.ino.toString(16)}-${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
		const headers = { "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
			"ETag": download ? tag : "W/" + tag, "Last-Modified": new Date(info.mtimeMs).toUTCString(),
			...(download ? { "Content-Disposition": attachment(absolutePath) } : {}) };
		// The display size lets a player reserve its frame before any picture arrives.
		if (videoSize && mime.startsWith("video/") && request.method === "HEAD") {
			const key = JSON.stringify([localPath, info.dev, info.ino, info.size, info.mtimeMs]);
			const shape = await videoSize(key, file.fd, mime);
			if (shape) { headers["X-Media-Width"] = String(shape.width); headers["X-Media-Height"] = String(shape.height); }
		}
		const size = info.size;
		// A file that changed since the first part is sent again in full.
		const known = request.headers.get("if-range");
		const range = known && known !== headers.ETag && known !== headers["Last-Modified"] ? null : byteRange(request.headers.get("range"), size);
		if (range === false) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": "bytes */" + size } });
		const { start, end } = range ?? { start: 0, end: size - 1 };
		headers["Content-Type"] = mime;
		headers["Content-Length"] = String(end - start + 1);
		if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
		const status = range ? 206 : 200;
		if (request.method === "HEAD" || size === 0) return new Response(null, { status, headers });
		const stream = file.createReadStream({ start, end, signal });
		file = undefined; // The stream closes the descriptor when it ends or is cancelled.
		const body = Readable.toWeb(stream, { strategy: { highWaterMark: stream.readableHighWaterMark, size: chunk => chunk.byteLength } });
		return new Response(body, { status, headers });
	} catch {
		signal.throwIfAborted();
		return missing();
	} finally {
		await file?.close();
	}
}

export function registerPresentedMedia(ctx) {
	ctx.inject?.(["connection", "sessionQuery", "workspaceFiles", "fs"], scope => {
		const videoPoster = createVideoPosters();
		const videoSize = createVideoSizes();
		// Connection exact routes require an authenticated owner.
		scope.connection.fetch.register({
			path: ROUTE, methods: ["GET", "HEAD"], requestBody: "buffered",
			fetch: request => presentedMedia(scope, request, videoPoster, videoSize)
		});
	});
}
