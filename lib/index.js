import { createIdleGuard, admit } from "./activity.js";
import { qualityPreferences, registerFeatureTool, registerUiPreferences, registerFeature, featurePreferences } from "./ui-preferences.js";
import { registerDeliverables } from "./deliverable-checks.js";
import { registerProgress } from "./progress.js";
import { registerVerification } from "./verification.js";
import { registerCheckOutput } from "./check-output.js";
import { scopeKey } from "./scope.js";
import * as sessionStore from "@deepseek-ai/dsh-session-store";
import { registerTaskQuality } from "./task-quality.js";
import { dirname, join as pathJoin } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync, appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { launchProcess } from "./restart-process.js";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { extractPdfText, MAX_INPUT as PDF_MAX_BYTES } from "./pdf.js";
import { recycleBinPlugin } from "./recycle-bin.js";
import { authorizeControl, registerProcessControls, authorizeBrowser } from "./process-controls.js";
import { compactionRegistry, nativePressure } from "./compaction.js";
import { manualOperations } from "./compaction-manual.js";
import { CEILING_MAX, CEILING_MIN, compactionPreferencesPlugin, preferenceSnapshot, savePreferences, requirePreferenceStore } from "./compaction-preferences.js";
import { registerContinuation } from "./continuation.js";
import { registerVisualContext } from "./visual-context.js";
import { registerImageBudgetRecovery } from "./image-budget.js";
import { registerEditChecks, editCheckOptions } from "./edit-checks.js";
import { registerCompletion } from "./completion.js";
import { registerEditHints } from "./edit-hints.js";
import { registerProjectChecks } from "./project-checks.js";
import { registerReviewCommand } from "./review.js";
import { registerTurnUndo } from "./turn-undo.js";
import { registerSubagentLimits } from "./subagent-limits.js";
import { registerUserWords } from "./user-words.js";
import { registerAnsweredMessages } from "./answered-messages.js";
import { registerUnreadCalls } from "./unread-calls.js";
import { registerChatMode } from "./chat-mode.js";
import { registerModelResidency } from "./model-residency.js";
import { registerPresentedMedia } from "./presented-media.js";
import { registerFileApps } from "./file-apps.js";
import { registerVisuals } from "./visuals.js";

const name = "dsh-enhanced";
const inject = ["tools", "webServer", "fs", "workingDirectory"];
const MAX_BYTES = 15 * 1024 * 1024;
const PDF_PAGE_CHARS = 60000; // per read_pdf call; the model pages through longer documents

/** Split the extractor's "=== Page N ===" text back into per-page strings. */
function splitPages(text, count) {
	const pages = new Array(count).fill("");
	const re = /^=== Page (\d+) ===\n/gm;
	const marks = [];
	let m;
	while ((m = re.exec(text)) !== null) marks.push({ page: Number(m[1]), start: m.index, body: re.lastIndex });
	for (let i = 0; i < marks.length; i++) {
		const end = i + 1 < marks.length ? marks[i + 1].start : text.length;
		if (marks[i].page >= 1 && marks[i].page <= count) pages[marks[i].page - 1] = text.slice(marks[i].body, end).replace(/\n+$/, "");
	}
	return pages;
}

/** Magic-byte sniff: PNG, JPEG, GIF, WebP, AVIF. Anything else is rejected. */
function sniffMime(b) {
	if (b === null || b === undefined || b.length < 12) return null;
	if (b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) return "image/png";
	if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "image/jpeg";
	if (b[0] === 71 && b[1] === 73 && b[2] === 70 && b[3] === 56) return "image/gif";
	if (b[0] === 82 && b[1] === 73 && b[2] === 70 && b[3] === 70 && b[8] === 87 && b[9] === 69 && b[10] === 66 && b[11] === 80) return "image/webp";
	if (b.length >= 16 && b[4] === 102 && b[5] === 116 && b[6] === 121 && b[7] === 112) {
		// ISO base media ("ftyp" box): an AV1 image carries the major brand
		// "avif"/"avis", or a generic brand with "avif" as first compatible brand.
		const isAvif = (off) => b[off] === 97 && b[off + 1] === 118 && b[off + 2] === 105 && b[off + 3] === 102;
		if ((b[8] === 97 && b[9] === 118 && b[10] === 105 && (b[11] === 102 || b[11] === 115)) || isAvif(12)) return "image/avif";
	}
	return null;
}

// All registrations share one restart state per process. Cards from a previous boot are stale.
const restartState = {
	pid: process.pid,
	boot: Date.now(), // ≈process start; a constant per process (the card's identity)
	pending: new Map(), // request id -> { reason, at }
	consumed: new Set(), // request ids the user clicked in THIS process
	inFlight: false,
	spawner: spawnReplacement, // test-overridable
	finisher: defaultFinisher // test-overridable
};

function restartLogDir() {
	const root = typeof process.env.DSH_HOME === "string" && process.env.DSH_HOME !== ""
		? process.env.DSH_HOME
		: pathJoin(homedir(), ".dsh");
	return pathJoin(root, "logs");
}

/** Each restart appends to one log: past `maxBytes`, keep it as `.1` (replacing the older one) and start fresh.
 * The running process keeps writing to its renamed file until it exits. */
export function rotateRestartLog(logPath, maxBytes = 8 * 1024 * 1024) {
	try {
		if (statSync(logPath).size > maxBytes) renameSync(logPath, logPath + ".1");
	} catch { /* no log yet, or it could not be renamed: keep appending */ }
}

/** Start the trampoline outside this process's managed scope. Resolve only
 * after exec is acknowledged; rejection leaves the live DSH process untouched.
 * Preserve Node flags, empty argv entries, cwd and environment exactly. */
async function spawnReplacement({ guarded=false, oldPid = process.pid, preferSystemd, execArgv = process.execArgv } = {}) {
	const argv = process.argv;
	if (!Array.isArray(argv) || argv.length < 2 || argv.slice(1).some(a => typeof a !== "string" || a.includes("\u0000")) || !argv[1]) {
		throw new Error("could not reconstruct this process's command line; restart dsh from a terminal instead");
	}
	const logDir = restartLogDir();
	mkdirSync(logDir, { recursive: true });
	const logPath = pathJoin(logDir, "dsh-restart.log");
	rotateRestartLog(logPath);
	const dshArgs = [...execArgv, ...argv.slice(1)];
	const command = process.execPath + " " + dshArgs.join(" ");
	const trampolinePath = pathJoin(dirname(fileURLToPath(import.meta.url)), "restart-trampoline.js");
	const token=guarded ? randomUUID() : undefined;
	const permit=guarded ? logPath+"."+token : undefined;
	const result = await launchProcess({
		command: process.execPath,
		args: [trampolinePath, String(oldPid), logPath, ...dshArgs],
		cwd: process.cwd(), env: { ...process.env, ...(permit ? {DSH_ENHANCED_PERMIT:token} : {}), ...(preferSystemd === false ? { DSH_ENHANCED_DIRECT_RESTART: "1" } : {}) }, logPath,
		unit: "dsh-enhanced-restart-" + oldPid + "-" + randomUUID().slice(0, 8),
		...(preferSystemd === undefined ? {} : { preferSystemd })
	});
	appendFileSync(logPath, "\n[restart] trampoline accepted via " + result.via + ": old pid " + oldPid + "\n");
	return { permit, pid: result.pid, logPath, command };
}

// Allow graceful teardown before forcing exit. The replacement waits for this PID to disappear.
function defaultFinisher() {
	try { process.kill(process.pid, "SIGTERM"); } catch (err) { /* best effort */ }
	setTimeout(() => {
		try { process.exit(0); } catch (err) { /* best effort */ }
	}, 2500);
}

function apply(ctx, config = {}) {
	// Cache only versioned documents within a known session and permission scope.
	const pdfCache = new Map();
	ctx.inject?.(["systemPrompt"], scope => {
		registerFeature(scope, "imageGuidance", () => scope.systemPrompt.section({
			name: "ui:dsh-enhanced-image-replies",
			order: scope.systemPrompt.getSectionOrder("DELIVERABLE_FILE_REFERENCES") + 1,
			text: "When the user requests an image or preview, show the selected result in your final reply with ![Description](</actual/saved/path.png>) on a line of its own, with a blank line before and after it, never inside a sentence or list item. A present card is optional and cannot replace the preview.",
			retirement: "The dsh-enhanced image reply guidance no longer applies."
		}));
	});
	registerModelResidency(ctx, config.modelResidency, { sendJson });
	registerPresentedMedia(ctx);
	registerFileApps(ctx);
	registerVisuals(ctx);
	let chat;
	try { chat = registerChatMode(ctx); }
	catch (error) { ctx.logger?.warn?.("dsh-enhanced: Chat conversations are unavailable: " + error.message); }
	ctx.plugin(recycleBinPlugin, { ownFolder: chat?.ownFolder });
	ctx.effect(requirePreferenceStore, "dsh-enhanced compaction preference admission");
	ctx.plugin(compactionPreferencesPlugin);
	registerUiPreferences(ctx, { sendJson, readBody, editChecksAllowed: editCheckOptions(config.editChecks).enabled });
	registerContinuation(ctx, { sendJson, readBody });
	registerUserWords(ctx);
	registerTaskQuality(ctx, sessionStore.appendPluginRecord);
	registerProgress(ctx);
	registerDeliverables(ctx);
	registerVerification(ctx,sendJson);
	registerCheckOutput(ctx);
	registerAnsweredMessages(ctx, () => {
		const mode = featurePreferences().answeredNote;
		return mode === "profile" ? config.answeredNote : mode;
	});
	registerUnreadCalls(ctx);
	registerVisualContext(ctx);
	const imageRecovery = registerImageBudgetRecovery(ctx);
	const editChecks = registerEditChecks(ctx, config.editChecks);
	registerEditHints(ctx);
	registerProjectChecks(ctx);
	registerTurnUndo(ctx, { sendJson, readBody });
	registerReviewCommand(ctx);
	registerCompletion(ctx, { sendJson });
	registerSubagentLimits(ctx, { sendJson, readBody });
	ctx.effect(() => ctx.webServer.register({
		auth: "required",
		kind: "exact",
		path: "/dsh-enhanced/chat",
		handler: (req, res) => {
			if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Use GET." });
			if (!authorizeControl(ctx, req, res, sendJson)) return;
			sendJson(res, chat ? 200 : 503, chat ? { ok: true, path: chat.home, workspaceId: chat.workspaceId ?? null } : { ok: false, error: "Chat conversations are unavailable on this host." });
		}
	}), "dsh-enhanced chat route");
	// readBytes rejects oversized files. Sniff the MIME type from the same bounded read.
	async function readVerified(rawPath, signal) {
		const opts = {};
		if (signal !== undefined) opts.signal = signal;
		const target = await ctx.fs.resolve(rawPath, opts);
		const info = await ctx.fs.stat(target, signal);
		if (info === null || info === undefined) throw new Error("file not found: " + rawPath);
		if (typeof info.type === "string" && info.type !== "file") throw new Error("not a regular file: " + rawPath);
		const size = typeof info.size === "number" ? info.size : 0;
		if (size === 0) throw new Error("file is empty: " + rawPath);
		if (size > MAX_BYTES) throw new Error("image is too large (" + size + " bytes; the limit is 15 MiB)");
		const bytes = await ctx.fs.readBytes(target, signal, MAX_BYTES);
		const mime = sniffMime(bytes);
		if (mime === null) throw new Error("unsupported image format (expected PNG, JPEG, GIF, WebP or AVIF): " + rawPath);
		return { target, bytes, size: bytes.length, mime };
	}

	registerFeatureTool(ctx, defineTool({
		name: "restart_dsh",
		description: "Invoke restart_dsh to offer the user a DSH process restart when required, for example after deploying a plugin that loads at startup. Finish all changes first, then call once as the turn's last action. Settings and presets normally hot-reload. Only the user's click restarts DSH. Never simulate the card, print its JSON or repeat the offer.",
		parameters: {
			reason: {
				type: "string",
				required: true,
				description: "One short sentence explaining why a restart is required."
			}
		},
		output: {
			schema: {
				type: "object",
				properties: {
					request: { type: "string", required: true },
					status: { type: "string", required: true },
					pid: { type: "number", required: true },
					boot: { type: "number", required: true }
				},
				additionalProperties: false
			},
			// The card parses the request ID and host signature from this text.
			render: (_args, value) => [{
				type: "text",
				text: "Restart request " + value.request + " (host " + value.pid + "/" + value.boot + ") offered in the chatlog: the user can click 'Restart DSH' or dismiss the card. The process keeps running its current code until the user clicks Restart — do not assume the restart has happened. The interactive card is shown separately in the conversation; do not print this result or reproduce it as JSON or a code block."
			}]
		},
		isConcurrencySafe: () => true,
		timeoutMs: 15000,
		execute: async (args) => {
			const a = args !== null && typeof args === "object" ? args : {};
			const reason = typeof a.reason === "string" ? a.reason.trim() : "";
			if (reason === "") throw new Error("restart_dsh requires a non-empty reason");
			const request = randomUUID();
			if (restartState.pending.size >= 64) {
				const oldest = restartState.pending.keys().next().value;
				if (oldest !== undefined) restartState.pending.delete(oldest);
			}
			restartState.pending.set(request, { reason: reason.slice(0, 400), at: Date.now() });
			return { request, status: "offered", pid: process.pid, boot: restartState.boot };
		}
	}));

	// The native text reader cannot decode PDF attachments.
	registerFeatureTool(ctx, defineTool({
		name: "read_pdf",
		description: "Read PDF text by page. Continue with first_page=next_page when capped. Image-only pages return empty text, encrypted files are rejected, and layout is approximate.",
		parameters: {
			file_path: { type: "string", required: true, description: "Absolute path, or a path relative to the session workspace." },
			first_page: { type: "integer", description: "1-based first page to return (default 1)." },
			last_page: { type: "integer", description: "1-based last page to return (default: as many pages as fit in one result)." }
		},
		output: {
			schema: { type: "string" },
			render: (_args, value) => [{ type: "text", text: value }]
		},
		isConcurrencySafe: () => true,
		timeoutMs: 120000,
		execute: async (args, exec) => {
			const signal = exec?.signal;
			const raw = typeof args?.file_path === "string" ? args.file_path.trim() : "";
			if (raw === "") throw new Error("read_pdf requires a non-empty file_path");
			const cwd = exec?.agent !== undefined && ctx.workingDirectory !== undefined ? await ctx.workingDirectory.ensure(exec.agent, signal) : undefined;
			const target = await ctx.fs.resolve(raw, { ...(cwd !== undefined ? { cwd } : {}), ...(signal !== undefined ? { signal } : {}) });
			const info = await ctx.fs.stat(target, signal);
			if (info === null || info === undefined) throw new Error("cannot read \"" + raw + "\": not found");
			if (info.type !== "file") throw new Error("cannot read \"" + raw + "\": not a regular file");
			if (typeof info.size === "number" && info.size > PDF_MAX_BYTES) throw new Error("cannot read \"" + raw + "\": " + info.size + " bytes exceeds the 15 MiB PDF limit");
			const scope = scopeKey(ctx, exec?.agent?.session);
			const key = scope && target.targetKey && info.version != null
				? JSON.stringify([scope, cwd, target.targetKey, info.version, info.size]) : undefined;
			let doc = key ? pdfCache.get(key) : undefined;
			if (doc === undefined) {
				const bytes = await ctx.fs.readBytes(target, signal, PDF_MAX_BYTES);
				if (bytes.length < 5 || Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new Error("cannot read \"" + raw + "\": the file is not a PDF (missing %PDF- signature)");
				const result = extractPdfText(Buffer.from(bytes));
				doc = { pages: splitPages(result.text, result.pages), warnings: result.warnings, truncated: result.truncated, noText: result.noText };
			}
			if (key) {
				pdfCache.delete(key);
				pdfCache.set(key, doc);
				if (pdfCache.size > 8) pdfCache.delete(pdfCache.keys().next().value);
			}
			const total = doc.pages.length;
			if (total === 0) return "PDF " + (target.displayPath ?? raw) + " has no pages.";
			const first = Math.max(1, Math.min(total, Number.isInteger(args.first_page) ? args.first_page : 1));
			const last = Math.max(first, Math.min(total, Number.isInteger(args.last_page) ? args.last_page : total));
			const out = [];
			let used = 0;
			let page = first;
			for (; page <= last; page++) {
				const chunk = "=== Page " + page + " ===\n" + (doc.pages[page - 1] !== "" ? doc.pages[page - 1] : "(no text)");
				if (out.length > 0 && used + chunk.length > PDF_PAGE_CHARS) break;
				out.push(chunk.length > PDF_PAGE_CHARS ? chunk.slice(0, PDF_PAGE_CHARS) + "\n…[page truncated]…" : chunk);
				used += chunk.length;
			}
			const shownLast = page - 1;
			const header = "PDF " + (target.displayPath ?? raw) + ": pages " + first + "–" + shownLast + " of " + total + ".";
			const notes = [];
			if (shownLast < total) notes.push("next_page: " + (shownLast + 1));
			if (doc.noText) notes.push("No page has a text layer; the PDF is probably scanned and needs OCR.");
			if (doc.truncated) notes.push("The extractor stopped at its 512 KiB text cap; later pages may be missing.");
			const warn = doc.warnings.filter((w) => { const n = Number(/^page (\d+)/.exec(w)?.[1]); return !Number.isFinite(n) || (n >= first && n <= shownLast); }).slice(0, 10);
			if (warn.length > 0) notes.push("Warnings: " + warn.join("; "));
			return header + "\n\n" + out.join("\n\n") + (notes.length > 0 ? "\n\n" + notes.join("\n") : "");
		}
	}));

	// Image requests from the browser.

	const handler = async (req, res) => {
		if (req.method !== "GET" && req.method !== "HEAD") {
			res.writeHead(405);
			res.end();
			return;
		}
		if (!authorizeBrowser(ctx, req, res, sendJson)) return;
		let raw = "";
		try {
			const url = new URL(req.url ?? "/", "http://localhost");
			raw = url.searchParams.get("path") ?? "";
		} catch (err) {
			res.writeHead(400);
			res.end("bad request");
			return;
		}
		if (raw === "") {
			res.writeHead(400);
			res.end("no image path was provided");
			return;
		}
		try {
			const verified = await readVerified(raw, undefined);
			res.writeHead(200, {
				"Content-Type": verified.mime,
				"Content-Length": String(verified.bytes.length),
				"Cache-Control": "no-store"
			});
			if (req.method === "HEAD") {
				res.end();
				return;
			}
			res.end(Buffer.from(verified.bytes));
		} catch (err) {
			const message = err !== null && typeof err === "object" && typeof err.message === "string" && err.message !== "" ? err.message : String(err);
			res.writeHead(422);
			res.end(message);
		}
	};

	ctx.effect(() => ctx.webServer.register({
		auth: "required",
		kind: "prefix",
		path: "/show-image",
		handler
	}), "show-image route");

	// Each route sets its own body limit. Stop reading as soon as the limit is exceeded.
	async function readBody(req, res, maxBytes) {
		const chunks = [];
		let total = 0;
		for await (const chunk of req) {
			total += chunk.length;
			if (total > maxBytes) {
				res.writeHead(413, { "Content-Type": "text/plain" });
				res.end("file is too large (" + total + " bytes; the limit is " + maxBytes + " bytes)");
				return null;
			}
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	}

	function sendJson(res, status, obj) {
		const body = Buffer.from(JSON.stringify(obj), "utf8");
		res.writeHead(status, {
			"Content-Type": "application/json",
			"Content-Length": String(body.length),
			"Cache-Control": "no-store"
		});
		res.end(body);
	}

	restartState.guard = createIdleGuard(ctx);
	function exitAfterResponse(res,ticket) {
		// Wait for the response to flush, with a fallback for stalled connections.
		let begun = false;
		const begin = () => {
			if (begun === true) return;
			begun = true;
			setImmediate(() => {
				try {
					if (ticket.current()) {
						// A cancelled trampoline must never replace a later, unrelated exit.
						if (ticket.spawned?.permit) writeFileSync(ticket.spawned.permit,"",{flag:"wx",mode:0o600});
						restartState.finisher();
						return;
					}
				} catch { /* uncertain activity or launch state: keep the host alive */ }
				restartState.inFlight=false;
				if (ticket.offer) {
					restartState.consumed.delete(ticket.offer.id);
					restartState.pending.set(ticket.offer.id,ticket.offer.value);
				}
			});
		};
		if (typeof res.on === "function") res.on("finish", begin);
		const backstop = setTimeout(begin, 500);
		if (typeof backstop.unref === "function") backstop.unref();
	}

	registerProcessControls(ctx, restartState, { sendJson, readBody, exitAfterResponse, qualityPreferences });

	const restartHandler = async (req, res) => {
		if (req.method !== "POST") {
			res.writeHead(405, { "Content-Type": "text/plain" });
			res.end("method not allowed (POST only)");
			return;
		}
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { ok: false, error: "Expected application/json." });
		let body = {};
		try {
			const raw = await readBody(req, res, 64 * 1024);
			if (raw === null) return; // 413 already sent
			if (raw.length > 0) {
				const parsed = JSON.parse(raw.toString("utf8"));
				if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("expected object");
				body = parsed;
			}
		} catch (err) {
			sendJson(res, 400, { ok: false, error: "the restart request body must be a JSON object" });
			return;
		}
		if (restartState.inFlight === true) {
			sendJson(res, 409, { ok: false, error: "a restart is already in progress" });
			return;
		}
		const request = typeof body.request === "string" && body.request.length > 0 && body.request.length <= 128 ? body.request : null;
		if (request !== null && !restartState.pending.has(request)) {
			sendJson(res, 409, { ok: false, error: "this restart offer is stale or already handled; request a new card" });
			return;
		}
		const ticket=await admit(restartState,res,sendJson,"restart",qualityPreferences());
		if (!ticket) return;
		const {spawned}=ticket;
		if (request !== null) {
			ticket.offer={id:request,value:restartState.pending.get(request)};
			restartState.pending.delete(request);
			restartState.consumed.add(request);
		}
		exitAfterResponse(res,ticket);
		sendJson(res, 200, {
			ok: true,
			pid: process.pid,
			replacementPid: spawned.pid,
			logPath: spawned.logPath,
			command: spawned.command,
			note: "dsh is shutting down now; the replacement starts a few seconds later, once this process has released its ports (see the log file)"
		});
	};

	ctx.effect(() => ctx.webServer.register({
		auth: "required",
		kind: "prefix",
		path: "/dsh-enhanced/restart",
		handler: restartHandler
	}), "dsh-enhanced restart route");

	// Only pending offers from this boot can restart the host.
	const statusHandler = (req, res) => {
		if (req.method !== "GET" && req.method !== "HEAD") {
			res.writeHead(405, { "Content-Type": "text/plain" });
			res.end("method not allowed (GET only)");
			return;
		}
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		let request = "";
		try {
			const url = new URL(req.url ?? "/", "http://localhost");
			request = url.searchParams.get("request") ?? "";
		} catch (err) {
			sendJson(res, 400, { ok: false, error: "bad request url" });
			return;
		}
		let state = "stale";
		if (request !== "" && restartState.consumed.has(request)) state = "consumed";
		else if (request !== "" && restartState.pending.has(request)) state = "pending";
		sendJson(res, 200, { ok: true, state, pid: restartState.pid, boot: restartState.boot });
	};

	ctx.effect(() => ctx.webServer.register({
		auth: "required",
		kind: "prefix",
		path: "/dsh-enhanced/restart-status",
		handler: statusHandler
	}), "dsh-enhanced restart-status route");

	// The ceiling can delay compaction. Its minimum comes from the loaded presets and model overrides.
	const ceilingFloor = () => {
		const ratios = [...compactionRegistry.engines.keys()].filter(engine => engine.smart?.enabled)
			.flatMap(engine => [engine.config.thresholdRatio, ...engine.config.modelPolicies.map(policy => policy.thresholdRatio ?? engine.config.thresholdRatio)]);
		const lowest = ratios.length ? Math.ceil(Number((Math.min(...ratios) * 100).toFixed(6))) : CEILING_MIN;
		return Math.min(CEILING_MAX, Math.max(CEILING_MIN, lowest));
	};
	const compactionStatusHandler = async (req, res) => {
		if (!["GET", "HEAD", "POST"].includes(req.method)) {
			res.writeHead(405, { "Content-Type": "text/plain" });
			res.end("method not allowed (GET or POST)");
			return;
		}
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		if (req.method === "POST") {
			if (nativePressure) return sendJson(res, 409, { ok: false, error: "This host manages compaction timing in the preset." });
			if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { ok: false, error: "Expected application/json." });
			let value;
			try {
				const raw = await readBody(req, res, 4096);
				if (raw === null) return;
				value = JSON.parse(raw.toString("utf8"));
			} catch { return sendJson(res, 400, { ok: false, error: "Expected a JSON object." }); }
			try {
				// Compacting earlier than DSH's threshold is a profile change, not a ceiling.
				if (Number.isInteger(value?.ceilingPercent) && value.ceilingPercent < ceilingFloor()) {
					return sendJson(res, 409, { ok: false, error: `Choose a ceiling of at least ${ceilingFloor()}%, the profile's compaction threshold.` });
				}
				await savePreferences(value);
			} catch (error) {
				if (!error.status) ctx.logger?.warn?.("Compaction preferences could not be saved; keeping the previous value.");
				return sendJson(res, error.status || 500, { ok: false, error: error.status ? error.message : "Could not save the compaction ceiling. The previous setting is unchanged." });
			}
		}
		sendJson(res, 200, {
			ok: true,
			settings: { ...preferenceSnapshot(), nativePressure, min: ceilingFloor(), profileCeilings: [...new Set([...compactionRegistry.engines.values()].map(engine => Number((engine.thresholdRatio * 100).toFixed(6))))] },
			metrics: { ...compactionRegistry.metrics },
			imageRecovery: imageRecovery(),
			editChecks: editChecks(),
			engines: [...compactionRegistry.engines.values()],
			operations: [...manualOperations.values()],
			decisions: [...compactionRegistry.decisions.entries()].map(([session, decision]) => ({ session, ...decision }))
		});
	};

	ctx.effect(() => ctx.webServer.register({
		auth: "required",
		kind: "exact",
		path: "/dsh-enhanced/compaction",
		handler: compactionStatusHandler
	}), "dsh-enhanced compaction-status route");
}

// The restart tests use harmless replacements for spawning and exiting.
export const __testing = {
	restartState,
	setSpawner(fn) { if (typeof fn === "function") restartState.spawner = fn; },
	setFinisher(fn) { if (typeof fn === "function") restartState.finisher = fn; },
	defaultSpawner: spawnReplacement
};

export { apply, inject, name };
