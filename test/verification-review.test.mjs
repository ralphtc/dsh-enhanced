import test from "node:test";
import assert from "node:assert/strict";
import {archiveReview,entryFinding} from "../lib/archive-review.js";
import {evidence,taskState,registerTaskQuality,completionGap,renderReview} from "../lib/task-quality.js";
import {composeUserWords} from "../lib/user-words.js";

test("large archives use bounded ranges and never return names, links or content",async()=>{
	const size=512*1024*1024;
	const tail=Buffer.alloc(65557);
	const name=Buffer.from("omit-this-folder/.env");
	const record=Buffer.alloc(46+name.length);
	record.writeUInt32LE(0x02014b50); record.writeUInt16LE(name.length,28); name.copy(record,46);
	record.copy(tail,65535-record.length);
	const end=tail.subarray(65535);
	end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
	end.writeUInt32LE(record.length,12);end.writeUInt32LE(size-22-record.length,16);
	const read=(start,length)=>{assert.equal(start,size-tail.length);assert.equal(length,tail.length);return tail;};
	const result=await archiveReview(size,read);
	assert.equal(result.sensitive,true);assert.doesNotMatch(result.text,/omit-this|\.env/);
	end.writeUInt32LE(0xffffffff,16);
	assert.match((await archiveReview(size,read)).text,/unchecked/);
	for(const name of ["../a","a/credentials.md","a\\.ssh\\private","x/.chrome-profile/a","x/Login Data","/tmp/unsafe","a/.env.local"]) assert.ok(entryFinding(name));
	for(const name of ["invoice.txt","src/key.js","project/.env.example","public/readme.md"]) assert.equal(entryFinding(name),undefined);
	assert.equal(entryFinding("dist/node_modules/module.js"),"development files");
});

test("command results distinguish clean exits, filtered output and shell lookalikes",()=>{
	const read=(command,extra={})=>evidence({name:"bash",arguments:{command}},{value:{kind:"foreground",exitCode:0,...extra}});
	assert.equal(read("cd ui && npm run build && npx vitest run").exit,0);
	assert.equal(read("python -m pytest").exit,0);
	assert.equal(read("npm test 2>&1 | tail -2").status,"unknown");
	assert.equal(read("cd ui && npm test | grep passed").exit,undefined);
	assert.equal(read("npm test || true").status,"unknown");
	assert.equal(read("npm test",{timedOut:true}).status,"timed out");
	for(const command of ["echo npm test","cat log","echo '&& npm test'","cd test && npm test --dry-run","npm test --help"]) assert.equal(read(command),undefined);
});

test("native job settlement alone never counts as verification, and notices expire",()=>{
	const log=[],session={get seq(){return log.length},eventAt:i=>log[i]};
	const add=(type,data={})=>log.push({type,data,ignorable:type.startsWith("plugin:")});
	add("turn/start");add("plugin:dsh-enhanced/quality",{version:1,kind:"edit",files:["a.js"],count:1});
	add("tool/call",{name:"bash",arguments:{command:"npm test",run_in_background:true},callId:"xyz"});
	add("job/registered",{jobId:"j",toolCall:{rootCallId:"xyz",callId:"xyz"}});
	assert.match(completionGap(taskState(session)),/background/);
	add("job/settled",{jobId:"j",producerReported:true,status:"completed"});
	assert.equal(completionGap(taskState(session)),undefined);
	add("compaction/summary",{shadowedSeqs:[0,1,2]});
	assert.match(renderReview(taskState(session),{evidence:true,tasks:true},true),/through #2[\s\S]*check exit unverified/);
	add("tool/call",{name:"bash",arguments:{command:"pytest"},callId:"c"});
	add("plugin:dsh-enhanced/quality",{version:1,callId:"c",kind:"check",name:"pytest",exit:1});
	const hooks={},commands={},messages=[],agent={session,inbox:{nextStep:[],nextTurn:[]},steer:m=>messages.push(m),followup:m=>messages.push(m)};
	const ctx={inject:(_,fn)=>fn(ctx),on:(k,fn)=>hooks[k]=fn,commands:{register:c=>commands[c.name]=c}};
	registerTaskQuality(ctx,()=>{});
	const stop=()=>hooks["agent/turn-stopping"]({agent,turn:1});
	agent.inbox.nextTurn.push({});stop();assert.equal(messages.length,0);agent.inbox.nextTurn=[];
	stop();stop();assert.equal(messages.length,1);
	add("turn/start");assert.equal(completionGap(taskState(session)),undefined);
	return (async()=>{
		for(const mode of ["status","fake","project","changes","deliverables"]) {
			const reply=await commands.verify.handler({agent,rawInput:mode});
			assert.equal(reply.kind,mode==="fake"?"error":"success");
		}
		assert.equal(messages.length,4);
	})();
});

test("restore long middle requirements inside the original ceiling",()=>{
	const brief="a".repeat(8000)+"retain-middle"+"z".repeat(7900);
	const log=[brief,"Correction"].map(text=>({type:"user/message",data:{source:{kind:"user"},content:[{type:"text",text}]}}));
	const session={seq:2,eventAt:i=>log[i],surface:{nodes:[]}};
	assert.ok(composeUserWords(session).content[0].text.includes(brief));
	const limited=composeUserWords(session,2400).content[0].text;
	assert.ok(limited.includes("Correction") && !limited.includes("retain-middle"));
});
