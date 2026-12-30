import { Context } from '@deepseek-ai/cordis';
import SessionStore from '@deepseek-ai/dsh-session-store';
import SessionData from '@deepseek-ai/dsh-session-data-persisted';
import { buildSessionHeader } from '@deepseek-ai/dsh-session';
import Projections from '@deepseek-ai/dsh-session-projection';
import AgentRegistry from '@deepseek-ai/dsh-agent';
import * as Persistence from '@deepseek-ai/dsh-session-persistence-jsonl';
import Query from '@deepseek-ai/dsh-session-query-sqlite';
import Storage from '@deepseek-ai/dsh-storage';
import * as StorageJson from '@deepseek-ai/dsh-storage-json';
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain';
import Workspace from '@deepseek-ai/dsh-workspace';
import { RecycleBin, RETENTION_MS, recycleBinDomain } from '../lib/recycle-bin.js';
import { registerChatMode } from '../lib/chat-mode.js';
import { mkdtemp, rm, access, mkdir, writeFile, symlink, chmod, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import assert from 'node:assert/strict';
for (const compression of ['none', 'zstd']) {
const home = await mkdtemp(join(tmpdir(), 'dsh-native-bin-'));
const ctx = new Context();
const fibers=[];
async function mount(plugin, config) { const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await(); }
let bin;
try {
 await mount(SessionStore); await mount(SessionData); await mount(Projections); await mount(AgentRegistry);
 await mount(Persistence, {root:join(home,'sessions'), compression});
 await mount(Storage); await mount(StorageJson,{root:join(home,'storages')}); await mount(StorageDomain,{backend:'json'});
 await mount(Workspace); await mount(Query,{path:':memory:',openAt:'startup'});
 await mount({name:'fixture-factory',inject:['agents','sessions','sessionData','sessionPersistence'],apply(scope){
   // Session data owns the stored log; publish the Session the way AgentLoop does.
   async function publish(data, mode){
     const session=scope.sessions.prepare(data,{mode});
     await data.flush();
     const detachSession=scope.sessions.enter(session);
     const agent={id:session.id,session,status:'idle'};
     const detachAgent=scope.agents.enter(agent,undefined);
     scope.sessions.announce(session); await scope.agents.announce(agent,'startup');
     let closing;
     return {agent,dispose(){return closing??=(async()=>{ await scope.sessions.flush(session); detachAgent(); detachSession(); await data.close(); })();}};
   }
   scope.agents.setFactory({
     async start(owner, request) {
       if (request.kind==='create') return this.createAgent(owner,request);
       if (request.kind==='data') return this.createFromData(owner,request.data,request);
       throw Error('unexpected start');
     },
     async createAgent(_owner, options){ return publish(await scope.sessionData.create(buildSessionHeader(options.sessionId,options.meta)),'create'); },
     async createFromData(_owner, data, options){ return publish(data,options.mode); },
     async resume(){throw Error('unused')}});
 }});
 const service={async list(){return {items:(await ctx.sessionQuery.listSessions()).map(row=>({sessionId:row.header.id}))}}};
 const binCtx=ctx.extend({sessionController:service});
 let now=Date.now();
 let domain=await ctx.storageDomain.open(recycleBinDomain);
 bin=await new RecycleBin(binCtx,{now:()=>now,settings:domain.global}).init();
 const owned=await ctx.agents.create({sessionId:'native-a',meta:{cwd:home}});
 owned.agent.session.append('session/title',{title:'Native example',source:{kind:'user'},messageSeqs:[]});
 await ctx.sessions.flush(owned.agent.session);
 const header=(await ctx.sessionPersistence.stat('native-a')).header;
 const directory=dirname(ctx.sessionPersistence.locate(header).path);
 assert.equal((await ctx.sessionQuery.listSessions()).length,1);
 await ctx.workspaceRegistry.pinSession('native-a');
 await bin.delete('native-a');
 assert.equal((await ctx.sessionQuery.listSessions()).length,0);
 assert.equal((await bin.list())[0].title,'Native example');
 assert.equal(ctx.sessions.get('native-a'),undefined);
 await bin.restore('native-a');
 assert.equal((await ctx.sessionQuery.listSessions()).length,1);
 assert(ctx.workspaceRegistry.pinnedSessionIds.includes('native-a'));
 await bin.delete('native-a'); now+=RETENTION_MS; await bin.sweep();
 assert.deepEqual(await bin.list(),[]);
 await assert.rejects(access(directory),{code:'ENOENT'});
 assert.equal((await ctx.sessionQuery.listSessions()).length,0);
 // The choice is saved in DSH's own storage and read back after reopening.
 assert.equal(bin.retentionDays,14); await bin.setRetention(30); await domain.close();
 domain=await ctx.storageDomain.open(recycleBinDomain); assert.deepEqual(domain.global.get(),{retentionDays:30}); bin.settings=domain.global;
 // Work in progress, reported and stopped through DSH's own archive events
 // (the way dsh-jobs answers them): refused first, stopped on request.
 const running=new Set(['native-busy']), stopped=[];
 await mount({name:'fixture-activity',apply(scope){
   scope.on('workspace/session-activity',async({sessionId},next)=>{ const rest=await next(); return running.has(sessionId)?[{kind:'job',items:[{id:'job-1',label:'npm run dev'}]},...rest]:rest; });
   scope.on('workspace/session-stop',({sessionId,sessionIds})=>{ for (const id of sessionIds ?? [sessionId]) { stopped.push(id); running.delete(id); } });
 }});
 const busy=await ctx.agents.create({sessionId:'native-busy',meta:{cwd:home}});
 await ctx.sessions.flush(busy.agent.session);
 await assert.rejects(bin.delete('native-busy'),error=>{ assert.equal(error.status,409); assert.deepEqual(error.details,{code:'session-active',retentionDays:30,activity:[{kind:'job',items:[{id:'job-1',label:'npm run dev'}]}]}); return true; });
 assert.deepEqual(await bin.list(),[]); assert(!ctx.workspaceRegistry.archivedSessionIds.includes('native-busy'));
 assert.notEqual(ctx.sessions.get('native-busy'),undefined); assert.deepEqual(stopped,[]);
 await bin.delete('native-busy',{stopActivity:true});
 assert.deepEqual(stopped,['native-busy']); assert.equal(ctx.sessions.get('native-busy'),undefined);
 assert.deepEqual((await bin.list()).map(item=>[item.sessionId,(item.expiresAt-item.deletedAt)/86_400_000]),[['native-busy',30]]);
 // A Chat conversation's own folder: kept while the chat can be recovered, removed with it. Everything else stays.
 let chat; await mount({name:'fixture-chat',apply(scope){ chat=registerChatMode(scope,{home:join(home,'chat')}); }}); bin.ownFolder=chat.ownFolder;
 const there=path=>access(path).then(()=>true,()=>false), folder=id=>join(chat.home,id), project=join(home,'project');
 await mkdir(join(chat.home,'.dsh-media')); await mkdir(project); await writeFile(join(project,'keep.txt'),'project');
 for (const [id,cwd] of [['chat-a',chat.home],['chat-b',chat.home],['work-a',project]]) {
   const made=await ctx.agents.create({sessionId:id,meta:{cwd}}); await ctx.sessions.flush(made.agent.session);
   if (cwd!==chat.home) continue;
   await mkdir(join(folder(id),'sub'),{recursive:true}); await writeFile(join(folder(id),'table.csv'),'a,b',{mode:0o400}); await symlink(project,join(folder(id),'linked'));
 }
 await bin.delete('chat-a'); await bin.delete('work-a');
 assert(await there(join(folder('chat-a'),'table.csv')),'a deleted chat keeps its files');
 await bin.restore('chat-a'); assert(await there(join(folder('chat-a'),'table.csv')),'and has them after recovery');
 await bin.delete('chat-a'); now+=30*86_400_000-1; await bin.sweep(); assert(await there(folder('chat-a')),'up to the deadline');
 if (process.getuid?.()!==0) {
   await chmod(join(folder('chat-a'),'sub'),0o500); await writeFile(join(folder('chat-a'),'x'),''); await chmod(folder('chat-a'),0o500); now+=1; await bin.sweep();
   const [stuck]=(await bin.list()).filter(item=>item.sessionId==='chat-a'); assert.match(stuck.error,/EACCES|EPERM/); assert.equal(await ctx.sessionPersistence.stat('chat-a'),undefined,'files that cannot be removed never keep the conversation');
   await chmod(folder('chat-a'),0o700); await chmod(join(folder('chat-a'),'sub'),0o700);
 } else now+=1;
 await bin.sweep();
 assert(!await there(folder('chat-a')),'removed with the chat'); assert(!(await bin.list()).some(item=>['chat-a','work-a'].includes(item.sessionId)));
 assert.deepEqual((await readdir(chat.home)).sort(),['.dsh-media','AGENTS.md','chat-b'],'other chats and shared files stay');
 assert(await there(join(project,'keep.txt')),'project files stay, linked or the folder of a deleted Work conversation');
 assert.deepEqual([{id:'x',cwd:project},{id:'s',cwd:chat.home,origin:'subagent'},{id:'.dsh-media',cwd:chat.home},{id:'..',cwd:chat.home},{id:'a/b',cwd:chat.home},{cwd:chat.home}].map(chat.ownFolder),Array(6).fill(undefined));
 await domain.close();
 console.log('PASS a chat keeps its own folder in the bin and takes it along when it expires (' + compression + ')');
 console.log('PASS native Cordis/AgentRegistry/SessionStore/JSONL/Workspace/SQLite delete, recover and purge (' + compression + ')');
 console.log('PASS native workspace/session-activity refusal and workspace/session-stop on delete (' + compression + ')');
} finally { await bin?.close(); for (const f of fibers.reverse()) await f.dispose(); await rm(home,{recursive:true,force:true}); }
}
