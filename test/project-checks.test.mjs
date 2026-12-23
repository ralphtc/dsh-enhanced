import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SessionChecks, changedRange, detectChecks, newErrors, parseCargo, parseEslint, parseGithub, parseGo, parseMypy, parsePyright, parseRuff, parseTsc, runCheck, targetPaths } from "../lib/project-checks.js";

function project(t, files) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "dshe-checks-")));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const put = (path, data) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), data); };
	for (const [path, data] of Object.entries(files)) put(path, data);
	return { root, put, at: path => join(root, path) };
}
/** A shell service that really runs commands and records the policy each one had. */
function shellContext({ mode = "workspace-write", confined = true, policies = true } = {}) {
	const calls = [];
	const shell = { sandboxMode: confined ? "workspace-write" : undefined, resolve: request => request, async execute(spec) {
		calls.push(spec);
		const child = spawn("bash", ["-c", spec.command], { cwd: spec.workdir, env: { ...process.env, ...spec.env }, signal: spec.signal });
		child.on("error", () => {});
		let stdout = "", stderr = "";
		child.stdout.on("data", data => { stdout += data; }); child.stderr.on("data", data => { stderr += data; });
		child.stdin.on("error", () => {}); child.stdin.end(spec.stdin ?? "");
		const exitCode = await new Promise(done => child.on("close", done));
		return { result: async () => ({ exitCode, signal: null, timedOut: false, aborted: false, stdout: { text: stdout, truncated: false }, stderr: { text: stderr, truncated: false } }) };
	} };
	const sandboxPolicy = policies ? { resolve: request => ({ mode: request.mode ?? mode }) } : undefined;
	return { calls, ctx: { shell, get: name => name === "sandboxPolicy" ? sandboxPolicy : undefined } };
}
// Stand-ins for project-installed tools: every line with BAD is an error.
const TSC = `const fs=require("fs"),path=require("path");let n=0;for(const f of fs.readdirSync("src"))fs.readFileSync(path.join("src",f),"utf8").split("\\n").forEach((l,i)=>{if(l.includes("BAD")){n++;console.log("src/"+f+"("+(i+1)+",1): error TS2322: "+l.trim())}});process.exit(n?2:0)`;
const ESLINT = `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=s.split("\\n").flatMap((l,i)=>l.includes("var ")?[{severity:2,line:i+1,ruleId:"no-var",message:"Unexpected var"}]:l.includes("warn")?[{severity:1,line:i+1,ruleId:"w",message:"w"}]:[]);console.log(JSON.stringify([{messages:m}]));process.exit(m.some(x=>x.severity===2)?1:0)})`;
const typed = { ".git/HEAD": "", "package.json": "{}", "tsconfig.json": "{}", "node_modules/typescript/bin/tsc": TSC, "node_modules/eslint/bin/eslint.js": ESLINT, "eslint.config.js": "", "src/a.ts": "ok\nBAD old\n", "src/b.ts": "ok\n" };

test("detection uses only configured, project-installed tools inside the working folder", t => {
	const p = project(t, { ...typed, "packages/app/x.ts": "", "bare/.git/HEAD": "", "bare/x.ts": "", "bare/tsconfig.json": "{}" });
	assert.deepEqual(detectChecks(p.at("src/a.ts"), p.root).map(c => c.label), ["tsc", "eslint"]);
	assert.equal(detectChecks(p.at("packages/app/x.ts"), p.at("packages/app"))[0].root, p.root);
	assert.deepEqual(detectChecks(p.at("src/a.js"), p.root).map(c => c.label), ["eslint"]);
	assert.deepEqual(detectChecks(p.at("bare/x.ts"), p.at("bare")), []);
	assert.deepEqual(detectChecks("/etc/hosts.ts", p.root), []); assert.deepEqual(detectChecks(p.at("node_modules/m/x.ts"), p.root), []);
	assert.deepEqual(detectChecks(p.at("README.md"), p.root), []);
});

test("type check commands follow safe project scripts and solution files", t => {
	const p = project(t, { ...typed, "package.json": JSON.stringify({ scripts: { typecheck: "tsc -p tsconfig.check.json" } }) });
	assert.deepEqual(detectChecks(p.at("src/a.ts"), p.root)[0].commands, ["node 'node_modules/typescript/bin/tsc' --noEmit -p tsconfig.check.json --pretty false"]);
	for (const script of ["tsc && rm -rf x", "tsc --watch", "tsc -b", "tsc $(id)", "node evil.js"]) {
		p.put("package.json", JSON.stringify({ scripts: { typecheck: script } }));
		assert.deepEqual(detectChecks(p.at("src/a.ts"), p.root)[0].commands, ["node 'node_modules/typescript/bin/tsc' --noEmit -p tsconfig.json --pretty false"], script);
	}
	p.put("tsconfig.json", `{ "files": [], // solution\n "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }] }`);
	assert.equal(detectChecks(p.at("src/a.ts"), p.root)[0].commands.length, 2);
});

test("Python, Go, Rust and Biome projects are recognised", t => {
	const p = project(t, { ".git/HEAD": "", "pyproject.toml": "[tool.ruff]\n[tool.mypy]\nfiles = ['src']\n[tool.pyright]\n", ".venv/bin/ruff": "", "a.py": "", "go.mod": "", "m.go": "", "Cargo.toml": "", "m.rs": "", "biome.json": "{}", "node_modules/@biomejs/biome/bin/biome": "", "x.js": "" });
	const python = detectChecks(p.at("a.py"), p.root);
	assert.deepEqual(python.map(c => c.label), ["ruff", "pyright", "mypy"]);
	assert.match(python[0].commands[0], /^\.venv\/bin\/ruff check .*--stdin-filename 'a\.py' -$/); assert.doesNotMatch(python[2].commands[0], / \.$/);
	assert.equal(detectChecks(p.at("m.go"), p.root)[0].label, "go vet"); assert.equal(detectChecks(p.at("m.rs"), p.root)[0].writes, true);
	assert.equal(detectChecks(p.at("x.js"), p.root)[0].label, "biome");
});

test("each checker's own output format is read", () => {
	const root = "/w", file = "/w/a.x", at = (parse, out) => parse({ stdout: "", stderr: "", ...out }, { root, file }).map(e => [e.path, e.line, e.rule, e.message]);
	assert.deepEqual(at(parseTsc, { stdout: "src/a.ts(3,7): error TS2322: Type 'x'.\n  detail\nerror TS5033: no" }), [["src/a.ts", 3, "TS2322", "Type 'x'."]]);
	assert.deepEqual(at(parseEslint, { stdout: "note\n" + JSON.stringify([{ messages: [{ severity: 2, line: 4, ruleId: "no-var", message: "m" }, { severity: 1 }, { severity: 2, fatal: true }] }]) }), [["a.x", 4, "no-var", "m"]]);
	assert.deepEqual(at(parseRuff, { stdout: JSON.stringify([{ code: "F401", message: "unused", location: { row: 2 } }]) }), [["a.x", 2, "F401", "unused"]]);
	assert.deepEqual(at(parseGithub, { stdout: "::error title=lint/x,file=src/b.ts,line=5,endLine=5,col=1,endColumn=2::bad" }), [["src/b.ts", 5, "lint/x", "bad"]]);
	assert.deepEqual(at(parsePyright, { stdout: "/w/p.py\n  /w/p.py:7:5 - error: \"x\" is unknown (reportUndefinedVariable)\n  /w/p.py:8:1 - warning: w" }), [["p.py", 7, "reportUndefinedVariable", "\"x\" is unknown"]]);
	assert.deepEqual(at(parseMypy, { stdout: "p.py:3:5: error: Bad type  [arg-type]\np.py:3: note: n" }), [["p.py", 3, "arg-type", "Bad type"]]);
	assert.deepEqual(at(parseGo, { stderr: "# m\nvet: ./x.go:3:2: undefined: foo" }), [["x.go", 3, "vet", "undefined: foo"]]);
	assert.deepEqual(at(parseCargo, { stderr: "src/main.rs:2:5: error[E0308]: mismatched types\nsrc/main.rs:3:1: warning: w" }), [["src/main.rs", 2, "E0308", "mismatched types"]]);
});

test("moved errors are old, extra copies are new", () => {
	const e = (line, message = "m") => ({ path: "a", rule: "r", message, line });
	assert.deepEqual(newErrors([e(1)], [e(9)]), []); assert.deepEqual(newErrors([e(1)], [e(1), e(5)]).map(x => x.line), [5]);
	assert.deepEqual(changedRange("a\nb\nc", "a\nX\nY\nc"), [2, 3]); assert.deepEqual(changedRange(null, "a\nb"), [1, 2]);
	assert.deepEqual(targetPaths("apply_patch", { input: "*** Update File: a.ts\n*** Add File: b.ts" }), ["a.ts", "b.ts"]);
});

test("only errors caused by the edits are reported, each once, then once more before finishing", async t => {
	const p = project(t, typed), { ctx, calls } = shellContext();
	const checks = new SessionChecks((check, options) => runCheck(ctx, {}, check, options), p.root);
	t.after(() => checks.dispose());
	const edit = (path, before, after) => { p.put(path, after); checks.edited([{ path: p.at(path), before, after }]); };
	await checks.beforeEdit([p.at("src/a.ts")]);
	edit("src/a.ts", "ok\nBAD old\n", "moved\nok\nBAD old\nBAD new\nvar x\nwarn\n"); p.put("src/b.ts", "BAD caller\n");
	assert.equal(checks.report(), null, "nothing is reported before the check ran");
	await checks.check();
	const report = checks.report();
	assert.match(report, /2 new errors/); assert.match(report, /src\/a\.ts:4 tsc TS2322: BAD new/); assert.match(report, /src\/a\.ts:5 eslint no-var/);
	assert.doesNotMatch(report, /old|caller/); assert.equal(checks.report(), null);
	const final = await checks.final();
	assert.match(final, /3 errors/); assert.match(final, /src\/b\.ts:1 tsc TS2322: BAD caller/);
	assert.equal(await checks.final(), null);
	edit("src/a.ts", "", "ok\nBAD old\n"); p.put("src/b.ts", "ok\n");
	assert.equal(await checks.final(), null);
	assert.ok(calls.every(call => call.sandboxPolicy.mode === "read-only"), "checkers only read");
});

test("a late or missing baseline falls back safely", async t => {
	const p = project(t, typed);
	let release; const gate = new Promise(done => { release = done; });
	const { ctx } = shellContext(); let first = true;
	const slow = new SessionChecks(async (check, options) => { if (first) { first = false; await gate; } return runCheck(ctx, {}, check, options); }, p.root);
	t.after(() => slow.dispose());
	slow.waitMs = 20; await slow.beforeEdit([p.at("src/a.ts")]);
	p.put("src/a.ts", "ok\nBAD old\nBAD new\n"); release();
	slow.edited([{ path: p.at("src/a.ts"), before: "ok\nBAD old\n", after: "ok\nBAD old\nBAD new\n" }]);
	const report = await slow.final();
	assert.match(report, /1 error that was/); assert.match(report, /a\.ts:3 /);
	const broken = project(t, { ...typed, "node_modules/typescript/bin/tsc": "console.error('crash');process.exit(3)" });
	const quiet = new SessionChecks((check, options) => runCheck(ctx, {}, check, options), broken.root);
	t.after(() => quiet.dispose());
	await quiet.beforeEdit([broken.at("src/a.ts")]); quiet.edited([{ path: broken.at("src/a.ts"), before: "", after: "BAD" }]);
	assert.equal(await quiet.final(), null);
});

test("checkers that can run project code need confinement; builds need a writable session", async t => {
	const p = project(t, typed), [tsc, eslint] = detectChecks(p.at("src/a.ts"), p.root);
	const open = shellContext({ confined: false });
	assert.equal(await runCheck(open.ctx, {}, eslint, { stdin: "var x" }), null); assert.equal(open.calls.length, 0);
	assert.equal((await runCheck(open.ctx, {}, tsc)).length, 1);
	const build = { ...tsc, writes: true }, read = shellContext({ mode: "read-only" }), full = shellContext({ mode: "danger-full-access" });
	assert.equal(await runCheck(read.ctx, {}, build), null); assert.equal(read.calls.length, 0);
	await runCheck(full.ctx, {}, build); assert.equal(full.calls[0].sandboxPolicy.mode, "workspace-write");
	assert.equal(await runCheck({ get: () => undefined }, {}, tsc), null);
});
