import test from "node:test";
import assert from "node:assert/strict";
import { evidence, reviewMessage, taskState, renderReview, checkKind } from "../lib/task-quality.js";

const on = { tasks:true, evidence:true, restore:true, reminders:true };
function fixture(log = []) {
	const session = { get seq(){return log.length}, eventAt: i => log[i] };
	const add = (type, data = {}) => log.push({type, data, ignorable: type.startsWith("plugin:")});
	const record = data => add("plugin:dsh-enhanced/quality", {version:1,...data});
	const report = () => renderReview(taskState(session),on);
	return {session,add,record,report,log};
}

test("native goals and replacement lists survive replay and compaction without resurrecting old work", () => {
	const f=fixture();
	f.add("goal/change",{goal:{id:"a",objective:"old",phase:"active"}});
	f.add("goal/change",{goal:{id:"a",objective:"Revised",phase:"paused"}});
	f.add("todo/write",{todos:[{content:"obsolete",status:"pending"}]});
	f.add("todo/write",{todos:[{content:"Check PDF",status:"pending"}]});
	f.add("compaction/summary");
	const note=reviewMessage(f.session,{...on, reminders:false});
	assert.match(note.content[0].text,/paused.*Revised[\s\S]*Check PDF/);
	assert.doesNotMatch(f.report(),/old|obsolete/);
	f.add("user/message",note);
	assert.equal(reviewMessage(f.session,on),undefined);
	assert.equal(fixture(f.log).report(),f.report());
	f.add("goal/change",{operation:"clear"});
	f.add("todo/write",{todos:[]});
	f.add("compaction/summary");
	assert.equal(f.report(),"");
	assert.equal(fixture().report(),"");
});

test("successful process exit never certifies a task, and concurrent edits invalidate freshness", () => {
	const f=fixture();
	f.add("tool/call",{name:"bash",callId:"abc"});
	f.record({kind:"edit",files:["a.ts"],count:1});
	f.record({kind:"check",callId:"abc",name:"npm test",exit:0});
	assert.match(f.report(),/stale after edit/);
	f.add("tool/call",{name:"bash",callId:"failed"});
	f.record({kind:"check",callId:"failed",name:"npm test",exit:2});
	assert.match(f.report(),/exit 2[\s\S]*No successful/);
	assert.doesNotMatch(f.report(),/exit 0/);
	assert.equal(renderReview(taskState(f.session),{...on,evidence:false}),"");
	assert.equal(reviewMessage(f.session,{...on,restore:false,reminders:false}),undefined);
	f.add("turn/start");
	f.add("user/message",{source:{kind:"user"}});
	assert.equal(f.report(),"");
});

test("ignore partial, background, interrupted, nested and compound shell outcomes", () => {
	const exec={name:"bash",arguments:{command:"npm test -- private run arg"}};
	const result={value:{exitCode:0}};
	assert.deepEqual(evidence(exec,result),{kind:"check",name:"npm test",exit:0});
	for(const command of ["echo npm test","npm test || true","pytest | cat","cargo test; true","dotnet test\ntrue","node --test && false"])
		assert.equal(checkKind(command),undefined);
	for(const v of [{kind:"promoted"},{exitCode:null}])
		assert.equal(evidence(exec,{value:{exitCode:0,...v}}),undefined);
	for(const [v,status] of [[{aborted:true},"cancelled"],[{timedOut:true},"timed out"],[{signal:"SIGTERM"},"cancelled"],[{sandbox:{denied:true}},"blocked"]])
		assert.deepEqual(evidence(exec,{value:{exitCode:0,...v}}),{kind:"check",name:"npm test",status});
	assert.equal(evidence({...exec,parent:{}},result),undefined);
	assert.equal(evidence(exec,{...result,isError:true}),undefined);
	assert.equal(evidence({...exec,arguments:{...exec.arguments,run_in_background:true}},result),undefined);
});

test("bounded notices show open tasks and distinguish completion from verification",()=>{
	const f=fixture();
	f.add("todo/write",{todos:Array.from({length:200},()=>({content:"long".repeat(100),status:"pending"}))});
	f.record({kind:"edit",files:["file.txt"],count:1});
	assert.ok(f.report().length<2000);
	assert.match(f.report(),/Additional open tasks: 194/);
	f.add("todo/write",{todos:[{content:"finish",status:"completed"}]});
	assert.match(reviewMessage(f.session,on).content[0].text,/1\/1 marked complete[\s\S]*No successful/);
});

test("presented deliverables remain distinct from edits and warnings use the typed final file", () => {
	const f=fixture();
	f.add("deliverables/presented",{files:[{path:"report.md"}]});
	f.record(evidence({name:"write"},{value:{path:"report.md",after:"  "}}));
	assert.match(f.report(),/empty file[\s\S]*Presented #0: "report.md" .*later edits/);
	f.record(evidence({name:"edit"},{value:{path:"report.md",after:"done"}}));
	assert.doesNotMatch(f.report(),/empty file/);
	const edit=evidence({name:"apply_patch"},{value:{operations:[{changes:[{path:"a",after:"<<<<<"+"<< ours\na\n=======\nb\n>>>>>>> theirs"}]}]}});
	assert.deepEqual(edit.warnings,["possible merge markers"]);
	assert(!JSON.stringify(edit).includes("theirs"));
});

test("explicit pins survive a turn boundary even with milestone reminders disabled", () => {
	const f=fixture(), opts={...on, reminders:false};
	f.record({kind:"criteria",criteria:"Preserve dates",exclusions:"No external upload"});
	f.add("turn/end");
	const pin=reviewMessage(f.session,opts);
	assert.match(pin.content[0].text,/Preserve dates[\s\S]*No external upload/);
	f.add("user/message",pin);
	f.record({kind:"criteria",criteria:"",exclusions:""});
	f.add("compaction/summary");
	const clear=reviewMessage(f.session,opts);
	assert.match(clear.content[0].text,/cleared/);
	assert.doesNotMatch(clear.content[0].text,/Preserve dates/);
});

test("named verifiers require explicit structured results, never text or tool success",()=>{
	const exec={name:"validator"};
	const tools=["validator"];
	const result={value:{verification:{status:"partial"}}};
	assert.equal(evidence(exec,result),undefined);
	assert.deepEqual(evidence(exec,result,{},tools),{kind:"check",name:"validator",status:"partial"});
	for(const value of [true,"passed",{verification:{status:"ok"}},{text:"passed"}])
		assert.equal(evidence(exec,{value},{},tools),undefined);
	assert.equal(evidence(exec,{...result,isError:true},{},tools),undefined);
	assert.equal(evidence({...exec,parent:{}},result,{},tools),undefined);
});

test("information-only invocations are never checks, including custom rules and replay", async () => {
	const {createHash}=await import("node:crypto");
	const f=fixture();
	for (const command of ["npm test -- --help","pytest --collect-only","pytest --co","cargo test --no-run",
		"cargo test -- --list","dotnet test --list-tests","npm test -- '--listTests'","make test -n",
		"go test -list .","tsc --noEmit --showConfig","npm run build -- --dry-run","npm test -- --version"]) {
		const rules={[createHash("sha256").update(command).digest("hex")]:"custom"};
		assert.equal(checkKind(command),undefined,command);
		assert.equal(evidence({name:"bash",arguments:{command}},{value:{exitCode:0}},rules),undefined);
		f.add("tool/call",{name:"bash",callId:command,arguments:JSON.stringify({command})});
		f.record({kind:"check",callId:command,name:"custom",exit:0});
	}
	assert.equal(taskState(f.session).checks.size,0);
	assert.equal(checkKind("pytest -v tests/test_help.py"),"pytest");
	assert.equal(checkKind("npm test -- --helpful"),"npm test");
});

test("separate command targets survive replay and equivalent retries replace only their own result",()=>{
	const f=fixture();
	const run=(id,args,exit)=>{
		f.add("tool/call",{callId:id,name:"bash",arguments:args});
		f.record({kind:"check",callId:id,name:"npm test",exit});
	};
	run("a",{command:"npm test",cwd:"one"},2);
	run("b",{command:"npm test",cwd:"two"},0);
	run("c",'{"cwd":"one", "command":"npm test"}',1);
	for (const source of [f,fixture(f.log)]) {
		assert.deepEqual([...taskState(source.session).checks.values()].map(c=>c.exit),[0,1]);
		assert.doesNotMatch(source.report(),/exit 2|cwd|\bone\b|\btwo\b/);
	}
});
