// Parse-only checker for edit checks, run as a child of DSH under Node's permission
// model (no file system, no child processes, no workers). It reads a JSON list of
// sources on stdin and writes one JSON result per source. Nothing is evaluated:
// vm.Script, vm.compileFunction and vm.SourceTextModule only compile, and
// stripTypeScriptTypes only rewrites text.
import vm from "node:vm";
import { stripTypeScriptTypes } from "node:module";

// The CommonJS wrapper's parameters: a .js/.cjs file may `return` at top level.
const CJS = ["exports", "require", "module", "__filename", "__dirname"];
// Script-goal failures that mean "this is a module".
const MODULE_SYNTAX = /Cannot use import statement outside a module|Unexpected token 'export'|await is only valid in async functions and the top level bodies of modules|Cannot use 'import\.meta' outside a module/;

/** Line and column from a V8 or TypeScript syntax error's "name:line / source / ^" header. */
function located(error) {
	const lines = String(error?.stack ?? "").split("\n");
	const head = /:(\d+)$/.exec(lines[0] ?? "");
	const result = { message: String(error?.message ?? error) };
	if (!head) return result;
	result.line = Number(head[1]);
	for (const line of lines.slice(1, 6)) {
		const caret = /^(\s*)\^/.exec(line);
		if (caret) { result.column = caret[1].length + 1; break; }
	}
	return result;
}

function commonjs(code) {
	try { vm.compileFunction(code, CJS, { filename: "input" }); return null; } catch (error) { return { name: error?.name ?? "SyntaxError", ...located(error) }; }
}
function script(code) {
	try { new vm.Script(code, { filename: "input" }); return null; } catch (error) { return { name: error?.name ?? "SyntaxError", ...located(error) }; }
}
function module(code) {
	// SourceTextModule reports module-goal errors without a position; the parent
	// locates the rare failure with `node --check --input-type=module -`.
	try { new vm.SourceTextModule(code, { identifier: "input" }); return null; } catch (error) { return { name: error?.name ?? "SyntaxError", message: String(error?.message ?? error), locate: true }; }
}
function auto(code) {
	const asScript = commonjs(code);
	if (!asScript) return null;
	const asModule = module(code);
	if (!asModule) return null;
	const failure = MODULE_SYNTAX.test(asScript.message) ? asModule : asScript;
	// JSX in a .js file (React): this checker has no JSX parser, so leave it alone.
	return failure.message === "Unexpected token '<'" ? { skip: "jsx" } : failure;
}
function json(code) {
	try { JSON.parse(code); return null; } catch (error) {
		const message = String(error?.message ?? error);
		const offset = /at position (\d+)/.exec(message)?.[1];
		// A comment where the parser stopped: a JSONC file (configs that allow comments).
		if (offset !== undefined && /^\/[/*]/.test(code.slice(Number(offset)))) return { skip: "jsonc" };
		const at = /\(line (\d+) column (\d+)\)/.exec(message);
		if (at) return { name: "SyntaxError", message, line: Number(at[1]), column: Number(at[2]) };
		const position = /at position (\d+)/.exec(message);
		if (position) {
			const before = code.slice(0, Number(position[1]));
			const line = before.split("\n").length;
			return { name: "SyntaxError", message, line, column: Number(position[1]) - before.lastIndexOf("\n") };
		}
		return { name: "SyntaxError", message };
	}
}
function typescript(code, goal) {
	let stripped;
	try { stripped = stripTypeScriptTypes(code, { mode: "strip" }); } catch (error) {
		if (error?.code === "ERR_INVALID_TYPESCRIPT_SYNTAX") return { name: "SyntaxError", ...located(error) };
		if (error?.code !== "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX") return { skip: "typescript" };
		// Enums, namespaces, parameter properties: a full transform parses them, but its
		// output no longer lines up with the source, so stop at the transform's verdict.
		try { stripTypeScriptTypes(code, { mode: "transform" }); return null; } catch (transformError) {
			return transformError?.code === "ERR_INVALID_TYPESCRIPT_SYNTAX" ? { name: "SyntaxError", ...located(transformError) } : { skip: "typescript" };
		}
	}
	// Strip mode blanks types in place, so positions in `stripped` are source positions.
	const failure = goal === "module" ? module(stripped) : goal === "commonjs" ? commonjs(stripped) : auto(stripped);
	return failure?.locate ? { ...failure, code: stripped } : failure;
}

function check({ goal, code }) {
	switch (goal) {
		case "commonjs": return commonjs(code);
		case "script": return script(code);
		case "module": return module(code);
		case "auto": return auto(code);
		case "json": return json(code);
		case "typescript": case "typescript-module": case "typescript-commonjs":
			return typescript(code, goal === "typescript-module" ? "module" : goal === "typescript-commonjs" ? "commonjs" : "auto");
		default: return { skip: "goal" };
	}
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
	const results = [];
	for (const item of JSON.parse(input)) {
		let failure;
		try { failure = check(item); } catch (error) { failure = { skip: String(error?.name ?? "error") }; }
		results.push({ id: item.id, ...(failure ? { failure } : {}) });
	}
	process.stdout.write(JSON.stringify(results));
});
