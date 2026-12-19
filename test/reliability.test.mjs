import test from "node:test";
import assert from "node:assert/strict";
import { taskState,renderReview } from "../lib/task-quality.js";
import { coverageRows } from "../lib/criteria.js";
import { ProgressWindow,registerProgress } from "../lib/progress.js";
import { createIdleGuard,admit } from "../lib/activity.js";

const prefs={tasks:true,evidence:true,restore:true,reminders:true,artifacts:true};
const snapshot=events=>({get seq(){return events.length},eventAt:i=>events[i]});
const record=data=>({type:"plugin:dsh-enhanced/quality",ignorable:true,data:{version:1,...data}});
const call=callId=>({type:"tool/call",data:{name:"arbitrary",callId,arguments:{key:"private argument"}}});
const fail=(code,toolCallId="retry")=>({type:"tool/result",surfaceOp:"append",data:{message:{isError:true,toolCallId},
	error:{code,message:"private error"}}});
const base=[
	record({kind:"criteria",criteria:"Verify output",exclusions:"omit originals"}),
	call("one"),record({kind:"check",callId:"one",name:"arbitrary",exit:0}),
	record({kind:"criterion-links",ids:[2],index:0,pinned:0})
];
for (const [code,expected] of Object.entries({
	TOOL_NOT_STARTED:"not started",ABORTED_BEFORE_DISPATCH:"not started",TOOL_TIMEOUT:"timed out",
	TOOL_OUTCOME_UNKNOWN:"uncertain",OUTCOME_UNCERTAIN:"uncertain",ECONNRESET:"uncertain",
	APPROVAL_REJECTED:"blocked",ABORTED:"cancelled",APPROVAL_CANCELLED:"cancelled",
	FS_STALE_VERSION:"reread required",FS_SANDBOX_DENIED:"blocked",BAD_ARGS:"invalid input",
	HOST_UNAVAILABLE:"unavailable",EBUSY:"temporary error",TEST_FAILURE:"failed",UNRECOGNIZED:"unknown"
})) test("typed recovery survives pruning and replay: "+code,()=>{
	const events=[...base,call("retry"),fail(code)];
	const session=snapshot(events);
	const live=taskState(session);
	events.push({type:"compaction/prune",data:{}},{type:"compaction/summary",data:{summary:"short"}});
	for (const s of [taskState(session),taskState(snapshot(structuredClone(events)))]) {
		const [row]=coverageRows(s,prefs);
		assert.equal(row.status,expected);
		assert.equal(row.results[0].exit,undefined);
		assert.equal(row.results[0].callId,"retry");
		const review=renderReview(s,prefs,true,true);
		assert.match(review,/Verify output/);
		assert.match(review,/omit originals/);
		assert.doesNotMatch(review,/private/);
		assert.doesNotMatch(renderReview(s,{...prefs,recoveryHints:false},true,true),/before repeating|permission decision/);
	}
	events.push(call("three"),record({kind:"check",callId:"three",name:"arbitrary",exit:0}));
	assert.equal(coverageRows(taskState(session),prefs)[0].status,"partial");
	assert.equal(live.failures.size,1); // only a durable success clears the error
	events.push({type:"tool/result",surfaceOp:"append",data:{message:{toolCallId:"three",isError:false}}});
	assert.equal(taskState(session).failures.size,0);
});
test("unmatched repair events never invent links and prior retries cannot overwrite a newer result",()=>{
	const events=[...base,fail("TOOL_NOT_STARTED","orphan")];
	const session=snapshot(events);
	assert.equal(coverageRows(taskState(session),prefs)[0].status,"partial");
	assert.match(renderReview(taskState(session),prefs,true,true),/not started/);
	events.push(call("old"),call("retry"),fail("TOOL_TIMEOUT"),fail("TEST_FAILURE","old"));
	assert.equal(coverageRows(taskState(session),prefs)[0].status,"timed out");
	events.push({type:"working-directory/change",data:{}});
	assert.equal(coverageRows(taskState(session),prefs)[0].status,"unlinked");
	assert.equal(taskState(session).failures.size,0);
});

const request=i=>({name:"generic",arguments:{n:i},host:{id:"one"}});
const response=i=>({value:{revision:i},content:[]});
const error={isError:true,error:{info:{code:"TOOL_TIMEOUT"},message:"private error"}};
for (const [sensitivity,n] of [["early",2],["balanced",3],["patient",4]]) {
	for (let period=2;period<=4;period++) test(sensitivity+" cycle "+period+" distinguishes changing state",()=>{
		const window=new ProgressWindow(), moving=new ProgressWindow();
		for (let i=0;i<n*period;i++) {
			const exec=request(i%period);
			assert.equal(!!window.observe(exec,response(i%period),{sensitivity}),i===period*n-1);
			assert.equal(moving.observe(exec,response(i),{sensitivity}),undefined);
		}
		for(let i=0;i<12;i++) assert.equal(window.observe(request(i%period),response(i%period),{sensitivity}),undefined);
	});
}
test("skip native repeats, polling, cursors, background work, progress and oversized data",()=>{
	for(const variant of ["native","poll","cursor","background","pending","changed","ack","big","disabled","nested","notice","host"]) {
		const detector=new ProgressWindow();
		for (let i=0;i<50;i++) {
			const exec=request(variant==="native"?0:i%2);
			const result=response(0);
			if (variant==="poll") exec.name="wait_for_progress";
			if (variant==="cursor") exec.arguments.offset=i%2;
			if (variant==="background") exec.arguments.run_in_background=true;
			if (variant==="pending") result.value.status="pending";
			if (variant==="changed") result.value.changed=true;
			if (variant==="ack") result.value={ok:true};
			if (variant==="big") result.value.data="x".repeat(20000);
			if (variant==="nested") exec.parent={};
			if (variant==="notice") result.additionalContexts=[{source:{kind:"repeat-tool-reminder"}}];
			if (variant==="host") exec.host.id="host"+i;
			assert.equal(detector.observe(exec,result,{progressGuard:variant!=="disabled"}),undefined,variant);
		}
	}
});
test("same failure across changed arguments, bounded state and settings",()=>{
	const w=new ProgressWindow();
	for(let i=0;i<3;i++) assert.equal(!!w.observe(request(i),error,{repeatFailures:false}),false);
	for(let i=0;i<2;i++) assert.equal(w.observe(request(i),error,{}),undefined);
	assert.match(w.observe(request(2),error,{}),/inspect current state/);
	for(let i=0;i<3000;i++) w.observe(request(i),error,{});
	assert.ok(w.history.length<=16);
	assert.doesNotMatch(JSON.stringify(w),/private/);
});
test("user input, scope and compaction boundaries reset pending reminders",async()=>{
	const hooks={};
	registerProgress({on:(key,fn)=>hooks[key]=fn});
	const agent={session:{}};
	for (const type of ["turn/start","user/message","workspace-root/change","compaction/start","permission/preset","none"]) {
		for (let i=0;i<3;i++) hooks["tools/result"]({...request(i),agent},error);
		hooks["session/event"](agent.session,{type,data:{source:{kind:"user"}}});
		const step=()=>hooks["agent/pre-step"]({agent,messages:[]},async()=>({kind:"accept",messages:[]}));
		assert.equal((await step()).messages.length,type==="none"?1:0);
		assert.equal((await step()).messages.length,0);
	}
});

test("uncertain operations get one immediate reminder with no tool text or replay",async()=>{
	const hooks={},agent={session:{}};
	registerProgress({on:(key,fn)=>hooks[key]=fn});
	for (let i=0;i<2;i++) {
		hooks["tools/result"]({...request(0),agent},error);
		const d=await hooks["agent/pre-step"]({agent,messages:[]},async()=>({kind:"accept",messages:[]}));
		assert.equal(d.messages.length,1-i);
		if (!i) assert.match(d.messages[0].content[0].text,/side effects/);
		assert.doesNotMatch(JSON.stringify(d),/private/);
	}
});

function fixture() {
	const agent={id:"s",status:"idle",inbox:{nextTurn:[],nextStep:[]},phase:{kind:"idle"}};
	const hooks={}, session={id:"s"}, registry=new Map();
	const services={agents:{list:()=>[agent]},sessions:{list:()=>[session]},jobs:{list:id=>registry.get(id)??[]}};
	const ctx={get:k=>services[k],on:(k,f)=>hooks[k]=f,effect:f=>{hooks.dispose=f()}};
	let time=0;
	const guard=createIdleGuard(ctx,{now:()=>time,sleep:ms=>{time+=ms; hooks.tick?.(time)}});
	return {guard,hooks,registry,agent,session,services,now:()=>time};
}
test("wait for queued work, short events and uninterrupted quiet time",async()=>{
	const f=fixture();
	f.agent.inbox.nextTurn.push({});
	f.hooks.tick=t=>{
		if (t===1000) f.agent.inbox.nextTurn.pop();
		if (t===4500) f.hooks["agent/status"]();
	};
	const current=await f.guard({},{});
	assert.equal(f.now(),9500);
	assert.ok(current());
	f.hooks["agent/status"]();
	assert.ok(!current());
});
test("agents, scoped and unowned jobs, compaction, tools and streams protect shutdown",async()=>{
	const f=fixture();
	const busy=async()=>assert.equal(await f.guard({deferRestart:false},{}),undefined);
	for(const id of [undefined,"s"]) for(const status of ["running","stopping","future-state"]) {
		f.registry.set(id,[{status}]); await busy(); f.registry.clear();
	}
	f.agent.phase.kind="maintenance"; await busy(); f.agent.phase.kind="idle";
	f.agent.inbox.nextStep.push({}); await busy(); f.agent.inbox.nextStep=[];
	f.agent.status="running"; await busy(); f.agent.status="idle";
	f.hooks["session/event"](f.session,{type:"compaction/start"}); await busy();
	f.hooks["session/event"](f.session,{type:"compaction/end"});
	await f.hooks["tools/execute"]({},busy);
	const stream=f.hooks["llm/stream"]({},async function*(){yield 1});
	await stream.next(); await busy(); await stream.return();
	assert.ok((await f.guard({},{}))());
});
test("bounded wait, disconnect and registry failures never launch a replacement",async()=>{
	for(const variant of ["timeout","disconnected","missing","disposed","race"]) {
		const f=fixture(), res={};let starts=0;
		if (variant==="timeout") f.agent.status="running";
		if (variant==="disconnected") f.hooks.tick=()=>{res.destroyed=true};
		if (variant==="missing") delete f.services.jobs;
		if (variant==="disposed") f.hooks.dispose();
		const state={guard:f.guard,spawner:async()=>{starts++;f.agent.status="running"}};
		assert.equal(await admit(state,res,(r,s)=>r.status=s,"restart",{}),undefined);
		assert.equal(starts,variant==="race"?1:0);
		assert.equal(state.inFlight,false);
		assert.equal(res.status,variant==="disconnected"?undefined:["missing","disposed"].includes(variant)?503:409);
		assert.ok(f.now()<=20000);
	}
});
