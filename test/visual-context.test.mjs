import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { compose, replaceRepeat } from "../lib/visual-context.js";
import { visualPlan } from "../lib/image-budget.js";

test("same-batch repeats, stale projections, grouped retention and adapter pricing", () => {
	const events = [];
	function add(step, i) {
		const id = "read-" + events.length;
		events.push({ type:"assistant/message", data: { message: { content:[{type:"tool-call", id, name:"read_image"}] } } });
		const block = { type:"image", attachment: { attachmentId:"sha256:"+String(i).padStart(64,"0"), width: 128, height:128, bytes: 46, mediaType:"image/png" } };
		events.push({ type:"tool/result", data: { turn:1, step, message:{toolCallId:id, content:[block]} } });
		return block;
	}
	const session = { surface: { get nodes(){return events.map((_,i)=>i);} }, eventAt:i=>events[i], deriveEventMessage:e=>e.data.message,
		requestContext:()=>({provider:"x",model:"y",contextWindow:100000}),requestHeader:()=>({config:{provider:"x",model:"y",maxTokens:10000}}) };
	const settings={share:4, keep:2, deduplicate:true, adaptive:true};
	const original=add(1,1);
	add(1,1);add(1,2);add(2,3);add(3,4);
	assert.deepEqual(visualPlan(session,null,settings).targets.map(t=>t.seq),[3]);
	const llm={imageRequestPricing:()=>({priceImages:blocks=>blocks.map(()=>({visualTokens:2100}))})};
	assert.deepEqual(visualPlan(session,llm,settings).targets.map(t=>t.seq).sort(),[1,3,5]);
	assert.equal(replaceRepeat(session,[original,original]),undefined);
	assert.equal(visualPlan(session,llm,{...settings,adaptive:false,deduplicate:false}).removed,0);
});
test("captures scale with the route's budget, the screens of one capture stay together, and uploads never leave",()=>{
	const route={provider:"x",model:"y"};
	function shots(names,{context={...route,contextWindow:100000},config={...route,maxTokens:10000}}={}) {
		const events=names.map((group,turn)=>({type:"tool/result",data:{turn,step:1,message:{toolCallId:"c"+turn,content:group.map(name=>({type:"image",attachment:{name,width:1280,height:960}}))}}}));
		return {surface:{nodes:events.map((_,i)=>i)},eventAt:i=>events[i],deriveEventMessage:e=>e.data.message,requestContext:()=>context,requestHeader:()=>({config})};
	}
	const prefs={share:4,keep:2,adaptive:true}, plan=(names,options)=>visualPlan(shots(names,options),null,prefs);
	// 1280x960 costs about 1,527 tokens: a 3,600-token budget (4% of 90,000) holds two older captures.
	const single=n=>Array.from({length:n},(_,i)=>[`shot_${String(i).padStart(4,"0")}.jpg`]);
	assert.equal(plan(single(4)).removed,0);
	assert.deepEqual(plan(single(5)).targets,[0,1,2].map(seq=>({seq,imageIndexes:[0]})));
	assert.equal(plan(single(5),{context:{...route,contextWindow:400000}}).removed,0,"a larger window keeps more");
	assert.equal(plan(single(40),{context:{...route,contextWindow:100000000}}).removed,38,"never more than the fixed ceiling of extra captures");
	assert.equal(plan(single(3),{context:{provider:"x",model:"other",contextWindow:400000}}).removed,1,"a stale route pair has no budget for older captures");
	const mixed=[["upload.png","shot_aa_1.jpg","shot_aa_2.jpg","shot_aa_3.jpg"],["shot_bb.jpg"],["shot_cc.jpg"]];
	assert.deepEqual(plan(mixed).targets,[{seq:0,imageIndexes:[1,2,3]}],"the screens of a capture leave together, without the upload");
	assert.equal(plan(mixed.slice(0,2)).removed,0,"the newest two captures stay, whatever they cost");
});
test("two nearly identical frames yield a comparison crop while preserving originals",async()=>{
	const refs=[0,1].map(attachmentId=>({attachmentId}));
	const base=await sharp({create:{width:180,height:100,channels:3,background:"#000"}}).png().toBuffer();
	const b=await sharp(base).composite([{input:{create:{width:10,height:4,channels:3,background:"#fff"}},left:25,top:21}]).png().toBuffer();
	let sheet;
	const store={readImage:async ref=>({data:ref.attachmentId?b:base}), saveImage:async x=>{sheet=x.data;return x;}};
	const r=await compose(store,refs,{action:"compare"},null,128);
	assert.match(r.note,/40 pixels differ/);
	assert.equal((await sharp(sheet).metadata()).width,256);
	assert.equal((await sharp(base).metadata()).width,180);
});

test("explicit consolidation keeps endpoints and motion, never mutating source IDs",async()=>{
	const frames=await Promise.all(["red","red","blue","blue","blue"].map(background=>sharp({
		create:{width:32,height:32,channels:3,background}}).png().toBuffer()));
	const refs=frames.map((_,attachmentId)=>({attachmentId}));
	const result=await compose({readImage:async r=>({data:frames[r.attachmentId]}),saveImage:async x=>x},
		refs,{action:"consolidate"},undefined,128);
	assert.match(result.note,/positions 1, 3, 5 in order/);
	assert.equal(refs.length,5);
});

test("reported cache drops require comparable, explicit disjoint usage counters",async()=>{
	const source=(await import("node:fs")).readFileSync(new URL("../lib/client.js", import.meta.url),"utf8");
	const module=source.slice(source.indexOf("function cacheObservation("),source.indexOf("const LAST_QUESTION ="));
	const policy=(await import("node:vm")).runInNewContext(module+"\ncacheDefinition");
	const event=(hit,total=100000)=>({type:"assistant/message",seq:3,data:{turn:2,usage:{inputTokens:total-hit,cacheReadTokens:hit}}});
	const update=(state,event)=>policy.update({state},{event});
	const warm=update(undefined,event(91000));
	const next=update(warm,{type:"turn/start",data:{turn:2}});
	const report=state=>policy.buildLocationData({state},"turn")?.value.sample;
	assert.equal(report(warm).read,91000);
	assert.equal(report(next),undefined);
	for(const usage of [{inputTokens:100000},{inputTokens:1,cacheReadTokens:50},
		{inputTokens:Number.MAX_SAFE_INTEGER,cacheReadTokens:300000},{inputTokens:-1,cacheReadTokens:50000}])
		assert.equal(report(update(warm,{type:"assistant/message",data:{turn:2,usage}})),undefined);
	assert.equal(report(update(warm,{type:"compaction/end"})),undefined);
	const cold=update(next,event(1800));
	assert.equal(cold.drop.before,91);
	assert.equal(cold.drop.after,2);
	assert.equal(policy.buildLocationData({state:cold},"turn").turn,2);
	assert.ok(!update(warm,event(0,50000)).drop);
	assert.ok(!update(warm,event(undefined)).drop);
	assert.ok(!update(update(warm,{type:"compaction/end"}),event(0)).drop);
	assert.ok(!update(warm,event(83000)).drop);
});

test("broader reuse is opt-in, same tool and step, single successful image only",()=>{
	const events=[],id="sha256:"+"c".repeat(64);
	function add(name="custom_tool", opts={}) {
		const callId=String(events.length);
		events.push({type:"assistant/message",data:{message:{content:[{type:"tool-call",id:callId,name}]}}});
		const block={type:"image",offloaded:opts.offloaded,attachment:{attachmentId:id,mediaType:"image/png",bytes:40,width:6,height:5,...opts.ref}};
		const message={toolCallId:callId,isError:opts.error,content:[{type:"text",text:"result "+callId},block]};
		if(opts.multi) message.content.push(block);
		events.push({type:opts.user?"user/message":"tool/result",data:{turn:1,step:opts.step??2,message}});
	}
	const session={surface:{get nodes(){return events.map((_,i)=>i)}},eventAt:i=>events[i],deriveEventMessage:e=>e.data.message};
	const plan=batchReuse=>visualPlan(session,null,{batchReuse,keep:2,share:4,adaptive:false}).targets;
	add();add();
	assert.deepEqual(plan(false),[]);
	assert.deepEqual(visualPlan(session,null,{batchReuse:true,keep:2,share:4,adaptive:false},{turn:2,step:2}).targets,[]);
	const expected=[{seq:3,imageIndexes:[0]}];
	assert.deepEqual(plan(true),expected);
	add("other");add("inspect_images");add("inspect_images");
	for(const opts of [{user:true},{error:true},{multi:true},{offloaded:true},{step:3},{ref:{height:6}},
		{ref:{bytes:31}},{ref:{attachmentId:"sha256:"+"e".repeat(64)}},{ref:{mediaType:"image/jpeg"}}]) add(undefined,opts);
	assert.deepEqual(plan(true),expected);
	assert.equal(events[3].data.message.content[0].text,"result 2");
	events[1].data.message.content[1].offloaded=true;
	assert.deepEqual(plan(true),[]);
});

test("explicit crop preserves pixel detail and rejects invalid geometry",async()=>{
	const data=await sharp({create:{width:64,height:40,channels:3,background:"red"}}).png().toBuffer();
	const store={readImage:async()=>({data}),saveImage:async ref=>ref};
	const crop=region=>compose(store,[{}],{action:"crop",region},undefined,128);
	const result=await crop([4,2,11,10]);
	const meta=await sharp(result.refs[0].data).metadata();
	assert.deepEqual([meta.width,meta.height],[11,10]);
	for(const region of [[1,1,64,40],[-1,0,2,2],[0,0,1.5,2],[0,0,1,0],[],null])
		await assert.rejects(crop(region),/crop/i);
	assert.equal((await sharp(data).metadata()).width,64);
});
