// Deterministic control-plane tests. No model, GPU or live host is contacted.
import assert from 'node:assert/strict';
import { ModelResidency, residencyOptions, registerModelResidency } from '../lib/model-residency.js';
const options=residencyOptions({enabled:true,baseUrl:'http://127.0.0.1:8080',provider:'local',models:['main','vision'],idleSeconds:300,backendIdleUnloadingDisabled:true});
const agent=()=>({status:'idle',phase:{kind:'idle'},inbox:{nextStep:[],nextTurn:[]}});
function fixture() {
 let time=0, agents=[agent()], running=[{model:'main',state:'ready'}], handler;
 const requests=[], listeners=new Map(), warnings=[];
 const ctx={agents:{list:()=>agents},logger:{warn:x=>warnings.push(x)},on(name,fn){ const set=listeners.get(name)??new Set();listeners.set(name,set);set.add(fn);return ()=>set.delete(fn); }};
 const owner=new ModelResidency(ctx,options,{now:()=>time,fetch:async(url,init)=>{requests.push({url,method:init.method});if(handler)return handler(url,init);return new Response(JSON.stringify({running}),{status:200});}});
 return {owner,requests,warnings,listeners,ctx,agents,advance:n=>{time+=n;},setRunning:x=>{running=x;},setHandler:x=>{handler=x;},emit:(name,...args)=>{for(const fn of listeners.get(name)??[])fn(...args);},close:()=>owner.close()};
}
assert.equal(residencyOptions().enabled,false);
for(const raw of [
 {enabled:true,models:['main']}, {enabled:true,backendIdleUnloadingDisabled:true},
 {baseUrl:'https://127.0.0.1:8080'}, {baseUrl:'http://example.com'}, {baseUrl:'http://localhost.evil'},
 {baseUrl:'http://user:password@127.0.0.1'}, {baseUrl:'http://127.0.0.1/path'}, {baseUrl:'http://127.0.0.1?token=secret'},
 {idleSeconds:0},{enabled:true,unexpected:true}
])assert.throws(()=>residencyOptions(raw));
console.log('PASS optional integration defaults off and requires explicit local manager, owned routes, disabled backend TTL and bounded idle timeout');
{
 const f=fixture();f.owner.install();
 f.agents[0].status='running';f.agents[0].phase={kind:'tools'};f.emit('agent/status',{agent:f.agents[0],status:'running'});
 for(let i=0;i<20;i++){f.advance(60000);await f.owner.tick();}assert.equal(f.requests.length,0);
 // Disconnect is not a host activity event. Neither a client tab nor an open
 // session is the residency owner; the running native prompt is.
 f.agents[0].status='idle';f.agents[0].phase={kind:'idle'};f.emit('agent/status',{agent:f.agents[0],status:'idle'});
 f.advance(299999);await f.owner.tick();assert.equal(f.requests.length,0);
 f.advance(1);await f.owner.tick();assert.deepEqual(f.requests.map(x=>x.method),['GET','POST']);assert(f.requests[1].url.endsWith('/api/models/unload/main'));
 for(let i=0;i<10;i++){f.advance(60000);await f.owner.tick();}assert.equal(f.requests.length,2,'no idle polling after a completed decision');
 assert.equal(f.owner.status().lastUnloadedModels[0],'main');await f.close();assert([...f.listeners.values()].every(x=>x.size===0));
}
console.log('PASS a twenty-minute tool/prompt never unloads or pings the manager; complete prompts get a full five-minute idle grace, then a single targeted unload');
{
 const f=fixture();f.owner.install();f.agents.push(agent());f.agents[1].status='running';f.agents[1].session={header:{origin:'subagent'}};
 f.advance(400000);await f.owner.tick();assert.equal(f.requests.length,0);
 f.agents[1].status='idle';f.agents[0].phase={kind:'maintenance'};f.advance(400000);await f.owner.tick();assert.equal(f.requests.length,0);
 f.agents[0].phase={kind:'idle'};f.agents[0].inbox.nextTurn.push({id:'queued'});f.advance(400000);await f.owner.tick();assert.equal(f.requests.length,0);
 f.agents[0].inbox.nextTurn=[];f.emit('session/event',{id:'compacting'},{type:'compaction/start'});f.advance(400000);await f.owner.tick();assert.equal(f.requests.length,0);
 f.emit('session/event',{id:'compacting'},{type:'compaction/end'});f.advance(299999);await f.owner.tick();assert.equal(f.requests.length,0);f.advance(1);await f.owner.tick();assert.equal(f.requests.length,2);
 await f.close();
}
console.log('PASS subagents, queued prompts, native maintenance and manual compaction all hold residency independently of the browser');
{
 const f=fixture();f.owner.install();f.setRunning([{model:'not-owned',state:'ready'}]);f.advance(300000);await f.owner.tick();assert.equal(f.requests.length,1);
 f.owner.touch();f.setRunning([{model:'main',state:'starting'}]);f.advance(300000);await f.owner.tick();assert.equal(f.requests.length,2);
 f.setRunning([{model:'main',state:'ready'}]);f.advance(29999);await f.owner.tick();assert.equal(f.requests.length,2);f.advance(1);await f.owner.tick();assert.equal(f.requests.length,4);
 await f.close();
}
console.log('PASS unmanaged routes and manager model swaps/starts are never disturbed; no preload or keepalive generation is sent');
{
 const f=fixture();let release;f.setHandler(async()=>{await new Promise(r=>{release=r;});return new Response(JSON.stringify({running:[{model:'main',state:'ready'}]}));});
 f.advance(300000);const pending=f.owner.tick();await Promise.resolve();
 const stream=f.owner.stream({provider:'local'},async function*(){yield 'generated';});const next=stream.next();assert.equal(f.owner.streams,1);release();await pending;
 assert.deepEqual(await next,{value:'generated',done:false});assert.equal(f.requests.length,1,'new work invalidates a pending status check');await stream.return();await f.close();
}
{
 const f=fixture();let release,started=false;f.setHandler(async(url,init)=>{if(init.method==='POST')await new Promise(r=>{release=r;});return new Response(JSON.stringify({running:[{model:'main',state:'ready'}]}));});
 f.advance(300000);const unloading=f.owner.tick();for(let i=0;i<8&&!release;i++)await Promise.resolve();assert(release);
 const stream=f.owner.stream({provider:'local'},async function*(){started=true;yield 'generation';});const next=stream.next();await Promise.resolve();assert(!started,'new inference waits for an already-submitted unload');release();await unloading;
 assert.equal((await next).value,'generation');await stream.return();await f.close();
}
console.log('PASS new-work/status races cancel unloading; a new generation waits for a committed unload instead of being interrupted by it');
{
 const f=fixture();f.setHandler(async()=>new Response('{}',{status:503}));f.advance(300000);await f.owner.tick();assert.equal(f.requests.length,1);assert(f.owner.status().error);
 f.advance(29999);await f.owner.tick();assert.equal(f.requests.length,1);f.advance(1);await f.owner.tick();assert.equal(f.requests.length,2);assert(f.requests.every(x=>x.method==='GET'));
 f.setHandler(async()=>new Response(JSON.stringify({unexpected:[]})));f.advance(30000);await f.owner.tick();assert.equal(f.requests.length,3);await f.close();
 const g=fixture();await g.close();g.advance(500000);await g.owner.tick();assert.equal(g.requests.length,0);
}
console.log('PASS unavailable/unfamiliar managers fail warm with bounded retry; shutdown never unloads or makes new control requests');

{
 const f=fixture();let release,generated=false;f.setHandler(async(url,init)=>{if(init.method==='POST')await new Promise(r=>{release=r;});return new Response(JSON.stringify({running:[{model:'main',state:'ready'}]}));});
 f.advance(300000);const pending=f.owner.tick();for(let i=0;i<8&&!release;i++)await Promise.resolve();assert(release);
 const cancel=new AbortController();const stream=f.owner.stream({provider:'local',signal:cancel.signal},async function*(){generated=true;yield 'should not run';});
 const next=stream.next();cancel.abort(new Error('fixture user stop'));await assert.rejects(next,/fixture user stop/);assert(!generated);assert.equal(f.owner.streams,0);release();await pending;await f.close();
}
console.log('PASS user Stop cancels a generation waiting behind an idle unload without waiting for the manager or dispatching inference');
{
 const cleanups=[],routes=[];const f=fixture();
 Object.assign(f.ctx,{effect(fn){const cleanup=fn();if(cleanup)cleanups.push(cleanup);},webServer:{register(route){routes.push(route);return ()=>{};}}});
 f.ctx.inject=(_deps,fn)=>fn(f.ctx);
 const helpers={sendJson(res,status,data){res.writeHead(status);res.end(JSON.stringify(data));}};
 registerModelResidency(f.ctx,undefined,helpers);assert.equal(routes.length,0);
 registerModelResidency(f.ctx,options,helpers);assert.equal(routes.length,1);
 const invoke=(method='GET',headers={})=>{const res={writeHead(status){this.status=status;},end(body){this.body=body;}};routes[0].handler({method,headers:{cookie:'signed','x-dsh-enhanced':'1',...headers}},res);return res;};
 assert.equal(invoke().status,200);assert.equal(JSON.parse(invoke().body).idleSeconds,300);
 assert.equal(invoke('POST').status,405);assert.equal(invoke('GET',{'x-dsh-enhanced':''}).status,403);assert.equal(invoke('GET',{'sec-fetch-site':'cross-site'}).status,403);assert.equal(routes[0].auth,'required');
 for(const close of cleanups.reverse())await close();await f.close();
}
console.log('PASS disabled standalone installs add no dependency or route; enabled status is read-only, authenticated and CSRF-fenced');
