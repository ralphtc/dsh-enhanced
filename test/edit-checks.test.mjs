import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Edit checks with the real child checkers (Node permission-model worker, python3 -I,
// bash -n). No DSH host, model or GPU is used here; edit-checks-native.test.mjs covers
// the real tool pipeline.
import assert from "node:assert/strict";
import { changedFiles, checkFiles, classify, editCheckOptions, formatReport, htmlScripts, newMetrics, normalizeMessage, EDIT_CHECK_LIMITS } from "../lib/edit-checks.js";

const check = async (path, after, before = null) => checkFiles([{ path, before, after }], undefined, newMetrics());
const one = async (path, after, before) => { const reports = await check(path, after, before); return reports[0]?.failures ?? []; };

// Options
assert.deepEqual([editCheckOptions(undefined), editCheckOptions({}), editCheckOptions(true), editCheckOptions(false), editCheckOptions({ enabled: false })].map((o) => o.enabled), [true, true, true, false, false]);

// Classification
assert.equal(classify("/p/a.js", "").goal, "auto");
assert.equal(classify("/p/a.mjs", "").goal, "module");
assert.equal(classify("/p/a.cjs", "").goal, "commonjs");
assert.equal(classify("/p/a.ts", "").goal, "typescript");
assert.equal(classify("/p/a.json", "").goal, "json");
for (const skipped of ["/p/a.min.js", "/p/types.d.ts", "/p/a.tsx", "/p/a.jsx", "/p/tsconfig.json", "/p/tsconfig.build.json", "/p/.vscode/settings.json", "/p/README.md", "/p/a.vue"]) assert.equal(classify(skipped, "x"), null, skipped);
assert.equal(classify("/p/a.js", "// @flow\nconst a: number = 1;\n"), null, "Flow files are not plain JavaScript");
assert.equal(classify("/p/run", "#!/usr/bin/env python3\nprint(1)\n").language, "python");
assert.equal(classify("/p/run", "#!/bin/bash\necho\n").language, "shell");
assert.equal(classify("/p/run", "#!/usr/bin/env node\n"), null);
assert.equal(classify("/p/Makefile", "all:\n"), null);
console.log("PASS classification by extension and shebang; JSX, Flow, declarations, minified bundles and JSONC configs are left alone");

// Changed files from each tool's value shape
assert.deepEqual(changedFiles("write", { path: "/p/a.js", operation: "create", before: null, after: "x" }), [{ path: "/p/a.js", before: null, after: "x" }]);
assert.deepEqual(changedFiles("edit", { path: "/p/a.js", operation: "update", before: "a", after: "b" }), [{ path: "/p/a.js", before: "a", after: "b" }]);
const patch = { phase: "commit", cancelled: false, affectedPaths: [], operations: [
	{ index: 0, kind: "update", path: "/p/a.py", patchLine: 1, status: "completed", changes: [{ path: "/p/a.py", before: "x = 1\n", after: "x = (\n" }] },
	{ index: 1, kind: "delete", path: "/p/b.py", patchLine: 5, status: "completed", changes: [{ path: "/p/b.py", before: "y\n", after: null }] },
	{ index: 2, kind: "add", path: "/p/c.py", patchLine: 7, status: "failed", changes: [{ path: "/p/c.py", before: null, after: "z(\n" }] },
	{ index: 3, kind: "move", path: "/p/d.py", destination: "/p/e.py", patchLine: 9, status: "completed", changes: [{ path: "/p/d.py", before: "q\n", after: null }, { path: "/p/e.py", before: null, after: "q = 2\n" }] }
] };
assert.deepEqual(changedFiles("apply_patch", patch).map((f) => f.path), ["/p/a.py", "/p/e.py"], "completed adds/updates/move targets only");
assert.deepEqual(changedFiles("read", { path: "/p/a.js", after: "x" }), []);
assert.deepEqual(changedFiles("write", { path: 3, after: "x" }), []);
assert.equal(changedFiles("apply_patch", { operations: Array.from({ length: 20 }, (_, i) => ({ status: "completed", kind: "add", changes: [{ path: "/p/f" + i + ".js", before: null, after: "1" }] })) }).length, EDIT_CHECK_LIMITS.maxFiles);
console.log("PASS changed files come from the write/edit/apply_patch values (no file reads); failed operations and deletions are skipped");

// JavaScript
assert.deepEqual(await one("/p/a.js", "import x from 'y';\nexport const a = x + 1;\n"), [], "ES module syntax in .js");
assert.deepEqual(await one("/p/a.js", "const fs = require('fs');\nif (!fs) return;\nmodule.exports = 1;\n"), [], "CommonJS top-level return");
assert.deepEqual(await one("/p/a.js", "#!/usr/bin/env node\nconst r = await fetch('x');\nexport {};\n"), [], "hashbang and top-level await");
assert.deepEqual(await one("/p/a.js", "with (Math) { x = cos(0); }\n"), [], "sloppy script syntax");
let failures = await one("/p/a.js", "const a = 1;\nconst b = ;\n");
assert.deepEqual(failures, [{ name: "SyntaxError", message: "Unexpected token ';'", line: 2, column: 11 }]);
failures = await one("/p/a.js", "import x from 'y';\n\nexport const a = ;\n");
assert.deepEqual(failures, [{ name: "SyntaxError", message: "Unexpected token ';'", line: 3, column: 18 }], "module-goal errors are located");
failures = await one("/p/a.mjs", "export function f() {\n  return 1;\n");
assert.equal(failures[0].message, "Unexpected end of input"); assert.equal(failures[0].line, 3);
assert.deepEqual(await one("/p/App.js", "import React from 'react';\nexport default function App() {\n  return <div className=\"x\">hi</div>;\n}\n"), [], "JSX in .js is not reported");
console.log("PASS JavaScript: modules, CommonJS, hashbang, top-level await; errors located for both goals");

// TypeScript
assert.deepEqual(await one("/p/a.ts", "interface P { x: number }\nexport const f = (p: P): number => p.x as number;\n"), []);
assert.deepEqual(await one("/p/a.ts", "export enum Color { Red, Green }\nexport class C { constructor(private x: number) {} }\n"), [], "enums and parameter properties parse");
failures = await one("/p/a.ts", "const a: number = 1;\n\nconst b: string = ;\n");
assert.equal(failures[0].line, 3); assert.equal(failures[0].column, 19);
failures = await one("/p/a.ts", "import { x } from './x';\nexport const y: number = x +;\n");
assert.equal(failures.length, 1); assert.equal(failures[0].line, 2);
console.log("PASS TypeScript: types stripped in place, enums via transform, errors located");

// JSON
assert.deepEqual(await one("/p/a.json", '{ "a": 1, "b": [1, 2] }\n'), []);
failures = await one("/p/package.json", '{\n  "name": "x",\n  "version": "1"\n  "main": "y"\n}\n');
assert.equal(failures[0].line, 4); assert.equal(failures[0].name, "SyntaxError");
assert.deepEqual(await one("/p/a.json", '{\n  // comment\n  "a": 1\n}\n'), [], "comment errors are treated as JSONC");
console.log("PASS JSON: valid, invalid with line/column, comments treated as JSONC");

// HTML inline scripts
const html = "<!doctype html>\n<html>\n<head>\n<script src=\"x.js\"></script>\n<script type=\"importmap\">{ \"imports\": {} }</script>\n</head>\n<body>\n<script>\n  const ok = 1;\n  const bad = ;\n</script>\n<script type=\"module\">\n  import x from './x.js';\n  export const y = ;\n</script>\n<script type=\"text/babel\">const a = <div/>;</script>\n</body>\n</html>\n";
const scripts = htmlScripts(html);
assert.deepEqual(scripts.map((s) => [s.goal, s.line]), [["json", 5], ["script", 8], ["module", 12]]);
failures = await one("/p/index.html", html);
assert.deepEqual(failures.map((f) => [f.script, f.line, f.message]), [[2, 10, "Unexpected token ';'"], [3, 14, "Unexpected token ';'"]], "inline errors are mapped to file lines");
assert.equal(htmlScripts("<?php echo 1; ?>\n<script>{{ x }}</script>"), null);
assert.deepEqual(await one("/p/t.html", "<script>var a = {{ data }};</script>\n"), [], "template placeholders are skipped");
assert.deepEqual(await one("/p/game.html", "<html><body><canvas></canvas><script>\nconst c = document.querySelector('canvas');\nfunction loop() { requestAnimationFrame(loop); }\nloop();\n</script></body></html>\n"), []);
console.log("PASS HTML: classic, module and JSON inline scripts checked with file line numbers; src, babel and templates skipped");

// Python
assert.deepEqual(await one("/p/a.py", "def f(x: int) -> int:\n    match x:\n        case 1:\n            return 2\n    return x\n"), []);
failures = await one("/p/a.py", "def f(:\n    pass\n");
assert.deepEqual(failures, [{ name: "SyntaxError", message: "invalid syntax", line: 1, column: 7 }]);
failures = await one("/p/a.py", "def g():\n\treturn 1\n        return 2\n");
assert.equal(failures[0].name, "TabError");
assert.equal((await one("/p/a.py", "return 5\n"))[0].message, "'return' outside function", "compile-stage errors too");
const marker = join(tmpdir(), "parse-only-" + randomUUID());
assert.deepEqual(await one("/p/a.py", "from pathlib import Path\nPath(" + JSON.stringify(marker) + ").touch()\n"), []);
console.log("PASS Python: compile() catches syntax, indentation and compile-stage errors without running code");

// Shell
assert.deepEqual(await one("/p/a.sh", "#!/bin/bash\nfor f in *; do\n  echo \"$f\"\ndone\n"), []);
failures = await one("/p/a.sh", "if true; then\n  echo hi\nfi fi\n");
assert.equal(failures[0].line, 3); assert.match(failures[0].message, /syntax error near unexpected token/);
assert.deepEqual(await one("/p/a.sh", "touch '" + marker.replaceAll("'", "'\\''") + "'\n"), []);
console.log("PASS shell: bash -n reports the first syntax error line");

// Nothing ran
const { existsSync } = await import("node:fs");
assert.equal(existsSync(marker), false, "checks parse only");

// Only new errors
assert.deepEqual(await check("/p/a.js", "const a = 1;\nconst b = ;\nconst c = 3;\n", "const a = 1;\nconst b = ;\n"), [], "an error the file already had is not repeated");
assert.equal((await check("/p/a.js", "const a = 1;\nconst b = ;\n", "const a = 1;\n")).length, 1, "an error the edit introduced is reported");
assert.equal((await check("/p/a.js", "function f() {\n  return 1;\n", null))[0].created, true);
assert.deepEqual(await check("/p/a.js", "const a = 1;\n", "const a = ;\n"), [], "fixing an error reports nothing");
assert.deepEqual(await check("/p/a.py", "x = (\n", "x = (\n"), [], "unchanged text is not checked");
assert.deepEqual(await check("/p/a.json", "  \n"), [], "blank files are not checked");
assert.equal(normalizeMessage(`Unexpected token 'x', "{ x }" is not valid JSON`), "Unexpected token 'x'");
assert.equal(normalizeMessage("Expected ',' or '}' after property value in JSON at position 25 (line 3 column 1)"), "Expected ',' or '}' after property value");
console.log("PASS only errors the change introduced are reported");

// Report format and size
const big = Array.from({ length: 40 }, (_, i) => ({ path: "/p/f" + i + ".py", created: false, text: "x = (\n", failures: [{ name: "SyntaxError", message: "'(' was never closed", line: 1, column: 5 }] }));
const text = formatReport(big);
assert(text.length <= EDIT_CHECK_LIMITS.maxChars, text.length);
assert.match(text, /^Syntax check after this change \(parse only; nothing was run\):\n- \/p\/f0\.py:1:5: SyntaxError: '\(' was never closed\n    1 \| x = \(\n/);
assert.match(text, /- … \d+ more\nThe change was saved as written\./);
console.log("PASS the appended note is bounded to " + EDIT_CHECK_LIMITS.maxChars + " characters with a source excerpt per error");

// Limits, cancellation and timing
const metrics = newMetrics();
const huge = "const a = 1;\n".repeat(Math.ceil((EDIT_CHECK_LIMITS.maxBytes + 1) / 13));
assert.deepEqual(await checkFiles([{ path: "/p/huge.js", before: null, after: huge + "const b = ;\n" }], undefined, metrics), []);
assert.equal(metrics.skipped, 1, "oversized files are skipped");
const aborted = AbortSignal.abort();
assert.deepEqual(await checkFiles([{ path: "/p/a.js", before: null, after: "const b = ;\n" }], aborted, newMetrics()), [], "a cancelled call reports nothing");
const started = performance.now();
await Promise.all(Array.from({ length: 6 }, (_, i) => checkFiles([{ path: "/p/c" + i + ".js", before: null, after: "export const a = " + i + ";\n" }], undefined, newMetrics())));
const elapsed = performance.now() - started;
const single = performance.now();
await check("/p/one.js", "export const a = 1;\n");
console.log(`PASS limits: oversized and cancelled checks add nothing; one clean check ${(performance.now() - single).toFixed(0)} ms, six concurrent ${elapsed.toFixed(0)} ms`);
