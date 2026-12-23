// Runs the project's own type checkers and linters after edits and reports only new errors.
//
// Checkers are taken from the project's own configuration and never installed. They run through
// the host shell service, confined to read-only access unless a compiler has to write its build
// folder. A checker that can execute project code is skipped when commands cannot be confined.
//
// Linters read one file from standard input, so the text before and after an edit is compared
// directly. Type checkers need the whole project: they run once before the first edit, and later
// results are compared with that run.
import { existsSync, readFileSync } from "node:fs";
import { devNull } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { changedFiles } from "./edit-checks.js";
import { featureEnabled, featurePreferences } from "./ui-preferences.js";

export const PROJECT_CHECK_LIMITS = Object.freeze({
	baselineWaitMs: 25_000, settleMs: 1200, stopWaitMs: 60_000,
	maxOutput: 2 * 1024 * 1024, maxFileBytes: 1024 * 1024, maxErrors: 5000, maxMessage: 240,
	maxFiles: 24, maxProjects: 6, maxDepth: 16, maxQueued: 12
});
const LINTERS = new Set(["eslint", "biome", "ruff"]);
const wanted = check => featurePreferences()[LINTERS.has(check.label) ? "checkLint" : "checkTypes"];
const runMs = () => featurePreferences().checkSeconds * 1000;
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx|vue)$/i;
const TYPED = /\.(?:[cm]?ts|tsx|vue)$/i;
const SAFE_PATH = /^[\p{L}\p{N}_@.,/+\-[\]() ]+$/u;
const SAFE_ARGS = /^[\w@./=:,\- ]*$/;
const slash = path => path.split(sep).join("/");
const quote = path => "'" + path + "'";
const text = path => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
const json = path => { try { return JSON.parse(text(path)); } catch { return null; } };

/** Folders from the file up to the repository root, or to the working folder outside a repository. */
export function ancestors(file, cwd) {
	const inside = relative(cwd, file);
	if (inside.startsWith("..") || isAbsolute(inside)) return [];
	const folders = [];
	let folder = dirname(file), stop = -1;
	for (let depth = 0; depth < PROJECT_CHECK_LIMITS.maxDepth; depth++) {
		folders.push(folder);
		if (folder === cwd) stop = folders.length;
		if (existsSync(join(folder, ".git"))) return folders;
		if (dirname(folder) === folder) break;
		folder = dirname(folder);
	}
	return folders.slice(0, stop < 0 ? undefined : stop);
}

/** A tool installed in the project itself, as a path relative to `root`. */
function local(folders, root, entry) {
	const from = folders.indexOf(root);
	for (const folder of folders.slice(Math.max(0, from))) {
		const path = join(folder, "node_modules", entry);
		if (existsSync(path)) return slash(relative(root, path));
	}
	return null;
}
function python(folders, root, name) {
	const from = folders.indexOf(root);
	for (const folder of folders.slice(Math.max(0, from))) for (const env of [".venv", "venv"]) for (const bin of ["bin/" + name, "Scripts/" + name + ".exe"]) {
		const path = slash(relative(root, join(folder, env, bin)));
		if (/^[\w./-]+$/.test(path) && existsSync(join(folder, env, bin))) return path;
	}
	return name;
}
const section = (folder, name) => new RegExp("^\\s*\\[" + name.replace(".", "\\.") + "[.\\]]", "m").test(text(join(folder, "pyproject.toml")));

function typescript(folders, file) {
	const root = folders.find(folder => existsSync(join(folder, "tsconfig.json")));
	if (!root) return null;
	const config = text(join(root, "tsconfig.json"));
	if (!TYPED.test(file) && !/"(?:allowJs|checkJs)"\s*:\s*true/.test(config)) return null;
	const vue = local(folders, root, "vue-tsc/bin/vue-tsc.js"), tsc = vue ?? local(folders, root, "typescript/bin/tsc");
	if (!tsc || !SAFE_PATH.test(tsc)) return null;
	const run = args => `node ${quote(tsc)} ${args} --pretty false`;
	const scripts = json(join(root, "package.json"))?.scripts ?? {};
	let commands = [];
	for (const name of ["typecheck", "type-check", "check-types", "check:types"]) {
		const match = /^(?:vue-)?tsc(?:\s+(.*))?$/.exec(typeof scripts[name] === "string" ? scripts[name].trim() : "");
		const args = match?.[1] ?? "";
		if (match && SAFE_ARGS.test(args) && !/(?:^|\s)(?:-w|--watch|-b|--build|--init|--outDir|--outFile)\b/.test(args)) {
			commands = [run((/--noEmit\b/.test(args) ? "" : "--noEmit ") + args)];
			break;
		}
	}
	if (!commands.length && /"files"\s*:\s*\[\s*\]/.test(config) && /"references"\s*:/.test(config)) {
		// A solution file checks nothing itself; its referenced projects do.
		const list = config.slice(config.search(/"references"\s*:/)), end = list.indexOf("]");
		commands = [...list.slice(0, end).matchAll(/"path"\s*:\s*"([^"]+)"/g)].map(match => match[1]).filter(path => SAFE_PATH.test(path))
			.slice(0, 4).map(path => run("--noEmit -p " + quote(path)));
	}
	if (!commands.length) commands = [run("--noEmit -p tsconfig.json")];
	return { id: "tsc:" + root, label: vue ? "vue-tsc" : "tsc", root, commands, parse: parseTsc };
}

function eslint(folders, file, cwd) {
	const configs = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", ".eslintrc", ".eslintrc.js", ".eslintrc.cjs", ".eslintrc.json", ".eslintrc.yml", ".eslintrc.yaml"];
	const root = folders.find(folder => configs.some(name => existsSync(join(folder, name))) || json(join(folder, "package.json"))?.eslintConfig);
	const bin = root && local(folders, root, "eslint/bin/eslint.js"), path = root && slash(relative(root, file));
	if (!bin || !SAFE_PATH.test(bin) || !SAFE_PATH.test(path)) return null;
	return { id: "eslint:" + root, label: "eslint", root, stdin: true, code: true, file, parse: parseEslint,
		commands: [`node ${quote(bin)} --format json --stdin --stdin-filename ${quote(path)}`] };
}

function biome(folders) {
	const root = folders.find(folder => ["biome.json", "biome.jsonc"].some(name => existsSync(join(folder, name))));
	const bin = root && local(folders, root, "@biomejs/biome/bin/biome");
	if (!bin || !SAFE_PATH.test(bin)) return null;
	return { id: "biome:" + root, label: "biome", root, commands: [`node ${quote(bin)} lint --reporter=github --max-diagnostics=500 .`], parse: parseGithub };
}

function pythonChecks(folders, file) {
	const checks = [];
	const ruff = folders.find(folder => existsSync(join(folder, "ruff.toml")) || existsSync(join(folder, ".ruff.toml")) || section(folder, "tool.ruff"));
	if (ruff && SAFE_PATH.test(slash(relative(ruff, file)))) checks.push({ id: "ruff:" + ruff, label: "ruff", root: ruff, stdin: true, file, parse: parseRuff,
		commands: [`${python(folders, ruff, "ruff")} check --no-cache --quiet --output-format json --stdin-filename ${quote(slash(relative(ruff, file)))} -`] });
	const pyright = folders.find(folder => existsSync(join(folder, "pyrightconfig.json")) || section(folder, "tool.pyright"));
	if (pyright) {
		const bin = local(folders, pyright, "pyright/index.js");
		checks.push({ id: "pyright:" + pyright, label: "pyright", root: pyright, parse: parsePyright,
			commands: [bin && SAFE_PATH.test(bin) ? `node ${quote(bin)}` : python(folders, pyright, "pyright")] });
	}
	const setup = folder => /^\s*\[mypy\]/m.test(text(join(folder, "setup.cfg")));
	const mypy = folders.find(folder => existsSync(join(folder, "mypy.ini")) || existsSync(join(folder, ".mypy.ini")) || section(folder, "tool.mypy") || setup(folder));
	if (mypy) {
		const config = ["mypy.ini", ".mypy.ini", "pyproject.toml", "setup.cfg"].map(name => text(join(mypy, name))).join("\n");
		checks.push({ id: "mypy:" + mypy, label: "mypy", root: mypy, code: true, parse: parseMypy,
			commands: [`${python(folders, mypy, "mypy")} --no-error-summary --no-color-output --no-pretty --show-column-numbers --cache-dir=${devNull}${/^\s*(?:files|packages|modules)\s*=/m.test(config) ? "" : " ."}`] });
	}
	return checks;
}

/** The project's own checkers that apply to one file. Reads configuration only; runs nothing. */
export function detectChecks(file, cwd) {
	const folders = ancestors(resolve(file), resolve(cwd));
	if (!folders.length || slash(file).includes("/node_modules/")) return [];
	if (SCRIPT.test(file)) return [typescript(folders, file), eslint(folders, file, cwd), biome(folders)].filter(Boolean);
	switch (extname(file).toLowerCase()) {
		case ".py": case ".pyi": return pythonChecks(folders, file);
		case ".go": {
			const root = folders.find(folder => existsSync(join(folder, "go.mod")));
			return root ? [{ id: "vet:" + root, label: "go vet", root, code: true, writes: true, env: { GOPROXY: "off", GOFLAGS: "-mod=readonly" }, commands: ["go vet ./..."], parse: parseGo }] : [];
		}
		case ".rs": {
			const root = folders.find(folder => existsSync(join(folder, "Cargo.toml")));
			return root ? [{ id: "cargo:" + root, label: "cargo check", root, code: true, writes: true, commands: ["cargo check --offline --quiet --message-format short"], parse: parseCargo }] : [];
		}
		default: return [];
	}
}

const lines = output => output.split(/\r?\n/);
const matches = (output, pattern, pick) => lines(output).flatMap(line => { const match = pattern.exec(line); return match ? [pick(match)] : []; });
const at = (root, path) => slash(relative(root, resolve(root, path)));
export function parseTsc({ stdout }, { root }) {
	return matches(stdout, /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/, ([, path, line, , rule, message]) => ({ path: at(root, path), line: +line, rule, message }));
}
export function parseEslint({ stdout }, { root, file }) {
	const start = stdout.indexOf("[{"), results = start < 0 ? null : JSON.parse(stdout.slice(start));
	return results?.flatMap(result => result.messages).filter(item => item.severity === 2 && !item.fatal)
		.map(item => ({ path: at(root, file), line: item.line ?? 1, rule: item.ruleId ?? "eslint", message: item.message })) ?? null;
}
export function parseRuff({ stdout }, { root, file }) {
	const start = stdout.indexOf("["), results = start < 0 ? null : JSON.parse(stdout.slice(start));
	return results?.filter(item => item.code && item.code !== "invalid-syntax").map(item => ({ path: at(root, file), line: item.location?.row ?? 1, rule: item.code, message: item.message })) ?? null;
}
export function parseGithub({ stdout }, { root }) {
	return matches(stdout, /^::error title=([^,]*),file=([^,]+),line=(\d+)[^:]*::(.*)$/, ([, rule, path, line, message]) => ({ path: at(root, path), line: +line, rule, message }));
}
export function parsePyright({ stdout }, { root }) {
	return matches(stdout, /^\s+(.+?):(\d+):\d+ - error: (.*?)(?: \((report\w+)\))?$/, ([, path, line, message, rule]) => ({ path: at(root, path), line: +line, rule: rule ?? "error", message }));
}
export function parseMypy({ stdout }, { root }) {
	return matches(stdout, /^(.+?):(\d+)(?::\d+)?: error: (.*?)(?:\s+\[([\w-]+)\])?$/, ([, path, line, message, rule]) => ({ path: at(root, path), line: +line, rule: rule ?? "error", message }));
}
export function parseGo({ stderr }, { root }) {
	return matches(stderr, /^(?:vet: )?(\S.*?\.go):(\d+):(?:\d+:)? (.*)$/, ([, path, line, message]) => ({ path: at(root, path), line: +line, rule: "vet", message }));
}
export function parseCargo({ stderr }, { root }) {
	return matches(stderr, /^(\S.*?\.rs):(\d+):\d+: error(?:\[(E\d+)\])?: (.*)$/, ([, path, line, rule, message]) => ({ path: at(root, path), line: +line, rule: rule ?? "error", message }));
}

const keyOf = error => [error.path, error.rule, error.message].join("\0");
/** Errors in `after` beyond those already in `before`. Lines may move, so only their number is compared. */
export function newErrors(before, after) {
	const seen = new Map();
	for (const error of before) seen.set(keyOf(error), (seen.get(keyOf(error)) ?? 0) + 1);
	return after.filter(error => {
		const left = seen.get(keyOf(error)) ?? 0;
		if (left) seen.set(keyOf(error), left - 1);
		return !left;
	});
}

/** First and last line that differ between two texts, as 1-based lines of `after`. */
export function changedRange(before, after) {
	const a = (before ?? "").split("\n"), b = after.split("\n");
	let start = 0, end = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
	return [start + 1, Math.max(start + 1, b.length - end)];
}

export function formatErrors(groups, { cwd, heading }) {
	const total = groups.reduce((sum, group) => sum + group.errors.length, 0);
	const out = [heading(total)];
	const shown = featurePreferences().checkShown;
	let left = shown;
	for (const { check, errors } of groups) for (const error of errors) {
		if (left-- <= 0) break;
		const path = slash(relative(cwd, join(check.root, error.path)));
		const message = error.message.length > PROJECT_CHECK_LIMITS.maxMessage ? error.message.slice(0, PROJECT_CHECK_LIMITS.maxMessage) + "…" : error.message;
		out.push(`${path}:${error.line} ${check.label} ${error.rule}: ${message}`);
	}
	if (total > shown) out.push(`… and ${total - shown} more`);
	return out.join("\n");
}

// One checker at a time across every session: type checkers are heavy.
let tail = Promise.resolve(), queued = 0;
function enqueue(task) {
	if (queued >= PROJECT_CHECK_LIMITS.maxQueued) return Promise.resolve(null);
	queued++;
	const run = tail.then(task).catch(() => null).finally(() => { queued--; });
	tail = run;
	return run;
}

/** Run one checker; null when it did not produce a usable result. */
export async function runCheck(ctx, session, check, { stdin, signal } = {}) {
	const { shell } = ctx, policies = ctx.get?.("sandboxPolicy");
	if (!shell) return null;
	const confined = shell.sandboxMode !== undefined && !!policies;
	if (check.code && !confined) return null;
	const own = confined ? policies.resolve({ session }) : undefined;
	if (check.writes && own?.mode === "read-only") return null;
	const sandboxPolicy = confined ? policies.resolve({ session, mode: check.writes ? "workspace-write" : "read-only" }) : undefined;
	const errors = [];
	for (const command of check.commands) {
		if (signal?.aborted) return null;
		const handle = await shell.execute(shell.resolve({ command, workdir: check.root, timeoutMs: runMs(), stdoutMaxBytes: PROJECT_CHECK_LIMITS.maxOutput,
			...(signal ? { signal } : {}), ...(stdin === undefined ? {} : { stdin }), ...(check.env ? { env: check.env } : {}), ...(sandboxPolicy ? { sandboxPolicy } : {}) }));
		const result = await handle.result();
		if (result.timedOut || result.aborted || result.signal || result.sandbox?.runnerFailed || result.stdout.truncated) return null;
		let found = null;
		try { found = check.parse({ stdout: result.stdout.text, stderr: result.stderr.text }, check); } catch { /* not the expected format */ }
		// A failing exit without one readable error is a broken or missing checker, not a clean project.
		if (!found || (result.exitCode !== 0 && !found.length && !(check.stdin && result.exitCode === 1)) || found.length > PROJECT_CHECK_LIMITS.maxErrors) return null;
		errors.push(...found);
	}
	return errors;
}

const timeout = (promise, ms, signal) => {
	let timer, stop;
	return Promise.race([promise, new Promise(done => {
		stop = () => done(undefined);
		timer = setTimeout(stop, ms);
		if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, { once: true });
	})]).finally(() => { clearTimeout(timer); signal?.removeEventListener("abort", stop); });
};

/** Checks for one agent session. */
export class SessionChecks {
	constructor(run, cwd) {
		Object.assign(this, { run, cwd, projects: new Map(), files: new Map(), reported: new Set(), steered: new Set(), revision: 0, checked: 0, dirty: false, work: null, timer: null });
	}
	/** Start the before-edit run for every whole-project checker of a file. */
	prepare(file) {
		for (const check of detectChecks(file, this.cwd)) {
			if (check.stdin || !wanted(check) || this.projects.has(check.id) || this.projects.size >= PROJECT_CHECK_LIMITS.maxProjects) continue;
			const project = { check, baseline: undefined, late: false, latest: null, revision: this.revision };
			project.ready = this.run(check).then(errors => {
				// The files changed while the checker was still reading them.
				project.late ||= this.revision !== project.revision;
				project.settled = true;
				project.baseline = project.late ? undefined : errors;
				project.broken = errors === null;
			});
			this.projects.set(check.id, project);
		}
	}
	async beforeEdit(files, signal) {
		for (const file of files) this.prepare(file);
		await timeout(Promise.all([...this.projects.values()].map(project => project.ready)), this.waitMs ?? PROJECT_CHECK_LIMITS.baselineWaitMs, signal);
		for (const project of this.projects.values()) if (!project.settled) project.late = true;
	}
	edited(files) {
		this.revision++;
		for (const { path, before, after } of files) {
			const known = this.files.get(path);
			if (!known && this.files.size >= PROJECT_CHECK_LIMITS.maxFiles) continue;
			this.files.set(path, { before: known ? known.before : before, after, lint: known?.lint ?? new Map() });
		}
		this.dirty = true;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => { void this.check(); }, PROJECT_CHECK_LIMITS.settleMs);
		this.timer.unref?.();
	}
	check() {
		clearTimeout(this.timer);
		return this.work ??= (async () => {
			while (this.dirty) {
				this.dirty = false;
				const revision = this.revision;
				for (const project of this.projects.values()) {
					await project.ready;
					if (project.broken || !wanted(project.check)) continue;
					const errors = await this.run(project.check);
					if (errors) project.latest = project.baseline ? newErrors(project.baseline, errors) : this.onChangedLines(project.check, errors);
				}
				for (const [path, file] of this.files) await this.lint(path, file);
				this.checked = revision;
			}
		})().finally(() => { this.work = null; });
	}
	async lint(path, file) {
		const now = text(path);
		if (!now || now.length > PROJECT_CHECK_LIMITS.maxFileBytes) { file.lint.clear(); return; }
		for (const check of detectChecks(path, this.cwd)) {
			if (!check.stdin || !wanted(check)) continue;
			const state = file.lint.get(check.id) ?? { check };
			if (state.broken || state.text === now) continue;
			state.before ??= file.before ? await this.run(check, { stdin: file.before }) : [];
			const errors = state.before && await this.run(check, { stdin: now });
			if (errors) { state.text = now; state.latest = newErrors(state.before, errors); }
			else state.broken = true;
			file.lint.set(check.id, state);
		}
	}
	/** Without a clean starting run, only errors on the lines this session changed can be called new. */
	onChangedLines(check, errors) {
		const ranges = new Map([...this.files].map(([path, file]) => [slash(relative(check.root, path)), changedRange(file.before, file.after)]));
		return errors.filter(error => { const range = ranges.get(error.path); return range && error.line >= range[0] && error.line <= range[1]; });
	}
	current() {
		const groups = [...this.projects.values()].map(({ check, latest }) => ({ check, errors: latest ?? [] }));
		for (const file of this.files.values()) for (const { check, latest } of file.lint.values()) groups.push({ check, errors: latest ?? [] });
		return groups.filter(({ check }) => wanted(check));
	}
	#take(groups, seen) {
		const fresh = groups.map(({ check, errors }) => ({ check, errors: errors.filter(error => !seen.has(check.id + "\0" + keyOf(error))) })).filter(group => group.errors.length);
		for (const { check, errors } of fresh) for (const error of errors) seen.add(check.id + "\0" + keyOf(error));
		return fresh;
	}
	/** New errors in the files being edited, for the next tool result. Broken callers can wait for the end of the turn. */
	report() {
		if (this.checked !== this.revision) return null;
		const edited = new Set(this.files.keys());
		const fresh = this.#take(this.current().map(({ check, errors }) => ({ check, errors: errors.filter(error => edited.has(join(check.root, error.path))) })), this.reported);
		return fresh.length ? formatErrors(fresh, { cwd: this.cwd, heading: total => `Project checks: ${total} new error${total === 1 ? "" : "s"} since your edits.` }) : null;
	}
	/** Everything still new when the agent is about to finish, once per error. */
	async final(signal) {
		if (this.checked === this.revision && !this.work) { /* already up to date */ }
		else {
			await timeout(this.check(), Math.max(PROJECT_CHECK_LIMITS.stopWaitMs, runMs()), signal);
			if (this.checked !== this.revision) return null;
		}
		const fresh = this.#take(this.current(), this.steered);
		for (const { check, errors } of fresh) for (const error of errors) this.reported.add(check.id + "\0" + keyOf(error));
		return fresh.length ? formatErrors(fresh, { cwd: this.cwd, heading: total => `The project's own checks report ${total} error${total === 1 ? "" : "s"} that ${total === 1 ? "was" : "were"} not there before your edits:` }) : null;
	}
	dispose() { clearTimeout(this.timer); this.dirty = false; }
}

const EDITS = new Set(["write", "edit", "apply_patch"]);
/** Paths an edit call names, before it runs. */
export function targetPaths(name, args) {
	if (name === "write" || name === "edit") return typeof args?.file_path === "string" ? [args.file_path] : [];
	return [...String(args?.input ?? "").matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)].map(match => match[1].trim()).slice(0, PROJECT_CHECK_LIMITS.maxFiles);
}

export function registerProjectChecks(ctx) {
	const sessions = new WeakMap(), turns = new WeakMap();
	const stateOf = (scope, agent, create) => {
		const { session } = agent;
		let state = sessions.get(session);
		const cwd = scope.get?.("workingDirectory")?.get?.(session) ?? session.header?.cwd;
		if (state?.cwd !== cwd) { state?.dispose(); state = undefined; }
		if (!state && create && typeof cwd === "string") {
			state = new SessionChecks((check, options) => enqueue(() => sessions.get(session) === state ? runCheck(scope, session, check, options) : null), cwd);
			sessions.set(session, state);
		}
		return state;
	};
	const allowed = exec => featureEnabled("projectChecks") && exec?.agent && exec.host === undefined && exec.parent === undefined;
	ctx.on?.("session/disposed", session => { sessions.get(session)?.dispose(); sessions.delete(session); });
	ctx.inject?.(["tools", "shell"], scope => {
		scope.on("tools/pre-execute", async (exec, next) => {
			if (!allowed(exec) || (exec.name !== "read" && !EDITS.has(exec.name))) return next();
			try {
				const state = stateOf(scope, exec.agent, true);
				const paths = state ? (exec.name === "read" ? targetPaths("edit", exec.arguments) : targetPaths(exec.name, exec.arguments)).map(path => resolve(state.cwd, path)) : [];
				// Reading source is a good moment to start, so the first edit seldom has to wait.
				if (exec.name === "read") {
					if (scope.get?.("sandboxPolicy")?.resolve({ session: exec.agent.session }).mode !== "read-only") for (const path of paths) state.prepare(path);
				}
				else if (paths.length) await state.beforeEdit(paths, exec.signal);
			} catch (error) { scope.logger?.debug?.("dsh-enhanced project check skipped: " + (error?.message ?? error)); }
			return next();
		});
		scope.on("tools/post-execute", async (exec, result, next) => {
			const decision = await next();
			if (!allowed(exec) || decision?.kind !== "accept") return decision;
			try {
				const state = stateOf(scope, exec.agent, false);
				if (!state) return decision;
				if (EDITS.has(exec.name) && !result.isError) {
					const files = changedFiles(exec.name, result.value);
					if (files.length) { state.edited(files); turns.set(exec.agent, true); }
				}
				const report = featurePreferences().checkWhen === "finish" ? null : state.report(), content = decision.content ?? result.content;
				if (!report || !Array.isArray(content) || Object.hasOwn(decision, "value")) return decision;
				return { ...decision, content: [...content, { type: "text", text: report }] };
			} catch (error) {
				scope.logger?.debug?.("dsh-enhanced project check skipped: " + (error?.message ?? error));
				return decision;
			}
		});
		scope.on("agent/turn-stopping", async ({ agent, signal }) => {
			const waiting = () => signal?.aborted || typeof agent.steer !== "function" || agent.inbox?.nextStep?.length || agent.inbox?.nextTurn?.length;
			const state = sessions.get(agent.session);
			if (!featureEnabled("projectChecks") || featurePreferences().checkWhen === "edits" || !state || !turns.get(agent) || waiting()) return;
			turns.delete(agent);
			const report = await state.final(signal).catch(() => null);
			if (!report || waiting()) return;
			agent.steer(createUserMessage({ source: { kind: "dsh-enhanced-project-checks", form: "notice", summary: "New project errors" },
				content: [{ type: "text", text: report + "\nFix the ones your changes caused. If one is expected or unrelated, say so and finish." }] }));
		});
	});
}
