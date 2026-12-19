// Synthetic session records, no actual commands, accounts, network or GPU.
import test from "node:test";
import assert from "node:assert/strict";
import { recall, scopeKey } from "../lib/recall.js";
import { observeOutput, preview, previewBudget } from "../lib/output-recovery.js";
import { bindUiPreferences } from "../lib/ui-preferences.js";
import { taskState } from "../lib/task-quality.js";
import { coverageRows, criterionChange } from "../lib/criteria.js";

function fixture(id="fixture") {
	const events=[], policy={mode:"read-only",workspaceRoot:"project"};
	const services={sandboxPolicy:{resolve:()=>policy}};
	const ctx={get:k=>services[k]};
	const session={id,surface:{nodes:[]},get seq(){return events.length},eventAt:i=>events[i],
		readEvents:async(a,b)=>events.slice(a,b),deriveEventMessage:event=>event.data.message};
	const add=(type,data={},meta={})=>events.push({seq:events.length,type,data,...meta})-1;
	const enable=()=>add("plugin:dsh-enhanced/recall",{version:1,scope:scopeKey(ctx,session)},{ignorable:true});
	const append=(tool,text,extra={})=>{
		const callId="c"+events.length;
		const q=add("tool/call",{name:tool,callId});
		const message={toolCallId:callId,source:{kind:"tool",callId},content:[{type:"text",text}]};
		const exec={agent:{session},name:tool,callId,...extra.exec};
		if (extra.value) observeOutput(ctx,exec,{content:message.content,value:extra.value},scopeKey(ctx,session));
		const seq=add("tool/result",{message},{surfaceOp:"append",sourceEventSeqs:[q]});
		session.surface.nodes.push(seq);
		return seq;
	};
	const get=(args={},signal)=>recall(ctx,args,{agent:{session},signal});
	const list=async()=>JSON.parse(await get()).historical;
	return {events,session,ctx,services,policy,add,enable,append,get,list};
}

test("retained text pages reassemble losslessly across Unicode, escaping and CRLF",async()=>{
	for(const chunk of ["abc\r\n","漢字🙂e\u0301\n","\t\u0000\\\"","\n\n", "🧑🏽‍💻"]){
		const f=fixture();f.enable();
		const text=chunk.repeat(640);
		f.append("terminal_read",text);
		const [{handle}]=await f.list();
		for(const limit of [43,999,4000]){
			let offset=0,read="";
			do {
				const page=JSON.parse(await f.get({handle,offset,limit}));
				assert.ok(page.next===null || page.next>offset);
				read+=page.text;offset=page.next;
			} while(offset!==null);
			assert.equal(read,text);
		}
	}
});

test("search includes its match when the preceding context is escape-heavy",async()=>{
	const f=fixture();f.enable();
	f.append("job_output","\u0000".repeat(2400)+"\nMIDDLE\nend");
	const [{handle}]=await f.list();
	const page=JSON.parse(await f.get({handle,query:"MIDDLE",contextLines:1,limit:4000}));
	assert.ok(page.text.includes("MIDDLE"),"escaping clipped the matching line");
});

test("pagination stays within bounds for 2100 events, revocation and concurrent lookups",async()=>{
	const f=fixture();f.enable();
	for(let i=0;i<2100;i++)f.append("job_output","fixture "+i);
	const first=await f.list(), last=JSON.parse(await f.get({offset:2045})).historical;
	assert.equal(last.length,3);
	assert.equal(JSON.parse(await f.get({handle:last[2].handle})).text,"fixture 52");
	await Promise.all(Array.from({length:24},async(_,i)=>{
		assert.equal(JSON.parse(await f.get({handle:first[i%5].handle})).text,"fixture "+(2099-i%5));
	}));
	const abort=new AbortController();abort.abort();f.append("job_output","fixture 2100");
	await assert.rejects(f.get({},abort.signal),{name:"AbortError"});
	assert.equal((await f.list()).length,5);
	f.add("plugin:dsh-enhanced/recall",{version:1,scope:null},{ignorable:true});
	f.enable();
	assert.match(await f.get({handle:first[0].handle}),/No eligible/);
});

test("session boundaries never revive old handles",async()=>{
	for(const boundary of ["workspace-root/change","working-directory/change","execution-host/change","tool-exec-host/change","sandbox/mode","permission/preset","approval/policy","tool/call"]){
		const f=fixture();f.enable();f.append("terminal_send","old bits");
		const [{handle}]=await f.list();
		f.add(boundary,{name:"change_host"});
		assert.match(await f.get({handle}),/off/);
		f.enable();f.append("terminal_send","new bits");
		assert.doesNotMatch(await f.get({handle}),/old bits|new bits/);
	}
});

test("a disabled recovery preference does not expose visible command output",async()=>{
	const release=bindUiPreferences({read:()=>({quality:{outputRecovery:false}})});
	try {
		const f=fixture();f.enable();
		for(const tool of ["bash","pwsh","powershell","terminal_send","terminal_read","job_output"]) f.append(tool,"visible");
		assert.deepEqual(await f.list(),[]);
	} finally {release()}
});

test("interrupted and remote calls cannot grant local file access, and stale streams stay unavailable",async()=>{
	for (const mode of ["host","remote","aborted","timedOut","stopped","signal","replaced","oversize","revoked","sensitive","reassigned","valid"]) {
		const f=fixture();f.enable();
		let reads=0, version="v1";
		const path="/output", tail="tail", body=mode==="sensitive"?"api_key=testing-123\ntail":"extra\ntail";
		f.services.workingDirectory={get:()=>"dir",host:()=>mode==="remote"?"other":undefined};
		f.services.fs={resolve:async()=>({targetKey:"k"}),processPath:()=>path,
			stat:async()=>({type:"file",size:mode==="oversize"?5000000:body.length,version}),
			readBytes:async()=>{reads++;if (mode==="revoked")f.add("sandbox/mode");if(mode==="replaced")version="v2";return Buffer.from(body)}};
		const value={kind:"foreground",exitCode:2,stdout:{text:tail,spillPath:path,truncated:true},stderr:{text:"",truncated:false}};
		if(["aborted","timedOut","stopped","signal"].includes(mode)) value[mode]=true;
		f.append("bash","tail "+path,{exec:mode==="host"?{host:{id:"elsewhere"}}:{},value});
		const [{handle}]=await f.list();
		if(mode==="reassigned")version="changed";
		const result=await f.get({handle,stream:"stdout"});
		if(mode==="valid")assert.equal(JSON.parse(result).text,body);
		else assert.doesNotMatch(result,/extra|testing-123/,mode);
		if(!["valid","sensitive","replaced","revoked"].includes(mode))assert.equal(reads,0,mode);
	}
});

test("check links stay isolated at 16 criteria x 4 checks under churn, replay and compaction",()=>{
	const f=fixture(), prefs={tasks:true,evidence:true,artifacts:true};
	const state=()=>taskState(f.session);
	const record=data=>f.add("plugin:dsh-enhanced/quality",{version:1,...data},{ignorable:true});
	const cmd=input=>record(criterionChange(state(),input,prefs));
	const check=(target,exit)=>{
		const callId="c"+f.session.seq;
		f.add("tool/call",{callId,name:"bash",arguments:{command:"npm test -- "+target}});
		return record({kind:"check",callId,name:"npm test",exit});
	};
	for(let i=0;i<16;i++) {
		cmd("add requirement "+i);
		const ids=Array.from({length:4},(_,k)=>"#"+check(i*4+k,k===2?1:0));
		cmd("link C"+(i+1)+" "+ids.join(" "));
	}
	for(let i=0;i<500;i++)check(i+1000,0);
	f.add("compaction/summary",{summary:"other"});
	assert.equal(state().checks.size,8);
	const rows=coverageRows(state(),prefs);
	assert.equal(rows.length,16);
	for(const row of rows){assert.equal(row.status,"failed");assert.equal(row.results.length,4)}
	for(let i=0;i<16;i+=2)check(i*4+2,0);
	const updated=coverageRows(state(),prefs);
	updated.forEach((row,i)=>assert.equal(row.status,i%2?"failed":"partial"));
	const replay=fixture();replay.events.push(...structuredClone(f.events));
	assert.deepEqual(coverageRows(taskState(replay.session),prefs),updated);
	cmd("clear");assert.equal(state().links.size,0);
});

test("context sizes and provider changes never depend on model names",()=>{
	for(const window of [4096,8192,32768,131072,1_000_000,4_000_000]) {
		for(const fraction of [0,.25,.54,.56,.76,.91,1,1.4]){
			const model="unknown-"+window;
			const session={requestContext:()=>({contextWindow:window,provider:"p",model}),requestHeader:()=>({config:{maxTokens:window/4,provider:"p",model}})};
			const budget=previewBudget(session,{measure:()=>({totalTokens:Math.round(window*.75*fraction)})});
			assert.equal(budget,fraction<.55?undefined:fraction<.75?9000:fraction<.9?4800:2400);
			const text="🧪".repeat(12000)+"\nfatal issue\n"+"結果".repeat(12000);
			const short=preview(text,{handle:"h",length:Array.from(text).length,completeness:"complete"},budget);
			if(budget){assert.ok(short.isWellFormed());assert.match(short,/fatal issue/)}
			else assert.equal(short,undefined);
		}
	}
});

test("already cancelled cached lookups and cancellation during the final read stop promptly",async()=>{
	for (const cancelAt of ["before","during"]) {
		const f=fixture();f.enable();f.append("terminal_read","one");
		const [{handle}]=await f.list();
		const cancel=new AbortController();
		if (cancelAt==="before") cancel.abort();
		else f.session.readEvents=async(a,b)=>{cancel.abort();return f.events.slice(a,b)};
		await assert.rejects(f.get({handle},cancel.signal),{name:"AbortError"});
	}
});

test("a newly replaced projection invalidates the original handle",async()=>{
	const f=fixture();f.enable();
	const seq=f.append("job_output","initial row");
	const [{handle}]=await f.list();
	f.session.deriveEventMessage=e=>({...e.data.message,content:[{type:"text",text:"different row"}]});
	const result=await f.get({handle});
	assert.doesNotMatch(result,/initial row|different row/);
	assert.equal(seq,2);
});

test("narrow matched excerpts keep the requested Unicode literal",async()=>{
	const f=fixture();f.enable();
	f.append("terminal_read","before much longer\nabc🐝def\nafter");
	const [{handle}]=await f.list();
	for (const limit of [7,8,10,12,15,20,21]) {
		const result=JSON.parse(await f.get({handle,limit,query:"abc🐝def",contextLines:1}));
		assert.ok(result.text.includes("abc🐝def"),"match lost at limit "+limit);
		assert.ok(Array.from(result.text).length<=limit);
	}
});
