import assert from "node:assert/strict";
import test from "node:test";
import { closestWindow, editHint, patchHints, patchUpdates, registerEditHints, similarity } from "../lib/edit-hints.js";

const file = ["import a from \"a\";", "", "function total(items) {", "\tlet sum = 0;", "\tfor (const item of items) sum += item.price;", "\treturn sum;", "}", "", "function other() {", "\treturn 1;", "}", ""].join("\n");

test("a near miss shows the exact lines and the first difference", () => {
	const hint = editHint(file, "\tlet sum = 0;\n\tfor (const item of items) sum += item.cost;\n\treturn sum;", "x", "FS_EDIT_NOT_FOUND");
	assert.match(hint, /lines 4–6:/); assert.ok(hint.includes("\tfor (const item of items) sum += item.price;")); assert.match(hint, /First difference, line 2 of old_string: .*item\.cost/);
	assert.match(editHint(file, "  let sum = 0;\n  for (const item of items) sum += item.price;", "x", "FS_EDIT_NOT_FOUND"), /only spacing/);
});
test("no plausible match stays silent", () => {
	assert.equal(editHint(file, "SELECT id FROM customers WHERE region = 'north'", "x", "FS_EDIT_NOT_FOUND"), null);
	assert.equal(closestWindow([], ["abc"]), null); assert.equal(similarity("", "abc"), 0);
});
test("applied and ambiguous edits are named", () => {
	assert.match(editHint(file, "return zero;", "\treturn sum;\n}", "FS_EDIT_NOT_FOUND"), /already in the file at line 6/);
	assert.match(editHint(file, "return ", "yield ", "FS_AMBIGUOUS_EDIT"), /lines 6, 10\./);
});
test("patches: the failing hunk, wrong order and several files", () => {
	const patch = "*** Begin Patch\n*** Add File: n.txt\n+hi\n*** Update File: a.js\n@@ function total(items) {\n \tlet sum = 0;\n-\tfor (const item of items) sum += item.cost;\n+\tnope\n*** Update File: b.js\n@@\n-old\n+new\n*** End Patch";
	const files = patchUpdates(patch);
	assert.deepEqual(files.map(f => [f.path, f.hunks.length]), [["a.js", 1], ["b.js", 1]]);
	assert.match(patchHints(file, files[0].hunks)[0], /lines 4–5:/);
	const order = patchUpdates("*** Update File: a.js\n@@\n-\treturn 1;\n+\treturn 2;\n@@\n-\tlet sum = 0;\n+\tlet sum = 1;\n")[0];
	assert.match(patchHints(file, order.hunks)[0], /line 4, above the previous hunk/);
	assert.deepEqual(patchHints(file, patchUpdates("*** Update File: a.js\n@@\n-\treturn 1;\n+\treturn 2;\n")[0].hunks), []);
});
test("the listener only extends failed matches and leaves every other result alone", async () => {
	let listener;
	const scope = { on: (_name, fn) => { listener = fn; }, get: () => undefined, fs: {
		resolve: async path => ({ path }), stat: async () => ({ type: "file", size: file.length }), readText: async () => file } };
	registerEditHints({ inject: (_names, start) => start(scope) });
	const failed = { isError: true, error: { message: "no", info: { code: "FS_EDIT_NOT_FOUND" } }, content: [{ type: "text", text: "Error" }] };
	const exec = { name: "edit", arguments: { file_path: "a.js", old_string: "\tlet sum = 1;", new_string: "x" } };
	const accept = async () => ({ kind: "accept" });
	assert.equal((await listener(exec, failed, accept)).content.length, 2);
	assert.equal((await listener({ ...exec, host: { id: "remote" } }, failed, accept)).content, undefined);
	assert.equal((await listener(exec, { ...failed, error: { info: { code: "FS_STALE_VERSION" } } }, accept)).content, undefined);
	assert.equal((await listener(exec, { isError: false, content: [] }, accept)).content, undefined);
	scope.fs.readText = async () => { throw new Error("denied"); };
	assert.equal((await listener(exec, failed, accept)).content, undefined);
});
