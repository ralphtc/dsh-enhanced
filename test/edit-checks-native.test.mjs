import { registerDeliverables } from "../lib/deliverable-checks.js";
import { activity,createIdleGuard } from "../lib/activity.js";
import { registerProgress } from "../lib/progress.js";
const guarded=process.argv.includes("--guarded");
import { registerVerification } from "../lib/verification.js";
import { registerCheckOutput } from "../lib/check-output.js";
import * as Persistence from "@deepseek-ai/dsh-session-persistence-jsonl";
import Pruner from "@deepseek-ai/dsh-compaction-tool-result-pruner";
import { registerRecall, recall } from "../lib/recall.js";
import { appendPluginRecord } from "@deepseek-ai/dsh-session-store";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { registerTaskQuality, taskState } from "../lib/task-quality.js";
// Edit checks through the real DSH loop, tool pipeline and filesystem tools (write,
// edit, apply_patch over dsh-fs-local in a temporary directory). The provider is a
// scripted in-memory oracle; no host, model or GPU is used.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Context } from "@deepseek-ai/cordis";
import Sessions from "@deepseek-ai/dsh-session-store";
import SessionData from "@deepseek-ai/dsh-session-data-persisted";
import Projections from "@deepseek-ai/dsh-session-projection";
import Llm, { createUserMessage } from "@deepseek-ai/dsh-llm";
import Meter from "@deepseek-ai/dsh-token-meter";
import Agents from "@deepseek-ai/dsh-agent";
import Loop from "@deepseek-ai/dsh-agent-loop";
import Tools from "@deepseek-ai/dsh-tools";
import * as NativeToolRegistry from "@deepseek-ai/dsh-tool-registry-native";
import Prompt from "@deepseek-ai/dsh-system-prompt";
import Commands from "@deepseek-ai/dsh-commands";
import Jobs from "@deepseek-ai/dsh-jobs-local";
import FsLocal from "@deepseek-ai/dsh-fs-local";
import WorkingDirectory from "@deepseek-ai/dsh-working-directory";
import * as ToolFs from "@deepseek-ai/dsh-tool-fs";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai/models";
import { registerAnsweredMessages } from "../lib/answered-messages.js";
import { bindUiPreferences, saveUiPreferences, featurePreferences } from "../lib/ui-preferences.js";
import { registerEditChecks } from "../lib/edit-checks.js";

const NOTE = "Syntax check after this change (parse only; nothing was run):";
const dir = mkdtempSync(join(tmpdir(), "dsh-edit-checks-"));
const target = { provider: "edit-oracle", model: "fixture" };
const model = { ...target, id: target.model, name: target.model, api: "openai-completions", baseUrl: "https://invalid.invalid", contextWindow: 60000, maxTokens: 32768, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const script = [], requests = [];
const provider = createProvider({ id: target.provider, baseUrl: model.baseUrl, models: [model], auth: { apiKey: { name: "fixture", async resolve() { return { auth: { apiKey: "fixture" }, source: "fixture" }; } } }, api: {
	stream() { throw Error("Unexpected provider method"); },
	streamSimple(m, context) {
		requests.push(structuredClone(context.messages));
		const call = script.shift();
		const content = call ? [{ type: "toolCall", id: "call-" + requests.length, name: call.name, arguments: call.arguments }] : [{ type: "text", text: "Done." }];
		const message = { role: "assistant", api: m.api, provider: m.provider, model: m.id, content, stopReason: call ? "toolUse" : "stop", timestamp: Date.now(), usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		return { async *[Symbol.asyncIterator]() {
			if (call) { yield { type: "toolcall_start", contentIndex: 0, partial: message }; yield { type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial: message }; }
			else { yield { type: "text_start", contentIndex: 0, partial: message }; yield { type: "text_delta", contentIndex: 0, delta: "Done.", partial: message }; yield { type: "text_end", contentIndex: 0, content: "Done.", partial: message }; }
			yield { type: "done", reason: message.stopReason, message };
		} };
	}
} });
const adapter = new PiAiAdapter({ profiles: () => new Map([[target.provider, { piProvider: provider, modelErrors: new Map(), configuredMaxTokens: new Map([[target.model, 32768]]), streamIdleTimeoutMs: 10000 }]]), resolveApiKey: async () => "fixture" });
const ctx = new Context(), fibers = [], handles = [], notices = [];
const log = { info(s) { notices.push(s); }, warn(s) { notices.push(s); }, error(s) { notices.push(s); }, debug(s) { notices.push(s); } };
ctx.reflect.provide("logger", Object.assign(() => log, log));
const mount = async (plugin, config) => { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); };
const events = (session) => Array.from({ length: session.seq }, (_, n) => session.eventAt(n));
const user = (text) => createUserMessage({ source: { kind: "user" }, content: [{ type: "text", text }] });
const texts = (message) => message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
/** Run one turn of scripted tool calls; returns the durable tool results' text, in order. */
async function turn(agent, calls) {
	script.push(...calls);
	const before = agent.session.seq;
	agent.followup(user("go"));
	await agent.whenIdle();
	return events(agent.session).slice(before).filter((e) => e.type === "tool/result").map((e) => ({ text: texts(e.data.message), isError: e.data.isError === true || /^Error:/.test(texts(e.data.message)) }));
}
/** The text of the tool result the model received in its latest request. */
const lastToolResultSeen = () => {
	const messages = requests.at(-1);
	const result = [...messages].reverse().find((m) => m.role === "toolResult");
	return result.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
};

try {
	for (const plugin of [Sessions, SessionData, Projections, Llm, Meter, Agents, Tools, NativeToolRegistry, Prompt, Commands, Jobs]) await mount(plugin);
	await mount(Persistence, {root:join(dir,"sessions"),compression:"zstd"});
	const mode=guarded ? "workspace-write" : "read-only";
	ctx.reflect.provide("sandboxPolicy",{defaultMode:mode,resolve:()=>({mode,workspaceRoot:dir})});
	await mount(guarded ? (await import("@deepseek-ai/dsh-fs-sandbox")).default : FsLocal, { cwd: dir });
	await mount(WorkingDirectory, { defaultDirectory: dir });
	if (guarded) {
		await mount(await import("@deepseek-ai/dsh-fs-observation-policy"));
		await mount(await import("@deepseek-ai/dsh-repeat-tool-reminder"),{thresholds:[3,5,8],include:[],exclude:[],restartCountAfter:[],argumentsPreviewChars:500});
	}
	registerAnsweredMessages(ctx, () => featurePreferences().answeredNote);
	registerProgress(ctx);
	registerDeliverables(ctx);
	await mount(await import("@deepseek-ai/dsh-tool-present"),{maxFiles:4});
	const idleGuard=createIdleGuard(ctx);
	await mount(ToolFs, { read: true, readImage: false, write: true, edit: true, applyPatch: true });
	ctx.llm.registerAdapter([target.provider], adapter);
	const status = registerEditChecks(ctx, {});
	registerTaskQuality(ctx, appendPluginRecord);
	registerCheckOutput(ctx);
	await mount(Pruner, {});

	registerRecall(ctx,appendPluginRecord);
	let features = { recall_result: false };
	const unbind = bindUiPreferences({
		read: () => ({}), readFeatures: () => features, writeFeatures: next => { features = next; }
	});
	try {
		assert.equal(ctx.tools.get("recall_result"), undefined);
		assert.ok(ctx.tools.get("verify_package"));
		for (const on of [false, true, false, true]) {
			await saveUiPreferences({ features: { recall_result: on, verify_package: on, editChecks: on } });
			assert.equal(!!ctx.tools.get("recall_result"), on);
			assert.equal(!!ctx.tools.get("verify_package"), on);
			assert.equal(status().enabled, on);
			assert.ok(ctx.tools.get("write"));
		}
		console.log("PASS profile switches remove and restore tools in the native registry");
	} finally { unbind(); }
	let builds=0, failCheck=false;
	ctx.tools.register(defineTool({ name: "bash", description: "Synthetic typed check", parameters: { command: { type: "string", required: true } },
		output: { schema: { type: "object", additionalProperties: false, properties: {
			exitCode: { type: "number", required: true }, kind:{type:"string"}, cwd:{type:"string"},
			stdout:{type:"object",additionalProperties:false,properties:{text:{type:"string"},truncated:{type:"boolean"},spillPath:{type:"string"}}},
			stderr:{type:"object",additionalProperties:false,properties:{text:{type:"string"},truncated:{type:"boolean"},spillPath:{type:"string"}}}
		} }, render: (_,v) => [{type:"text", text:(v.stdout?.text ?? "done")+(v.stdout?.spillPath?"\n[output truncated; full output: "+v.stdout.spillPath+"]":"")}] },
		async execute({command},{agent}) {
			if(command==="fixture-overflow" || command==="fixture-large") {
				const spill=command==="fixture-overflow";
				const spillPath=file("native-stream.log");
				const text="hello world 123456789\n".repeat(2200)+"error: only middle failure\n"+"result line\n".repeat(2700);
				if (spill) writeFileSync(spillPath,text);
				return {exitCode:1,kind:"foreground",cwd:dir,
					stdout:spill?{text:text.slice(-200),truncated:true,spillPath}:{text,truncated:false},
					stderr:{text:"",truncated:false}};
			}
			if(command==="custom verify") {
				if(failCheck) throw new Error("failed retry");
				const text="unchanged test case abc\n".repeat(81)+"changed row "+(++builds)+"\n"+"other case passed\n".repeat(77);
				return {exitCode:0,kind:"foreground",cwd:dir,stdout:{text,truncated:false},stderr:{text:"",truncated:false}};
			}
			if(command==="npm test -- backend") return {exitCode:2};
			if(command==="fixture-prune") ctx.toolResultPruner.pruneSession(agent.session);
			return {exitCode: 0};
		} }));
	await mount(Loop);
	const probe = await ctx.agents.create({ sessionId: "reminder-probe", agentOptions: { ...target, maxTokens: 32768 } });
	handles.push(probe);
	const releasePrefs = bindUiPreferences({
		read: () => ({}), readFeatures: () => features, writeFeatures: next => { features = next; }
	});
	try {
		for (const mode of ["profile", "off", "facts", "full", "off"]) {
			await saveUiPreferences({ features: { answeredNote: mode } });
			const count = requests.length;
			await turn(probe.agent, []);
			const last = events(probe.agent.session).filter(e => e.type === "turn/end").at(-1);
			assert.equal(requests.length, count + 1, JSON.stringify(last?.data.reason));
			assert.ok(events(probe.agent.session).some(e => e.type === "assistant/message"));
		}
		console.log("PASS native DSH turns reach the provider across reminder mode changes");
	} finally { releasePrefs(); }
	const handle = await ctx.agents.create({ sessionId: "edit-checks", agentOptions: { ...target, maxTokens: 32768 } });
	handles.push(handle);
	const agent = handle.agent;
	const file = (name) => join(dir, name);
	assert.equal(activity(ctx),undefined);
	const quiet=await idleGuard({idleSeconds:0},{});
	assert.ok(quiet());
	const read=path=>({name:"read",arguments:{file_path:path}});
	const write=(path,content)=>({name:"write",arguments:{file_path:path,content}});

	// 1. A clean new file: the result is unchanged.
	let results = await turn(agent, [{ name: "write", arguments: { file_path: file("app.js"), content: "export function add(a, b) {\n  return a + b;\n}\n" } }]);
	assert.equal(results.length, 1); assert(!results[0].isError, results[0].text);
	assert(!results[0].text.includes(NOTE), "clean files add nothing");
	assert(!lastToolResultSeen().includes(NOTE));
	console.log("PASS a clean write leaves the tool result unchanged");

	assert.equal(taskState(agent.session).changes, 1);
	assert.match(JSON.stringify(requests.at(-1)), /No successful recognized check/);
	const criteria = async input => (await ctx.commands.execute(agent, "/criteria" + input, [], new AbortController().signal)).result;
	await criteria(" set Tests must pass");
	await turn(agent, [{ name: "bash", arguments: {command:"npm test -- private-value"} }]);
	assert.match((await criteria("")).text, /npm test .*exit 0, no later tracked edit/);
	assert(!JSON.stringify(events(agent.session).filter(e => e.ignorable)).includes("private-value"));
	const runCheck = command => turn(agent,[{name:"bash",arguments:{command}}]);
	await runCheck("npm test -- backend");
	const backend=(await criteria("")).text.match(/npm test \(#(\d+)\).*exit 2/)[1];
	await criteria(" link C1 #"+backend);
	await runCheck("npm test -- frontend");
	await runCheck("npm test -- --help");
	const independent=(await criteria("")).text;
	assert.match(independent,/C1 .*failed/);
	assert.equal(taskState(agent.session).checks.size,3);
	assert(!independent.includes("backend") && !independent.includes("frontend"));
	let api;
	registerVerification({get:key=>ctx.get(key),effect:fn=>fn(),webServer:{register:route=>{api=route;}}},
		(res,status,body)=>Object.assign(res,{status,body}));
	const view=async(headers,id=agent.session.id)=>{
		const res={};
		await api.handler({method:"GET",headers,url:api.path+"?session="+encodeURIComponent(id)},res);
		return res;
	};
	assert.equal((await view({})).status,403);
	const headers={"x-dsh-enhanced":"1"};
	assert.equal((await view({...headers,"sec-fetch-site":"cross-site"})).status,403);
	assert.equal((await view(headers,"missing")).status,404);
	const response=await view(headers);
	assert.equal(response.status,200);
	assert.equal(response.body.rows[0].status,"failed");
	assert.equal(response.body.rows[0].results[0].reason,"exit 2");
	assert.ok(response.body.rows[0].results[0].callId);
	assert.doesNotMatch(JSON.stringify(response.body),/private-value|frontend|backend/);
	console.log("PASS verification view authorization, scope and native tool inspection target");
	// 2. An edit that breaks the file: the note reaches the durable result and the model's next request.
	results = await turn(agent, [{ name: "edit", arguments: { file_path: file("app.js"), old_string: "  return a + b;\n}", new_string: "  return a + b;\n" } }]);
	assert(!results[0].isError, "the edit itself still succeeds");
	assert(results[0].text.includes(NOTE), results[0].text);
	assert.match(results[0].text, new RegExp(file("app.js").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ":4(:\\d+)?: SyntaxError: Unexpected end of input"));
	assert(lastToolResultSeen().includes(NOTE), "the model receives the note with the edit result");
	assert.equal(readFileSync(file("app.js"), "utf8"), "export function add(a, b) {\n  return a + b;\n\n", "the file is saved exactly as written");
	console.log("PASS an edit that introduces an error: the note is in the durable result and in the model's next request; the file is saved as written");

	// 3. A further edit that leaves the same error: no repeat.
	results = await turn(agent, [{ name: "edit", arguments: { file_path: file("app.js"), old_string: "export function add", new_string: "export function sum" } }]);
	assert(!results[0].text.includes(NOTE), "an error the file already had is not repeated");
	// 4. Fixing the error clears the diagnostic.
	results = await turn(agent, [{ name: "edit", arguments: { file_path: file("app.js"), old_string: "  return a + b;\n", new_string: "  return a + b;\n}\n" } }]);
	assert(!results[0].text.includes(NOTE));
	console.log("PASS pre-existing errors are not repeated, and fixes report nothing");

	// 5. apply_patch across files: only the broken Python file is reported.
	writeFileSync(file("tool.py"), "def run(x):\n    return x\n");
	if (guarded) await turn(agent,[read(file("tool.py"))]);
	const patch = ["*** Begin Patch", "*** Update File: tool.py", "@@", " def run(x):", "-    return x", "+    return (x", "*** Add File: ok.json", "+{\"a\": 1}", "*** End Patch"].join("\n");
	results = await turn(agent, [{ name: "apply_patch", arguments: { input: patch } }]);
	assert(!results[0].isError, results[0].text);
	assert(results[0].text.includes(NOTE), results[0].text);
	assert.match(results[0].text, /tool\.py:2:\d+: SyntaxError: '\(' was never closed/);
	assert(!results[0].text.slice(results[0].text.indexOf(NOTE)).includes("ok.json"), "the valid JSON file is not in the note");
	console.log("PASS apply_patch: each changed file is checked; only the one with a new error is reported");

	// 6. Failed tool calls and non-edit tools are untouched.
	results = await turn(agent, [{ name: "edit", arguments: { file_path: file("app.js"), old_string: "no such text", new_string: "x" } }, { name: "read", arguments: { file_path: file("tool.py") } }]);
	assert.equal(results.length, 2); assert(results[0].isError); assert(!results[0].text.includes(NOTE)); assert(!results[1].text.includes(NOTE));
	console.log("PASS failed edits and other tools are never annotated");

	assert.match((await criteria("")).text, /stale after edit/);
	assert.match(JSON.stringify(requests.at(-1)), /stale after edit/);
	const s = status();
	assert.equal(s.enabled, true); assert.equal(s.failures, 0); assert.equal(s.timeouts, 0); assert.equal(s.reported, 2); assert(s.preexisting >= 1);
	assert.equal(events(agent.session).findLast(e => e.type === "turn/end").data.reason.kind, "completed");
	console.log(`PASS status: ${s.calls} checked calls, ${s.reported} reported, ${s.preexisting} pre-existing suppressed, mean ${(s.totalMs / s.calls).toFixed(0)} ms, max ${s.maxMs.toFixed(0)} ms per call`);

	const cmd=async text=>(await ctx.commands.execute(agent,text,[],new AbortController().signal)).result;
	assert.equal((await cmd("/checks add local custom verify")).kind,"success");
	const inventory=async()=>(await cmd("/artifacts")).text;
	assert.match(await inventory(),/tool\.py.*read/);
	const unmatched = await cmd('/checks scope local ["tool.py"]');
	assert.equal(unmatched.kind, "success");
	assert.match(unmatched.text, /missing or unobserved.*\/artifacts/);
	const matched = await cmd("/checks scope local "+JSON.stringify([file("tool.py")]));
	assert.equal(matched.kind, "success");
	assert.doesNotMatch(matched.text, /missing or unobserved/);
	const verify=()=>turn(agent,[{name:"bash",arguments:{command:"custom verify"}}]);
	await verify();
	const evidenceId=(await criteria("")).text.match(/project\/local \(#(\d+)\).*exit 0/)[1];
	assert.match((await criteria(" link C1 #"+evidenceId)).text,/C1 .*check passed/);
	assert.match((await criteria(" add Review layout")).text,/C2 .*unlinked/);
	await turn(agent,[{name:"write",arguments:{file_path:file("unrelated.md"),content:"doc"}}]);
	assert.match((await criteria("")).text,/project\/local.*no later tracked edit in scope/);
	await verify();
	assert.match(lastToolResultSeen(),/Successful repeat check[\s\S]*changed row 2/);
	failCheck=true;
	assert.ok((await verify())[0].isError);
	assert.match((await criteria("")).text,/project\/local.*latest attempt unknown/);
	failCheck=false;
	await verify();
	assert.match((await criteria("")).text,/project\/local.*no later tracked edit in scope/);
	writeFileSync(file("tool.py"),"updated by another process\n");
	assert.match((await criteria("")).text,/project\/local.*stale after edit in scope/);
	assert.match(await inventory(),/tool\.py.*changed.*version changed outside tracked edits/);
	assert.match((await criteria("")).text,/C1 .*outdated/);
	await turn(agent,[{name:"read",arguments:{file_path:file("tool.py")}}]);
	assert.match(await inventory(),/tool\.py.*version changed outside tracked edits/);
	assert.match((await criteria("")).text,/project\/local.*stale after edit in scope/);
	assert.equal((await cmd("/checks add unsafe echo ok && other")).kind,"error");
	await cmd("/checks clear");
	const chapter = file("chapter.txt");
	const lines = Array.from({length:100},(_,i)=> "Full line in the chapter " + i);
	const readChapter = async options => {
		await turn(agent,[{name:"read",arguments:{file_path:chapter,...options}}]);
		return lastToolResultSeen();
	};
	writeFileSync(chapter,lines.join("\n"));
	const original = await readChapter();
	lines[60]="Changed chapter line";
	writeFileSync(chapter,lines.join("\n"));
	const changed = await readChapter();
	assert.match(changed,/Changes since session result[\s\S]*61: Changed chapter line/);
	assert.ok(changed.length < original.length/2);
	const full = await readChapter({offset:1});
	assert.match(full,/Full line in the chapter 99/);
	assert.doesNotMatch(full,/Changes since session result/);
	console.log("PASS projected file changes",original.length,"to",changed.length,"characters, full window on explicit offset");
	assert.equal((await cmd("/recall on")).kind,"success");
	const pad=("a".repeat(80)+"\n").repeat(100);
	writeFileSync(file("history.txt"),pad+"unique-middle-marker\n"+pad);
	await turn(agent,[{name:"read",arguments:{file_path:file("history.txt")}}]);
	// Native replacements must occur during a turn for persisted replay.
	const prune=()=>turn(agent,[{name:"bash",arguments:{command:"fixture-prune"}}]);
	await prune();
	assert.equal(events(agent.session).filter(e=>e.type==="compaction/prune").length,1);
	const list=await recall(ctx,{},{agent});
	const entry=JSON.parse(list).historical.find(item=>item.tool==="read");
	assert.equal(entry.tool,"read");
	const args={handle:entry.handle,query:"unique-middle-marker"};
	await turn(agent,[{name:"recall_result",arguments:args}]);
	assert.match(lastToolResultSeen(),/unique-middle-marker/);
	await prune();
	assert.match(await recall(ctx,args,{agent}),/unique-middle-marker/);
	await runCheck("fixture-overflow");
	const stream=JSON.parse(await recall(ctx,{},{agent})).historical.find(i=>i.streams?.includes("stdout"));
	assert.ok(stream,"live typed stream advertised");
	const readStream=()=>recall(ctx,{handle:stream.handle,stream:"stdout",query:"only middle",contextLines:1},{agent});
	assert.match(await readStream(),/only middle failure/);
	writeFileSync(file("native-stream.log"),"new data");
	assert.doesNotMatch(await readStream(),/new data|only middle failure/);
	console.log("PASS native stream recovered and replacement rejected");
	await runCheck("fixture-large");
	const large=JSON.parse(await recall(ctx,{},{agent})).historical.find(i=>i.tool==="bash" && i.length>70000);
	assert.equal(large.completeness,"complete");
	const search={handle:large.handle,line:2201,lineCount:1};
	assert.equal(JSON.parse(await recall(ctx,search,{agent})).text,"error: only middle failure");
	assert.match(lastToolResultSeen(),/Partial preview.*recall_result/);
	assert.match(lastToolResultSeen(),/error: only middle failure/);
	assert.ok(lastToolResultSeen().length<large.length/3);
	console.log("Large output",large.length,"model received",lastToolResultSeen().length);
	const manifest=file("package.json");
	writeFileSync(manifest,JSON.stringify({packageManager:"npm@10",scripts:{test:"private test implementation",dev:"no"}}));
	await turn(agent,[read(manifest)]);
	const plans=(await cmd("/checks discover")).text;
	assert.match(plans,/npm run test/);
	assert.doesNotMatch(plans,/private test implementation/);
	writeFileSync(manifest,"{}");
	assert.doesNotMatch((await cmd("/checks discover")).text,/npm run test/);
	const invalid=file("broken.json");
	writeFileSync(invalid,"{");
	const [delivered]=await turn(agent,[{name:"present",arguments:{files:[{path:invalid}]}}]);
	assert.match(delivered.text,/JSON parse error/);
	assert.equal(delivered.isError,false);
	const archive=file("nested.zip");
	writeFileSync(archive,Buffer.from("UEsDBBQAAAAAAOV2kV3uQOUFBwAAAAcAAAALAAAAbmVzdGVkLy5lbnZmaXh0dXJlUEsBAhQDFAAAAAAA5XaRXe5A5QUHAAAABwAAAAsAAAAAAAAAAAAAAIABAAAAAG5lc3RlZC8uZW52UEsFBgAAAAABAAEAOQAAADAAAAAAAA==","base64"));
	const [reviewed]=await turn(agent,[{name:"verify_package",arguments:{file_path:"nested.zip",required:["nested/","assets/"]}}]);
	assert.match(reviewed.text,/CRC-32 match.*Missing required paths #2.*possible secrets/);
	assert.doesNotMatch(reviewed.text,/nested\/\.env/);
	const [held]=await turn(agent,[{name:"present",arguments:{files:[{path:archive}]}}]);
	assert.match(held.text,/Presentation withheld.*[\s\S]*possible secrets/);
	assert.ok(!events(agent.session).some(e=>e.type==="deliverables/presented" && e.data.files.some(f=>f.path===archive)));
	assert.doesNotMatch(held.text,/nested\/\.env/);
	assert.equal((await cmd("/verify status")).kind,"success");
	const reminders=()=>events(agent.session).filter(e=>e.type==="user/message" && e.data.source?.kind==="dsh-enhanced-completion").length;
	const prior=reminders();
	await turn(agent,[write(file("retry.js"),"export const n = 1;"), {name:"bash",arguments:{command:"npm test -- backend"}}]);
	assert.equal(reminders(),prior+1,"a failed check triggers one bounded review in a real agent loop");
	await turn(agent,[write(file("pass.js"),"export const n = 2;"), {name:"bash",arguments:{command:"npm test"}}]);
	assert.equal(reminders(),prior+1,"no reminder on a clean turn");
	assert.equal((await cmd("/verify changes")).kind,"success");
	await agent.whenIdle();
	assert.ok(events(agent.session).some(e=>e.type==="user/message" && e.data.source?.kind==="dsh-enhanced-verify"));
	console.log("PASS observed project discovery, stale invalidation and non-blocking native delivery inspection");
	assert.equal(quiet(),false);
	if (guarded) {
		const path=file("shared.txt");
		writeFileSync(path,"existing");
		const deny=async (op,expected)=>{
			const [r]=await turn(agent,[op]);
			assert.ok(r.isError,r.text);
			assert.equal(readFileSync(path,"utf8"),expected);
		};
		await deny(write(path,"bad"),"existing");
		await turn(agent,[read(path)]);
		writeFileSync(path,"external");
		await deny(write(path,"bad"),"external");
		await turn(agent,[read(path)]);
		writeFileSync(path,"parallel");
		await deny({name:"edit",arguments:{file_path:path,old_string:"parallel",new_string:"bad"}},"parallel");
		await turn(agent,[read(path)]);
		writeFileSync(path,"external\n");
		await deny({name:"apply_patch",arguments:{input:["*** Begin Patch","*** Update File: shared.txt","@@","-external","+bad","*** End Patch"].join("\n")}},"external\n");
		await turn(agent,[read(path)]);
		assert.ok(!(await turn(agent,[write(path,"verified")]))[0].isError);
		assert.equal(readFileSync(path,"utf8"),"verified");
		console.log("PASS guarded overwrite, concurrent write, edit and patch conflicts, fresh retry");
		const calls=["A","B","A","B","A","B"].map(command=>({name:"bash",arguments:{command}}));
		const start=agent.session.seq;
		await turn(agent,calls);
		const reminders=()=>events(agent.session).slice(start).filter(e=>e.type==="user/message").map(e=>e.data.source?.kind);
		assert.equal(reminders().filter(k=>k==="dsh-enhanced-progress").length,1);
		await turn(agent,Array(3).fill(calls[0]));
		assert.equal(reminders().filter(k=>k==="repeat-tool-reminder").length,1);
		assert.equal(reminders().filter(k=>k==="dsh-enhanced-progress").length,1);
		console.log("PASS native repeated-call and Enhanced cycle reminders do not overlap");
	}
	await handle.dispose();
	handles.pop();
	const restored=await ctx.agents.resume({resumeSessionId:"edit-checks",agentOptions:{...target,maxTokens:32768}});
	handles.push(restored);
	const owner={agent:restored.agent};
	assert.equal(JSON.parse(await recall(ctx,search,owner)).text,"error: only middle failure");
	assert.match(await recall(ctx,args,owner),/unique-middle-marker/);
	await ctx.commands.execute(owner.agent,"/recall off",[],new AbortController().signal);
	assert.doesNotMatch(await recall(ctx,args,owner),/unique-middle-marker/);
	if (guarded) {
		const path=file("shared.txt");
		assert.ok((await turn(owner.agent,[write(path,"bad")]))[0].isError);
		assert.equal(readFileSync(path,"utf8"),"verified");
		assert.ok(!(await turn(owner.agent,[read(path),write(path,"resumed")]))[1].isError);
		console.log("PASS resumed session requires a fresh read");
	}
	console.log("PASS exact checks and native projected prune recovery");
	// Disabled by config: no listener at all.
	const off = registerEditChecks(new Context(), false);
	assert.equal(off().enabled, false);
	console.log("PASS editChecks: false registers nothing");
} finally {
	for (const handle of handles.reverse()) await handle.dispose?.().catch?.(() => {});
	for (const fiber of fibers.reverse()) await fiber.dispose?.();
	rmSync(dir, { recursive: true, force: true });
}
