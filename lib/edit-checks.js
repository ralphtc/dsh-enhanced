// Edit checks: after a successful `write`, `edit` or `apply_patch`, parse the files it
// changed and, only when the change introduced a syntax error, append a short note to
// the tool result the model reads. Clean files add nothing. Files that already had the
// same error before the change add nothing. Nothing is ever run: JavaScript, TypeScript,
// JSON and inline HTML scripts are compiled by a child Node process under the permission
// model, Python by `compile()` in an isolated interpreter, shell scripts by `bash -n`.
// Every failure path (missing interpreter, timeout, cancellation, unexpected output)
// leaves the tool result exactly as it was.
import { featureEnabled } from "./ui-preferences.js";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setPriority, tmpdir } from "node:os";
import { basename, extname } from "node:path";
import { fileURLToPath } from "node:url";

const WORKER = fileURLToPath(new URL("./edit-check-node.mjs", import.meta.url));
export const EDIT_CHECK_LIMITS = Object.freeze({
	timeoutMs: 5000, // one child process
	deadlineMs: 8000, // one tool call, all checks
	maxBytes: 1024 * 1024, // per source file
	maxJsonBytes: 4 * 1024 * 1024,
	maxFiles: 8, // per tool call
	maxScripts: 16, // inline scripts per HTML file
	maxConcurrent: 2, // child processes across all agents
	maxQueued: 8, // waiting checks; beyond this a check is skipped
	maxChars: 1200, // appended note
	maxExcerpt: 160
});
const TOOLS = new Set(["write", "edit", "apply_patch"]);
const ENV = Object.freeze({ PATH: "/usr/local/bin:/usr/bin:/bin", LANG: "C.UTF-8", LC_ALL: "C.UTF-8" });
const BASH = existsSync("/bin/bash") ? "/bin/bash" : "bash";
const NODE_MAJOR = Number(process.versions.node.split(".")[0]);
const SANDBOX = NODE_MAJOR >= 22 ? ["--permission", "--allow-fs-read=" + WORKER] : [];
// JSON files whose owners accept comments and trailing commas (JSONC).
const JSONC = /(?:^|\/)(?:tsconfig|jsconfig)[^/]*\.json$|\/\.vscode\/|(?:^|\/)(?:\.?devcontainer|\.eslintrc|deno|biome|turbo|language-configuration)\.json$/i;
const PYTHON = `import sys, json
out = []
for item in json.loads(sys.stdin.read()):
    try:
        compile(item["code"], "input", "exec", dont_inherit=True)
        out.append({"id": item["id"]})
    except SyntaxError as e:
        out.append({"id": item["id"], "failure": {"name": type(e).__name__, "message": str(e.msg), "line": e.lineno, "column": e.offset}})
    except Exception as e:
        out.append({"id": item["id"], "failure": {"skip": type(e).__name__}})
sys.stdout.write(json.dumps(out))
`;

/** `editChecks: false` (or `{ enabled: false }`) in the plugin config turns the checks off. */
export function editCheckOptions(raw) {
	return { enabled: raw !== false && !(raw !== null && typeof raw === "object" && raw.enabled === false) };
}

/** What to parse a file as, from its name (and shebang for extension-less scripts), or null. */
export function classify(path, text) {
	const name = basename(path).toLowerCase(), ext = extname(name);
	if (/\.min\.[cm]?js$/.test(name) || name.endsWith(".d.ts") || /\.d\.[cm]ts$/.test(name)) return null;
	switch (ext) {
		case ".js": return /^\s*(?:\/\/|\/\*+)\s*@flow\b/m.test(text.slice(0, 4096)) ? null : { language: "javascript", goal: "auto" };
		case ".mjs": return { language: "javascript", goal: "module" };
		case ".cjs": return { language: "javascript", goal: "commonjs" };
		case ".ts": return { language: "typescript", goal: "typescript" };
		case ".mts": return { language: "typescript", goal: "typescript-module" };
		case ".cts": return { language: "typescript", goal: "typescript-commonjs" };
		case ".json": return JSONC.test(path) ? null : { language: "json", goal: "json" };
		case ".html": case ".htm": return { language: "html" };
		case ".py": case ".pyw": case ".pyi": return { language: "python" };
		case ".sh": case ".bash": return { language: "shell" };
		case "": {
			const shebang = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(text)?.slice(1).map((s) => s && basename(s));
			const program = shebang?.[0] === "env" ? shebang[1] : shebang?.[0];
			if (/^python3?(?:\.\d+)?$/.test(program ?? "")) return { language: "python" };
			if (program === "bash" || program === "sh") return { language: "shell" };
			return null;
		}
		default: return null;
	}
}

/** Inline scripts of an HTML file with their start positions, or null for server-side templates. */
export function htmlScripts(text) {
	if (/<\?php|<%|\{%/.test(text)) return null;
	const scripts = [];
	for (const match of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
		const attrs = match[1];
		if (/\bsrc\s*=/i.test(attrs)) continue;
		const type = (/\btype\s*=\s*(["']?)([^"'\s>]*)\1/i.exec(attrs)?.[2] ?? "").toLowerCase();
		let goal;
		if (type === "" || /^(?:text|application)\/(?:java|ecma)script$/.test(type)) goal = "script";
		else if (type === "module") goal = "module";
		else if (["importmap", "application/json", "application/ld+json", "speculationrules"].includes(type)) goal = "json";
		else continue; // text/babel, templates, shaders, ...
		const code = match[2];
		if (!code.trim() || /\{\{|\{%|<%/.test(code)) continue;
		const start = match.index + match[0].indexOf(">") + 1;
		const before = text.slice(0, start);
		scripts.push({ index: scripts.length + 1, goal, code, line: before.split("\n").length, column: start - before.lastIndexOf("\n") });
		if (scripts.length >= EDIT_CHECK_LIMITS.maxScripts) break;
	}
	return scripts;
}

/** The files a successful edit-tool value changed: [{ path, before, after }]. */
export function changedFiles(tool, value) {
	const files = new Map();
	const add = (path, before, after) => {
		if (typeof path !== "string" || typeof after !== "string") return;
		const previous = files.get(path);
		files.set(path, { path, before: previous ? previous.before : typeof before === "string" ? before : null, after });
	};
	if (tool === "write" || tool === "edit") add(value?.path, value?.before, value?.after);
	else if (tool === "apply_patch" && Array.isArray(value?.operations)) {
		for (const operation of value.operations) {
			if (operation?.status !== "completed" || operation.kind === "delete" || !Array.isArray(operation.changes)) continue;
			for (const change of operation.changes) add(change?.path, change?.before, change?.after);
		}
	}
	return [...files.values()].slice(0, EDIT_CHECK_LIMITS.maxFiles);
}


let active = 0;
const waiting = [];
/** Bounded concurrency across every agent; null when too many checks are already waiting. */
async function withSlot(signal, task) {
	if (active >= EDIT_CHECK_LIMITS.maxConcurrent) {
		if (waiting.length >= EDIT_CHECK_LIMITS.maxQueued) return null;
		const granted = await new Promise((resolve) => {
			const entry = () => { signal?.removeEventListener("abort", cancel); resolve(true); };
			const cancel = () => { const at = waiting.indexOf(entry); if (at >= 0) waiting.splice(at, 1); resolve(false); };
			waiting.push(entry);
			signal?.addEventListener("abort", cancel, { once: true });
		});
		if (!granted) return null;
	} else active++;
	try { return await task(); } finally {
		const next = waiting.shift();
		if (next) next(); else active--;
	}
}

/** Run one checker with a clean environment, low priority and a hard timeout. Resolves null on any failure to run. */
function run(command, args, input, signal, metrics) {
	return withSlot(signal, () => new Promise((resolve) => {
		if (signal?.aborted) return resolve(null);
		let child;
		try { child = spawn(command, args, { cwd: tmpdir(), env: ENV, stdio: ["pipe", "pipe", "pipe"], windowsHide: true }); } catch { return resolve(null); }
		const out = [], err = [];
		let outBytes = 0, errBytes = 0, settled = false;
		const finish = (value) => {
			if (settled) return;
			settled = true; clearTimeout(timer); signal?.removeEventListener("abort", abort);
			resolve(value);
		};
		const kill = () => { try { child.kill("SIGKILL"); } catch { /* already gone */ } };
		const timer = setTimeout(() => { if (metrics) metrics.timeouts++; kill(); finish(null); }, EDIT_CHECK_LIMITS.timeoutMs);
		const abort = () => { kill(); finish(null); };
		signal?.addEventListener("abort", abort, { once: true });
		try { if (child.pid) setPriority(child.pid, 10); } catch { /* best effort */ }
		child.stdout.on("data", (chunk) => { if ((outBytes += chunk.length) <= 4 * 1024 * 1024) out.push(chunk); else kill(); });
		child.stderr.on("data", (chunk) => { if ((errBytes += chunk.length) <= 64 * 1024) err.push(chunk); });
		child.on("error", () => finish(null));
		child.on("close", (code) => finish({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }));
		child.stdin.on("error", () => { /* EPIPE when the child exits early */ });
		child.stdin.end(input);
	}));
}

function parseResults(output) {
	if (!output || output.code !== 0) return null;
	try { const results = JSON.parse(output.stdout); return Array.isArray(results) ? results : null; } catch { return null; }
}

/** Locate a module-goal error the in-process parser reported without a position. */
async function locateModuleError(code, signal, metrics) {
	const output = await run(process.execPath, [...(NODE_MAJOR >= 22 ? ["--permission"] : []), "--no-warnings", "--check", "--input-type=module", "-"], code, signal, metrics);
	if (!output || output.code === 0) return null;
	const lines = output.stderr.split("\n");
	const head = /^\[stdin\]:(\d+)$/.exec(lines[0] ?? "");
	if (!head) return null;
	const caret = lines.slice(1, 5).map((line) => /^(\s*)\^/.exec(line)).find(Boolean);
	return { line: Number(head[1]), ...(caret ? { column: caret[1].length + 1 } : {}) };
}

/**
 * Parse each source; resolves [{ failures }] (empty when clean) or [{ skipped }] per
 * source, in order. `locate` finds positions for module-goal errors (after-texts only).
 */
async function parseSources(sources, signal, metrics, locate) {
	const results = sources.map(() => ({ failures: [] }));
	const node = [], python = [], shell = [];
	sources.forEach((source, at) => {
		if (source.language === "html") {
			const scripts = htmlScripts(source.text);
			if (scripts === null) { results[at] = { skipped: "template" }; return; }
			for (const script of scripts) node.push({ at, script, goal: script.goal, code: script.code });
		} else if (source.language === "python") python.push({ at, code: source.text });
		else if (source.language === "shell") shell.push({ at, code: source.text });
		else node.push({ at, goal: source.goal, code: source.text });
	});
	const skip = (at, reason) => { results[at] = { skipped: reason }; };
	const jobs = [];
	if (node.length) jobs.push((async () => {
		const parsed = parseResults(await run(process.execPath, [...SANDBOX, "--experimental-vm-modules", "--no-warnings", "--max-old-space-size=256", WORKER], JSON.stringify(node.map((item, id) => ({ id, goal: item.goal, code: item.code }))), signal, metrics));
		if (!parsed) { for (const item of node) skip(item.at, "node"); return; }
		for (const [id, item] of node.entries()) {
			const failure = parsed[id]?.failure;
			if (!failure || results[item.at].skipped) continue;
			if (failure.skip) { skip(item.at, failure.skip); continue; }
			const { code, locate: needsPosition, ...reported } = failure;
			if (needsPosition && locate && !signal?.aborted) Object.assign(reported, await locateModuleError(code ?? item.code, signal, metrics));
			if (item.script) {
				// Positions inside an inline script -> positions in the HTML file.
				reported.script = item.script.index;
				if (reported.line !== undefined) {
					if (reported.line === 1 && reported.column !== undefined) reported.column += item.script.column - 1;
					reported.line += item.script.line - 1;
				}
			}
			results[item.at].failures.push(reported);
		}
	})());
	if (python.length) jobs.push((async () => {
		const parsed = parseResults(await run("python3", ["-I", "-S", "-W", "ignore", "-c", PYTHON], JSON.stringify(python.map((item, id) => ({ id, code: item.code }))), signal, metrics));
		if (!parsed) { for (const item of python) skip(item.at, "python"); return; }
		for (const [id, item] of python.entries()) {
			const failure = parsed[id]?.failure;
			if (failure?.skip) skip(item.at, failure.skip);
			else if (failure) results[item.at].failures.push({ name: failure.name, message: failure.message, ...(Number.isInteger(failure.line) ? { line: failure.line } : {}), ...(Number.isInteger(failure.column) && failure.column > 0 ? { column: failure.column } : {}) });
		}
	})());
	for (const item of shell) jobs.push((async () => {
		const output = await run(BASH, ["--norc", "--noprofile", "-n"], item.code, signal, metrics);
		if (!output) return skip(item.at, "shell");
		if (output.code === 0) return;
		const first = output.stderr.split("\n").map((line) => /line (\d+): (.*)$/.exec(line)).find((m) => m && !m[2].startsWith("`"));
		if (!first) return skip(item.at, "shell");
		results[item.at].failures.push({ name: "bash -n", message: first[2], line: Number(first[1]) });
	})());
	await Promise.all(jobs);
	return results;
}

/** A failure's identity across edits: its message without positions or quoted source. */
export function normalizeMessage(message) {
	return String(message)
		.replace(/,\s*".*" is not valid JSON$/s, "")
		.replace(/\s+in JSON at position \d+.*$/s, "")
		.replace(/\d+/g, "#")
		.trim();
}

function sizeLimit(source) { return source.language === "json" ? EDIT_CHECK_LIMITS.maxJsonBytes : EDIT_CHECK_LIMITS.maxBytes; }

/**
 * Check the changed files; resolves the syntax errors the change introduced:
 * [{ path, created, text, failures }]. Errors the file already had (same message)
 * are dropped.
 */
export async function checkFiles(files, signal, metrics = newMetrics()) {
	const candidates = [];
	for (const file of files) {
		if (file.after === file.before || !file.after.trim()) continue;
		const kind = classify(file.path, file.after);
		if (!kind) continue;
		const source = { ...kind, path: file.path, text: file.after };
		if (Buffer.byteLength(file.after) > sizeLimit(source)) { metrics.skipped++; continue; }
		candidates.push({ file, source });
	}
	if (!candidates.length) return [];
	metrics.files += candidates.length;
	const after = await parseSources(candidates.map((c) => c.source), signal, metrics, true);
	const broken = candidates.map((candidate, at) => ({ ...candidate, result: after[at] })).filter(({ result }) => {
		if (result.skipped) metrics.skipped++;
		return !result.skipped && result.failures.length;
	});
	if (!broken.length || signal?.aborted) return [];
	// Only errors this change introduced: parse the previous text of the broken files.
	const previous = broken.filter(({ file, source }) => typeof file.before === "string" && file.before.trim() && Buffer.byteLength(file.before) <= sizeLimit(source));
	const earlier = previous.length ? await parseSources(previous.map(({ file, source }) => ({ ...source, text: file.before })), signal, metrics, false) : [];
	const reports = [];
	for (const entry of broken) {
		const at = previous.indexOf(entry);
		const known = at >= 0 && !earlier[at]?.skipped ? new Set(earlier[at].failures.map((f) => normalizeMessage(f.message))) : new Set();
		const failures = entry.result.failures.filter((f) => !known.has(normalizeMessage(f.message)));
		metrics.preexisting += entry.result.failures.length - failures.length;
		if (failures.length) reports.push({ path: entry.file.path, created: entry.file.before === null, text: entry.file.after, failures });
	}
	return reports;
}

function sourceLine(text, line) {
	if (!Number.isInteger(line) || line < 1) return "";
	let start = 0;
	for (let n = 1; n < line; n++) {
		start = text.indexOf("\n", start) + 1;
		if (start === 0) return "";
	}
	const end = text.indexOf("\n", start);
	const raw = text.slice(start, end === -1 ? undefined : end).replace(/\t/g, "  ").trimEnd();
	return raw.length > EDIT_CHECK_LIMITS.maxExcerpt ? raw.slice(0, EDIT_CHECK_LIMITS.maxExcerpt) + "…" : raw;
}

/** The note appended to the tool result; at most EDIT_CHECK_LIMITS.maxChars characters. */
export function formatReport(reports) {
	const head = "Syntax check after this change (parse only; nothing was run):";
	const tail = "The change was saved as written. If a file is still being written in parts, this is expected until it is complete.";
	const entries = [];
	for (const report of reports) for (const failure of report.failures) {
		const where = report.path + (failure.line !== undefined ? ":" + failure.line + (failure.column !== undefined ? ":" + failure.column : "") : "");
		const message = String(failure.message).replace(/\s+/g, " ").slice(0, 300);
		let entry = `- ${where}${failure.script ? ` (inline <script> ${failure.script})` : ""}: ${failure.name ?? "SyntaxError"}: ${message}`;
		const excerpt = sourceLine(report.text, failure.line);
		if (excerpt.trim()) entry += `\n    ${failure.line} | ${excerpt}`;
		entries.push(entry);
	}
	const lines = [head];
	let used = head.length + tail.length + 2;
	for (const [at, entry] of entries.entries()) {
		const more = entries.length - at - 1;
		const reserve = more ? 32 : 0;
		if (used + entry.length + 1 + reserve > EDIT_CHECK_LIMITS.maxChars) {
			lines.push(`- … ${entries.length - at} more`);
			break;
		}
		lines.push(entry);
		used += entry.length + 1;
	}
	lines.push(tail);
	return lines.join("\n");
}

export function newMetrics() {
	return { calls: 0, files: 0, reported: 0, preexisting: 0, skipped: 0, timeouts: 0, failures: 0, totalMs: 0, maxMs: 0 };
}

/**
 * Register the tools/post-execute listener. Returns a status function for the
 * compaction status route.
 */
export function registerEditChecks(ctx, raw) {
	const options = editCheckOptions(raw);
	const metrics = newMetrics();
	const status = () => ({ enabled: options.enabled && featureEnabled("editChecks"), active, waiting: waiting.length, ...metrics });
	if (!options.enabled) return status;
	// Bound to the tools service: the listener exists exactly while tools can run.
	ctx.inject?.(["tools"], (scope) => scope.on("tools/post-execute", async (exec, result, next) => {
		const decision = await next();
		if (!featureEnabled("editChecks") || decision?.kind !== "accept" || Object.hasOwn(decision, "value") || result?.isError || exec?.parent !== undefined || !TOOLS.has(exec?.name) || exec.signal?.aborted) return decision;
		const started = performance.now();
		try {
			const files = changedFiles(exec.name, result.value);
			if (!files.length) return decision;
			metrics.calls++;
			const deadline = AbortSignal.timeout(EDIT_CHECK_LIMITS.deadlineMs);
			const signal = exec.signal ? AbortSignal.any([exec.signal, deadline]) : deadline;
			const reports = await checkFiles(files, signal, metrics);
			if (!reports.length || signal.aborted) return decision;
			metrics.reported += reports.reduce((n, report) => n + report.failures.length, 0);
			const content = decision.content ?? result.content;
			if (!Array.isArray(content)) return decision;
			return { ...decision, content: [...content, { type: "text", text: formatReport(reports) }] };
		} catch (error) {
			metrics.failures++;
			scope.logger?.debug?.("dsh-enhanced edit check skipped: " + (error?.message ?? error));
			return decision;
		} finally {
			const ms = performance.now() - started;
			metrics.totalMs += ms; metrics.maxMs = Math.max(metrics.maxMs, ms);
		}
	}));
	return status;
}
