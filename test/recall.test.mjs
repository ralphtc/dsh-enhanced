import test from "node:test";
import assert from "node:assert/strict";
import {scopeKey,recall} from "../lib/recall.js";

function fixture(){
	const rows=[], policy={mode:"read-only",workspaceRoot:"project"};
	const ctx={get:()=>({resolve:()=>policy})};
	const session={id:"one",surface:{nodes:[]},get seq(){return rows.length},
		readEvents:async(i,j)=>rows.slice(i,j),deriveEventMessage:e=>e.data.message};
	const add=(type,data,meta={})=>rows.push({type,data,...meta,seq:rows.length})-1;
	const opt=(enabled=true)=>add("plugin:dsh-enhanced/recall",{version:1,scope:enabled?scopeKey(ctx,session):null},{ignorable:true});
	function put(text,name="analysis",id="call",mode="prune"){
		const call=add("tool/call",{name,callId:"call"});
		const message={toolCallId:id,source:{kind:"tool",callId:id},content:[{type:"text",text},{type:"image",data:"hidden"}]};
		const seq=add("tool/result",{turn:1,message},{surfaceOp:"append",sourceEventSeqs:[call]});
		const surfaceOp={op:"replace",startSeq:seq,endSeq:seq};
		if(mode==="summary"){
			const summary=add("compaction/summary",{shadowedSeqs:[seq]});
			add("user/message",{}, {surfaceOp,sourceEventSeqs:[summary,seq]});
		} else if(mode!=="none"){
			add("compaction/prune",{shadowedSeqs:[seq]});
			add("tool/result",{message:{content:[{type:"text",text:mode==="prune"?"[... tool result middle pruned ...]":"redacted"}]}},{surfaceOp,sourceEventSeqs:[seq]});
		}
		return seq;
	}
	const get=(args={},s=session,extra={})=>recall(ctx,args,{agent:{session:s},...extra});
	const resume=()=>({...session,seq:rows.length});
	return {session,policy,add,opt,put,get,resume};
}

test("prospective, projected, paged text only, preserved on restore and further compaction",async()=>{
	const {get,opt,put,session,resume}=fixture();
	put("earlier");
	assert.match(await get(),/off/);
	opt();
	put("abc\n🐝𐐀XYZ");
	for(let i=0;i<5;i++) put(JSON.stringify({"a/b":[i]}),"analysis","call","summary");
	const {historical,next}=JSON.parse(await get());
	assert.equal(next,5);
	assert.equal(JSON.parse(await get({handle:historical[0].handle,pointer:"/a~1b/0"})).text,"4");
	const [item]=JSON.parse(await get({offset:next})).historical;
	assert.equal(item.length,9);
	const {handle}=item;
	assert.equal(JSON.parse(await get({handle,line:2,offset:1,limit:1},resume())).text,"𐐀");
	assert.equal(JSON.parse(await get({handle,query:"XYZ"})).match,6);
	assert.equal(JSON.parse(await get({handle,query:"hidden"})).status,"no match");
	assert.match(await get({handle},session,{parent:{}}),/No eligible/);
	assert.match(await get({handle},{...resume(),id:"other"}),/off/);
	assert.match(await get({handle},{...resume(),inheritedEventCount:session.seq}),/off/);
	assert.match(await get({handle:"forged"}),/No eligible/);
	opt(false); opt();
	assert.match(await get({handle}),/No eligible/);
});

test("foreign calls, visible, unproven, redacted, recursive and sensitive data stay unavailable",async()=>{
	const {get,opt,put,policy,session,add}=fixture();
	opt();
	put("secret","login"); put("secret","recall_result"); put("api_key=012345"); put("invalid","read","wrong");
	put("removed","read","call","redacted"); put("unproven","read","call","none");
	session.surface.nodes.push(put("visible"));
	assert.deepEqual(JSON.parse(await get()).historical,[]);
	put("example");
	const [{handle}]=JSON.parse(await get()).historical;
	policy.workspaceRoot="another";
	assert.match(await get({handle}),/off/);
	policy.workspaceRoot="project";
	add("sandbox/mode",{});
	assert.match(await get({handle}),/off/);
});

import { previewBudget, preview } from "../lib/output-recovery.js";
test("native job and terminal pages support bounded lines, Unicode and partial search without consuming another page", async()=>{
	const {get,opt,put,session,add}=fixture();
	opt();
	for (const tool of ["job_output","terminal_read","terminal_send"]) {
		const seq=put("zero\none 🐝\nneedle\nthree\nfour",tool,"call","none");
		session.surface.nodes.push(seq);
		const [entry]=JSON.parse(await get()).historical;
		assert.equal(entry.tool,tool);
		assert.equal(entry.completeness,"partial");
		const handle=entry.handle;
		assert.equal(JSON.parse(await get({handle,line:2,lineCount:2})).text,"one 🐝\nneedle");
		assert.equal(JSON.parse(await get({handle,query:"needle",contextLines:1})).text,"one 🐝\nneedle\nthree");
		assert.match(JSON.parse(await get({handle,query:"absent"})).caveat,/retained/);
		assert.match(await get({handle,lineCount:5}),/No eligible/);
		assert.match(await get({handle,stream:"other"}),/No eligible/);
	}
	add("workspace-root/change",{});
	assert.match(await get(),/off/);
});
test("adaptive sizing leaves ample or unknown contexts alone and keeps the middle error under pressure",()=>{
	const session={requestHeader:()=>({config:{provider:"f",model:"m",maxTokens:1000}}),requestContext:()=>({provider:"f",model:"m",contextWindow:11000})};
	const size=totalTokens=>previewBudget(session,{measure:()=>({totalTokens})});
	assert.equal(size(500),undefined);
	assert.equal(size(6000),9000);
	assert.equal(size(8000),4800);
	assert.equal(size(9500),2400);
	session.requestContext=()=>({provider:"other",model:"m",contextWindow:11000});
	assert.equal(size(9500),undefined);
	const text="x\n".repeat(4000)+"error: middle\n"+"y\n".repeat(4000)+"exit 1";
	const shown=preview(text,{length:text.length,handle:"abc",completeness:"complete"},2400);
	assert.match(shown,/handle abc[\s\S]*error: middle[\s\S]*exit 1/);
	assert.ok(shown.length<2400);
});
