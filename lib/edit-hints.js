// Adds the closest matching text to a failed edit or patch, so the next attempt can copy it exactly.
// Reads the target file through the host filesystem service and never changes the call or the file.
import { featureEnabled } from "./ui-preferences.js";

export const EDIT_HINT_LIMITS = Object.freeze({
	maxBytes: 1024 * 1024, maxLines: 40000, maxPatternLines: 400,
	maxHints: 3, maxShownLines: 30, maxLineChars: 240, maxChars: 2600, minScore: 0.5
});
const CODES = new Set(["FS_EDIT_NOT_FOUND", "FS_AMBIGUOUS_EDIT", "FS_PATCH_MISMATCH"]);

const tight = line => line.replace(/\s+/g, " ").trim()
	.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u2018-\u201b]/g, "'").replace(/[\u201c-\u201f]/g, "\"");
const clip = line => line.length > EDIT_HINT_LIMITS.maxLineChars ? line.slice(0, EDIT_HINT_LIMITS.maxLineChars) + "…" : line;
const split = text => {
	const lines = text.replace(/\r\n/g, "\n").split("\n");
	if (lines.length > 1 && lines.at(-1) === "") lines.pop();
	return lines;
};

/** Character-pair similarity from 0 to 1. */
export function similarity(left, right) {
	const a = tight(left), b = tight(right);
	if (a === b) return 1;
	if (a.length < 2 || b.length < 2) return 0;
	const pairs = new Map();
	for (let i = 0; i < a.length - 1; i++) {
		const pair = a.slice(i, i + 2);
		pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
	}
	let shared = 0;
	for (let i = 0; i < b.length - 1; i++) {
		const pair = b.slice(i, i + 2), left = pairs.get(pair) ?? 0;
		if (left > 0) { shared++; pairs.set(pair, left - 1); }
	}
	return 2 * shared / (a.length + b.length - 2);
}

/** The best-scoring window for `pattern` in `lines`: { start, score } or null. */
export function closestWindow(lines, pattern) {
	if (!pattern.length || pattern.length > EDIT_HINT_LIMITS.maxPatternLines || lines.length > EDIT_HINT_LIMITS.maxLines) return null;
	const last = Math.max(0, lines.length - pattern.length);
	const at = new Map();
	lines.forEach((line, index) => {
		const key = tight(line);
		if (key.length < 3) return;
		const list = at.get(key);
		if (list) { if (list.length < 50) list.push(index); } else at.set(key, [index]);
	});
	const votes = new Map();
	const vote = (index, offset, weight) => {
		const start = Math.min(last, Math.max(0, index - offset));
		votes.set(start, (votes.get(start) ?? 0) + weight);
	};
	pattern.forEach((line, offset) => {
		for (const index of at.get(tight(line)) ?? []) vote(index, offset, 1);
	});
	if (!votes.size) {
		// No line survives intact: anchor on the most distinctive one.
		const offset = pattern.reduce((best, line, i) => tight(line).length > tight(pattern[best]).length ? i : best, 0);
		let best = 0, index = -1;
		lines.forEach((line, i) => {
			const score = similarity(line, pattern[offset]);
			if (score > best) { best = score; index = i; }
		});
		if (index < 0 || best < EDIT_HINT_LIMITS.minScore) return null;
		vote(index, offset, 1);
	}
	let found = null;
	for (const [start] of [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 12)) {
		let total = 0, weight = 0;
		pattern.forEach((line, offset) => {
			const size = Math.max(1, tight(line).length);
			weight += size;
			total += size * similarity(lines[start + offset] ?? "", line);
		});
		const score = total / weight;
		if (!found || score > found.score) found = { start, score };
	}
	return found && found.score >= EDIT_HINT_LIMITS.minScore ? found : null;
}

function describeClosest(lines, pattern, name) {
	const match = closestWindow(lines, pattern);
	if (!match) return null;
	const { start } = match, end = Math.min(lines.length, start + pattern.length);
	const actual = lines.slice(start, end);
	const differs = pattern.findIndex((line, i) => line !== actual[i]);
	const spacing = pattern.length === actual.length && pattern.every((line, i) => tight(line) === tight(actual[i]));
	const shown = actual.slice(0, EDIT_HINT_LIMITS.maxShownLines);
	const out = [`Closest text in the file, lines ${start + 1}–${end}${spacing ? " (only spacing or punctuation style differs)" : ""}:`, ...shown.map(clip)];
	if (shown.length < actual.length) out.push(`… ${actual.length - shown.length} more lines`);
	if (!spacing && differs >= 0) out.push(`First difference, line ${differs + 1} of ${name}: ${JSON.stringify(clip(pattern[differs]))}`);
	return out.join("\n");
}

/** Hint for a failed literal replacement, or null. */
export function editHint(text, oldString, newString, code) {
	const source = text.replace(/\r\n/g, "\n"), wanted = oldString.replace(/\r\n/g, "\n"), next = (newString ?? "").replace(/\r\n/g, "\n");
	const lineAt = index => source.slice(0, index).split("\n").length;
	if (code === "FS_AMBIGUOUS_EDIT") {
		const at = [];
		for (let i = source.indexOf(wanted); i >= 0 && at.length < 12; i = source.indexOf(wanted, i + wanted.length)) at.push(lineAt(i));
		return at.length > 1 ? `old_string starts at lines ${at.join(", ")}${at.length === 12 ? " and possibly more" : ""}. Include surrounding lines that occur only once.` : null;
	}
	if (source.includes(wanted)) return null;
	if (next.trim().length > 8 && source.includes(next)) return `new_string is already in the file at line ${lineAt(source.indexOf(next))}. This change may already be applied.`;
	return describeClosest(split(source), split(wanted), "old_string");
}

/** Update sections of a patch: [{ path, hunks: [{ context, oldLines }] }]. */
export function patchUpdates(input) {
	const files = [];
	let file = null, hunk = null;
	const open = context => { hunk = { context, oldLines: [] }; file.hunks.push(hunk); };
	for (const line of String(input).replace(/\r\n/g, "\n").split("\n")) {
		const header = /^\*\*\* (Update|Add|Delete) File: (.+)$/.exec(line);
		if (header) {
			file = header[1] === "Update" ? { path: header[2].trim(), hunks: [] } : null;
			if (file) files.push(file);
			hunk = null;
		} else if (!file || line.startsWith("*** ")) continue;
		else if (line.startsWith("@@")) open(line.slice(2).trim() || undefined);
		else if (line === "" || " +-".includes(line[0])) {
			if (!hunk) open(undefined);
			if (line[0] !== "+") hunk.oldLines.push(line.slice(1));
		}
	}
	for (const { hunks } of files) for (const { oldLines } of hunks) while (oldLines.at(-1) === "") oldLines.pop();
	return files;
}

function seek(lines, pattern, from) {
	const wanted = pattern.map(tight), have = i => tight(lines[i]);
	for (let start = from; start + wanted.length <= lines.length; start++) {
		if (wanted.every((line, i) => have(start + i) === line)) return start;
	}
	return -1;
}

/** Hints for the hunks of one file that do not match, in patch order. */
export function patchHints(text, hunks) {
	const lines = split(text), hints = [];
	if (lines.length > EDIT_HINT_LIMITS.maxLines) return hints;
	let cursor = 0;
	for (const { context, oldLines } of hunks) {
		for (const pattern of [context === undefined ? [] : [context], oldLines]) {
			if (!pattern.length) continue;
			const found = seek(lines, pattern, cursor);
			if (found >= 0) { cursor = found + pattern.length; continue; }
			const earlier = cursor ? seek(lines, pattern, 0) : -1;
			const hint = earlier >= 0
				? `This text is at line ${earlier + 1}, above the previous hunk's position (line ${cursor}). Put hunks in file order.`
				: describeClosest(lines, pattern, pattern === oldLines ? "the hunk" : "the @@ context");
			if (hint) hints.push(hint);
			// DSH stops at the first mismatch in a file; later hunks depend on its position.
			return hints;
		}
	}
	return hints;
}

export function registerEditHints(ctx) {
	ctx.inject?.(["tools", "fs"], scope => scope.on("tools/post-execute", async (exec, result, next) => {
		const decision = await next();
		if (!featureEnabled("editHints") || decision?.kind !== "accept" || !result?.isError || exec?.host !== undefined
			|| (exec.name !== "edit" && exec.name !== "apply_patch")) return decision;
		const code = result.error?.info?.code;
		if (!CODES.has(code) || exec.signal?.aborted) return decision;
		try {
			const cwd = exec.agent && await scope.get?.("workingDirectory")?.ensure(exec.agent, exec.signal);
			const read = async path => {
				const target = await scope.fs.resolve(path, { ...(cwd ? { cwd } : {}), signal: exec.signal });
				const info = await scope.fs.stat(target, exec.signal);
				if (info?.type !== "file" || !(info.size <= EDIT_HINT_LIMITS.maxBytes)) return null;
				return scope.fs.readText(target, exec.signal);
			};
			const hints = [];
			if (exec.name === "edit") {
				const { file_path: path, old_string: before, new_string: after } = exec.arguments ?? {};
				if (typeof path !== "string" || typeof before !== "string") return decision;
				const text = await read(path);
				const hint = text === null ? null : editHint(text, before, after, code);
				if (hint) hints.push(hint);
			} else for (const file of patchUpdates(exec.arguments?.input)) {
				if (hints.length >= EDIT_HINT_LIMITS.maxHints) break;
				let text = null;
				try { text = await read(file.path); } catch { /* the patch error already names a missing file */ }
				if (text !== null) hints.push(...patchHints(text, file.hunks).map(hint => file.path + ": " + hint));
			}
			const content = decision.content ?? result.content;
			if (!hints.length || !Array.isArray(content)) return decision;
			let note = hints.slice(0, EDIT_HINT_LIMITS.maxHints).join("\n\n");
			if (note.length > EDIT_HINT_LIMITS.maxChars) note = note.slice(0, EDIT_HINT_LIMITS.maxChars) + "…";
			return { ...decision, content: [...content, { type: "text", text: note }] };
		} catch (error) {
			scope.logger?.debug?.("dsh-enhanced edit hint skipped: " + (error?.message ?? error));
			return decision;
		}
	}));
}
