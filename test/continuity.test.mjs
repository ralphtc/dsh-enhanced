import test from "node:test";
import assert from "node:assert/strict";
import { taskState, reviewMessage, renderReview, evidence } from "../lib/task-quality.js";
import { revisions, scopePaths, ageOf, artifactReport } from "../lib/artifacts.js";
import { changeReport, reduceCheck } from "../lib/check-output.js";
import { checkOutcome } from "../lib/verification.js";

const on = {tasks:true, evidence:true, restore:true, reminders:true, artifacts:true, integrity:true, differential:true};
function fixture(events = []) {
	const session = {get seq(){return events.length;},eventAt:i=>events[i]};
	const add = (type, data={}, meta={}) => events.push({type,data,...meta})-1;
	const record = data => add("plugin:dsh-enhanced/quality",{version:1,...data},{ignorable:true});
	const state = ()=>taskState(session);
	const report = ()=>renderReview(state(),on);
	const checkpoint = (summary, prefs=on)=>{
		add("compaction/summary",{summary});
		const m=reviewMessage(session,prefs);
		if (m) add("user/message",m);
		return m?.content[0].text ?? "";
	};
	return {session,events,record,add,state,report,checkpoint};
}

test("goals, clears and bounded error evidence across checkpoints and replay",()=>{
	const f=fixture();
	const invoke=(callId,isError,params="private payload")=>{
		f.add("tool/call",{name:"arbitrary",callId,arguments:params});
		f.add("tool/result",{message:{toolCallId:callId,isError}},{surfaceOp:"append"});
	};
	// Sessions from earlier versions hold records of features that are gone.
	f.record({kind:"criteria",criteria:"old requirement",exclusions:"old exclusion"});
	f.record({kind:"rules",rules:{key:"project/test"},scopes:{"project/test":["a"]}});
	f.record({kind:"criterion-links",ids:[2],index:0,pinned:0});
	f.add("goal/change",{goal:{id:"g",objective:"make slides",phase:"active"}});
	f.add("todo/write",{todos:[{content:"check layout",status:"pending"}]});
	invoke("one",true); invoke("two",true);
	const first=f.checkpoint("short");
	assert.match(first,/absent in summary\): objective/);
	assert.match(first,/make slides/);
	assert.match(first,/arbitrary ×2/);
	assert.match(first,/check layout/);
	assert.doesNotMatch(first,/private payload|old requirement|old exclusion/);
	assert.equal(reviewMessage(f.session,on),undefined);
	invoke("three",false,"different payload");
	assert.match(f.checkpoint("make slides"),/arbitrary ×2/);
	invoke("four",false);
	const resumed=fixture(structuredClone(f.events));
	const second=resumed.checkpoint("make slides");
	assert.doesNotMatch(second,/absent in summary|arbitrary/);
	resumed.add("goal/change",{operation:"clear"});
	for (let i=0;i<2;i++) {
		const cleared=resumed.checkpoint("obsolete");
		assert.match(cleared,/previous goal was cleared/);
		assert.doesNotMatch(cleared,/make slides/);
	}
	assert.doesNotMatch(resumed.checkpoint("missing",{...on,integrity:false}),/previous goal/);
});

test("explicit dependency scope, unrelated edits, simultaneous edits, deletion and bounded inventory",()=>{
	const f=fixture();
	const emit=(path,version,action="edited")=>f.record({kind:"edit",count:1,files:[path],revisions:[{path,action,key:path,version}]});
	const a="remote://case/A", dep="Z:\\data\\schema", other="remote://case/a";
	emit(a,"1"); emit(dep,"2");
	f.add("deliverables/presented",{files:[{path:a}]});
	const exec={name:"validator"};
	const check=evidence(exec,{value:{verification:{status:"passed",paths:[a],dependencies:[dep]}}},["validator"]);
	assert.deepEqual(check.paths,[a,dep]);
	f.add("tool/call",{name:"validator",callId:"t"});
	f.record({...check,callId:"t"});
	emit(other,"3");
	assert.match(f.report(),/no later tracked edit in scope/);
	assert.doesNotMatch(f.report(),/later edits recorded/);
	assert.match(f.report(),/outside fresh check scopes/);
	emit(dep,"4");
	assert.match(f.report(),/stale after edit in scope/);
	f.add("tool/call",{name:"validator",callId:"concurrent"});
	emit(a,"2");
	f.record({...check,callId:"concurrent"});
	assert.doesNotMatch(f.report(),/no later tracked edit in scope/);
	assert.match(f.report(),/later edits recorded/);
	emit(dep,"deleted","deleted");
	assert.match(artifactReport(f.state()).join(" "),/deleted/);
	assert.equal(f.report(),fixture(structuredClone(f.events)).report());
	assert.equal(scopePaths([a],[""]),undefined);
	assert.equal(scopePaths(Array(17).fill(a)),undefined);
	for(let i=0;i<80;i++) emit("item"+i,"1");
	assert.equal(f.state().revisions.size,64);
	assert.match(ageOf(f.state(),[...f.state().checks.values()][0],true),/uncertain/);
	f.add("working-directory/change");
	assert.equal(f.state().revisions.size,0);
});

test("fingerprints distinguish actual content changes without persisting content or guessing missing versions",()=>{
	const f=fixture();
	for (const after of ["🪐secret value","🪐secret value","🪐new value"]) {
		const list=revisions({name:"write"},{value:{path:"a",after}});
		f.record({kind:"edit",files:["a"],count:1,revisions:list});
	}
	assert.equal(f.state().revisions.get("a").revision,2);
	assert.doesNotMatch(JSON.stringify(f.events),/secret value|new value/);
	assert.deepEqual(revisions({name:"read"},{value:{path:"a",lines:[]}}),[]);
});

test("preserve new lines, full fallback on small savings and unchanged checks",t=>{
	const prefix="build log abc\n".repeat(120), suffix="case passed\n".repeat(110);
	const old=prefix+"gone\n"+suffix;
	const fresh=prefix+"Δ changed\n🪐\n"+suffix;
	const out=changeReport(old,fresh,9);
	assert.match(out,/Δ changed\n🪐/);
	assert.match(out,/Previous lines 121–121 replaced by 2/);
	assert.match(changeReport(old,prefix+suffix,9),/replaced by 0/);
	assert.match(changeReport(old,prefix+"extra\ngone\n"+suffix,9),/Added 1/);
	assert.equal(changeReport(old,old,9),undefined);
	assert.equal(changeReport(old,"z".repeat(2000),9),undefined);
	t.diagnostic("Full "+fresh.length+" characters, change report "+out.length);
});

test("safe fallback after projection changes, compaction, failure, partial output, stderr, nested calls and setting changes",()=>{
	for(const reason of ["pruned","prune-event","compacted","failed","stderr","partial","nested","cwd","disabled","aborted","signal","changed command","no baseline","ok"]){
		const f=fixture();
		const exec={name:"bash",callId:"base",agent:{session:f.session},arguments:{command:"npm test"}};
		const result=msg=>{
			const text="long unchanged string\n".repeat(160)+msg;
			return {value:{kind:"foreground",cwd:"workspace",exitCode:0,stdout:{text,truncated:false},stderr:{text:"",truncated:false}},content:[{type:"text",text}]};
		};
		const first=result("before"), next=result("after");
		f.session.surface={nodes:[]}; f.session.deriveEventMessage=e=>e.data.message;
		assert.equal(reduceCheck(exec,first,on),undefined);
		const i=f.add("tool/result",{message:{source:{kind:"tool"},toolCallId:"base",content:first.content}},{surfaceOp:"append"});
		f.session.surface.nodes.push(i);
		if(reason==="prune-event") f.add("compaction/prune");
		if(reason==="pruned") first.content[0].text="redacted";
		if(reason==="compacted") f.checkpoint("summary");
		if(reason==="failed") next.value.exitCode=1;
		if(reason==="stderr") next.value.stderr.text="warning";
		if(reason==="partial") next.value.stdout.truncated=true;
		if(reason==="nested") exec.parent={};
		if(reason==="cwd") next.value.cwd="other";
		if(reason==="aborted") next.value.aborted=true;
		if(reason==="signal") next.value.signal="SIGTERM";
		if(reason==="changed command") exec.arguments.command="npm test another";
		if(reason==="no baseline") f.session.surface.nodes=[];
		const report=reduceCheck({...exec,callId:"second"},next,{...on,differential:reason!=="disabled"});
		if(reason==="ok") assert.match(report,/after/);
		else assert.equal(report,undefined,reason);
	}
});

test("unversioned presentations stay visible without implying an inspection or current revision",()=>{
	const f=fixture();
	f.add("deliverables/presented",{files:[{path:"remote://bucket/render.webm"}]});
	const text=artifactReport(f.state()).join(" ");
	assert.match(text,/render.webm.*presented #0.*version unknown/);
	assert.doesNotMatch(text,/inspected|rev 1/);
});

test("invalid scopes never turn a pass into a task-wide success, including replay",()=>{
	for (const scope of [{paths:[]},{paths:["a",""]},{paths:null},{paths:[" "]},{dependencies:["b"]},
		{paths:["a"],dependencies:null},{paths:["a"],dependencies:["b\n"]},{paths:Array(17).fill("a")}]) {
		const f=fixture();
		f.record({kind:"edit",files:["a"],count:1});
		f.add("tool/call",{name:"validator",callId:"v"});
		const check=evidence({name:"validator"},{meta:{verification:{status:"passed",...scope}}},["validator"]);
		assert.equal(check.invalidScope,true);
		f.record({...check,callId:"v"});
		assert.match(f.report(),/invalid or unavailable scope[\s\S]*No successful/);
		assert.match(renderReview(f.state(),{...on,artifacts:false}),/No successful/);
		f.record({kind:"check",name:"validator",status:"passed",callId:"v",...scope});
		assert.match(fixture(structuredClone(f.events)).report(),/No successful/);
	}
});

test("failed, unfinished and concurrent retries supersede only the matching prior attempt",()=>{
	const f=fixture();
	f.record({kind:"edit",files:["a"],count:1});
	const call=(callId,args='{"path":"a","flag":true}')=>f.add("tool/call",{callId,name:"validator",arguments:args});
	const finish=(toolCallId,isError)=>f.add("tool/result",{message:{toolCallId,isError}},{surfaceOp:"append"});
	const pass=callId=>f.record({kind:"check",callId,name:"validator",status:"passed"});
	call("one"); pass("one"); finish("one",false);
	call("other",'{"path":"b"}'); finish("other",true);
	assert.doesNotMatch(f.report(),/No successful/);
	call("two",'{"flag":true, "path":"a"}');
	assert.match(f.report(),/later attempt unverified[\s\S]*No successful/);
	finish("two",true);
	assert.match(f.report(),/latest attempt unknown[\s\S]*No successful/);
	call("three");call("four");finish("four",true);pass("three");finish("three",false);
	assert.match(f.report(),/No successful/);
	assert.equal(fixture(structuredClone(f.events)).report(),f.report());
	call("five");pass("five");finish("five",false);
	assert.doesNotMatch(f.report(),/No successful|latest attempt/);
	call("timeout");finish("timeout",false);
	assert.match(f.report(),/later attempt unverified[\s\S]*No successful/);
	f.add("workspace-root/change");
	assert.equal(f.state().checks.size,0);
});

import { observationScope, revalidate } from "../lib/artifacts.js";
import { createHash } from "node:crypto";
test("metadata refresh stays in the same host and workspace and fails closed",async()=>{
	const hash=x=>createHash("sha256").update(x).digest("hex").slice(0,32);
	const session={id:"fixture"};
	let remote=false,root="/work",stats=0,mode="ok",resolves=0;
	const services={
		workingDirectory:{get:()=>root,host:()=>remote||undefined},
		sandboxPolicy:{resolve:()=>({mode:"read-only",workspaceRoot:root})},
		fs:{resolve:async path=>{resolves++;return {targetKey:mode==="alias"?"different":path}},
			processPath:t=>t.targetKey,stat:async()=>{
				stats++;
				if(mode==="denied")throw Error();
				if(mode==="busy")throw Object.assign(Error(),{code:"EBUSY"});
				if(mode==="missing")return;
				if(mode==="hang")return new Promise(()=>{});
				return {type:"file",version:mode};
			}}
	};
	const ctx={get:name=>services[name]};
	const r={path:"file",seen:2,key:hash("file"),version:hash("ok"),owner:observationScope(ctx,session)};
	const state={revisions:new Map([[r.path,r]])};
	const probe=signal=>revalidate(ctx,session,state,signal);
	assert.equal((await probe()).unconfirmed.size,0);
	mode="new";assert.equal((await probe()).changed[0].action,"changed");
	mode="missing";assert.equal((await probe()).changed[0].action,"deleted");
	mode="denied";assert.equal((await probe()).unconfirmed.size,1);
	mode="alias";assert.equal((await probe()).unconfirmed.size,1);
	assert.equal(stats,4);
	remote=true;assert.equal((await probe()).unconfirmed.size,1);
	remote=false;root="/different";assert.equal((await probe()).unconfirmed.size,1);
	root="/work";state.boundary=3;assert.equal((await probe()).unconfirmed.size,1);
	assert.equal(resolves,5);
	state.boundary=0;mode="busy";
	assert.equal((await probe()).unconfirmed.size,1);assert.equal(stats,6);
	await revalidate(ctx,session,state,undefined,false);assert.equal(stats,7);
	mode="hang";
	const controller=new AbortController();
	const result=probe(controller.signal);
	setTimeout(()=>controller.abort(),10);
	assert.equal((await result).unconfirmed.size,1);
	assert.equal((await probe()).unconfirmed.size,1);
});

test("a check outcome follows retries, edits, permissions and replay",()=>{
	const f=fixture();
	const edit=path=>f.record({kind:"edit",files:[path],count:1,revisions:[{path,action:"edited",key:path,version:String(f.events.length)}]});
	const check=(callId,status,paths,params="same")=>{
		f.add("tool/call",{name:"quality",callId,arguments:params});
		return f.record({kind:"check",name:"quality",callId,status,...(paths?{paths}:{})});
	};
	const outcomes=(g=f)=>[...g.state().checks.values()].map(c=>checkOutcome(g.state(),c,on));
	const row=()=>outcomes().at(-1);
	edit("a");edit("b");
	check("one","passed",["a","b"]);
	assert.equal(row().status,"check passed");
	edit("unrelated");assert.equal(row().status,"check passed");
	edit("b");assert.equal(row().status,"outdated");
	assert.equal(row().reason,"b");
	check("two","failed",["b","a"]);assert.equal(row().status,"failed");
	check("three","passed",["a","b"]);assert.equal(row().status,"check passed");
	assert.equal(row().callId,"three");
	assert.deepEqual(outcomes(fixture(structuredClone(f.events))),outcomes());
	f.add("tool/call",{name:"quality",callId:"bad",arguments:"same"});
	f.add("tool/result",{message:{toolCallId:"bad",isError:true}},{surfaceOp:"append"});
	assert.equal(row().status,"unknown");
	assert.equal(row().callId,"bad");
	check("four","passed",null,"unscoped");
	assert.equal(row().status,"check passed");
	f.add("tool/call",{name:"quality",callId:"five",arguments:"unscoped"});
	f.add("permission/preset");
	f.record({kind:"check",name:"quality",callId:"five",status:"passed"});
	assert.equal(row().status,"unknown","a result that started under other permissions does not count");
	check("six","passed",null,"unscoped");
	assert.equal(row().status,"check passed");
	edit("anything");assert.equal(row().status,"outdated");
	for (let i=0;i<20;i++) check("other"+i,"passed",null,"n"+i);
	assert.equal(f.state().checks.size,8);
});

test("typed tool failures expose bounded recovery hints without interpreting prose",()=>{
	for (const [code,expected] of [["TOOL_TIMEOUT","outcome uncertain"],["APPROVAL_REJECTED","denied"],["EBUSY","temporary failure"],
		["BAD_ARGS","invalid input"],["HOST_UNSUPPORTED","unavailable"],["APPROVAL_CANCELLED","cancelled"]]) {
		const f=fixture();
		f.add("tool/call",{callId:"id",name:"arbitrary",arguments:"sensitive"});
		f.add("tool/result",{message:{toolCallId:"id",isError:true},error:{code,message:"private failure text"}},{surfaceOp:"append"});
		const review=renderReview(f.state(),on,true);
		assert.ok(review.includes(expected));
		assert.doesNotMatch(review,/sensitive|private failure text/);
		assert.equal(f.report(),"");
		assert.ok(f.checkpoint("checkpoint").includes(expected));
	}
});

test("optional shell checks qualify zero exits, preserve failures and stay partial after replay", () => {
	const commands = ["npm test --if-present", 'npm test "--if-present"', "npm run build --if-present",
		"vitest run --passWithNoTests", "npm test --if-present && npm test"];
	for (const command of [...commands, "npm test", "npm test --if-present=false", "npm test --if-present-file",
		"npm test --dry-run", "npm test --help", "npm test | cat", "npm test --if-present | cat",
		"node --test", "cargo test", "pytest -q"]) {
		const exec = {name:"bash", arguments:{command}};
		const run = value => evidence(exec, {value:{exitCode:0,...value}});
		if (/--dry-run|--help/.test(command)) { assert.equal(run(), undefined); continue; }
		const pipe = command.includes("|");
		assert.equal(run().status, pipe ? "unknown" : commands.includes(command) ? "partial" : undefined, command);
		if (!pipe) assert.equal(run({exitCode:1}).exit, 1);
		assert.equal(run({timedOut:true}).status, "timed out");
		assert.equal(run({sandbox:{denied:true}}).status, "blocked");
		assert.equal(run({aborted:true}).status, "cancelled");
		assert.equal(run({signal:9}).status, "cancelled");
		assert.equal(run({kind:"background"}), undefined);
	}
	for (const legacy of [false, true]) {
		const f = fixture();
		f.record({kind:"edit", files:["a"], count:1, revisions:[{path:"a", action:"edited", key:"a", version:"1"}]});
		const call = {name:"bash", callId:"t", arguments:{command:commands[0]}};
		f.add("tool/call", legacy ? {...call, arguments:JSON.stringify(call.arguments)} : call);
		const check = legacy ? {kind:"check",exit:0} : evidence(call,{value:{exitCode:0}});
		f.record({...check, name:"project/suite", callId:"t", paths:["a"]});
		for (const session of [f, fixture(structuredClone(f.events))]) {
			assert.match(session.report(), /No successful recognized check/);
			const outcome = checkOutcome(session.state(),[...session.state().checks.values()][0],on);
			assert.equal(outcome.status, "partial");
			assert.match(outcome.reason, /optional check may have been skipped/);
		}
	}
});

test("replay after rewinds and workspace changes respects the active reminder settings", () => {
	for (let mask=0; mask<16; mask++) {
		const prefs = {...on,tasks:!!(mask&1),evidence:!!(mask&2),reminders:!!(mask&4),restore:!!(mask&8)};
		const f = fixture();
		for (let i=0; i<12; i++) {
			if (i===6) f.add("workspace-root/change");
			f.add("turn/start");
			f.add("goal/change",{goal:{id:"g"+i,objective:"Requirement "+i,phase:"active"}});
			f.record({kind:"edit",files:["artifact"+i],count:1});
			f.add("tool/call",{callId:String(i), name:"bash", arguments:{command:"npm test"}});
			f.record({kind:"check",callId:String(i), name:"npm test",exit:i%2});
			if (i%3===0) { f.state(); f.events.pop(); f.state(); }
			f.add("compaction/summary",{summary:"short"});
			const note = reviewMessage(f.session,prefs);
			assert.deepEqual(note?.content, reviewMessage(fixture(structuredClone(f.events)).session,prefs)?.content);
			const text = note?.content[0].text ?? "";
			if (!prefs.tasks) assert.doesNotMatch(text,/Requirement/);
			if (!prefs.evidence) assert.doesNotMatch(text,/artifact|npm test/);
			if (!prefs.evidence && !prefs.tasks) assert.equal(text,"");
			if (note) f.add("user/message",note);
			assert.equal(reviewMessage(f.session,prefs),undefined);
		}
		const fork = fixture(f.events.slice());
		fork.session.inheritedEventCount = f.events.length;
		assert.equal(fork.report(),"");
	}
});
