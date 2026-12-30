// Native storage and signed-browser auth, with disposable state only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Context} from '@deepseek-ai/cordis';
import Storage from '@deepseek-ai/dsh-storage';
import * as StorageJson from '@deepseek-ai/dsh-storage-json';
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain';
import {uiPreferencesPlugin,bindUiPreferences,saveUiPreferences,uiPreferenceSnapshot,registerUiPreferences} from '../lib/ui-preferences.js';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-enhanced-ui-'));
try{
 let changed=0;
 for(const[index,expected]of [[0,false],[1,true]]){
  const ctx=new Context(),fibers=[];
  try{for(const[plugin,config]of [[Storage],[StorageJson,{root:path.join(root,'storage')}],[StorageDomain,{backend:'json'}],[uiPreferencesPlugin]]){const fiber=ctx.plugin(plugin,config);fibers.push(fiber);await fiber.await();}assert.equal(uiPreferenceSnapshot().hideDeepseekLogin,expected);if(!index) {
   const {quality,images,features}=uiPreferenceSnapshot();
   assert.equal(features.answeredNote,"profile");
   const work=uiPreferenceSnapshot().agentWorkDefaults;
   assert.ok(Object.entries(features).every(([k,v])=>k==="answeredNote" || (k in work ? v===work[k] : v===true)));
   for (const key of ["completionSound","turnUndo","projectChecks","editHints","reviewCommand"]) assert.equal(work[key],true);
   assert.equal(work.completionWhen,"background","no sound while DSH is in front");
   await saveUiPreferences({features:{...work,undoDays:30,reviewInstructions:"Focus on tests"}});
   for (const value of [{undoDays:2},{undoStorage:"2"},{checkWhen:"never"},{completionTone:"horn"},{reviewInstructions:"x".repeat(1001)}]) await assert.rejects(saveUiPreferences({features:value}),error=>error.status===400);
   await Promise.all([saveUiPreferences({features:{chatSidebar:false}}),saveUiPreferences({features:{read_pdf:false,answeredNote:"facts"}})]);
   for (const value of [{features:{}},{features:{read_pdf:1}},{features:{unknown:true}},{features:{answeredNote:"yes"}},{features:{read_pdf:false},hideDeepseekLogin:false}])
    await assert.rejects(saveUiPreferences(value),error=>error.status===400);
   assert.equal(images.batchReuse,false);assert.equal(images.cachePreview,false);
   await saveUiPreferences({hideDeepseekLogin:false,images:{...images,cachePreview:true,batchReuse:true}});
   await assert.rejects(saveUiPreferences({hideDeepseekLogin:true,quality:{...quality,customChecks:"invalid;tool"}}),error=>error.status===400);
   await saveUiPreferences({hideDeepseekLogin:true,quality:{...quality,sensitivity:"patient",idleSeconds:10,repeatFailures:false,verificationView:false,retryReads:false,readChanges:false,integrity:false,artifacts:false,differential:false,customChecks:"validator,api.verify"}});
  } else {
   assert.equal(uiPreferenceSnapshot().images.batchReuse,true);assert.equal(uiPreferenceSnapshot().images.cachePreview,true);
   const saved=uiPreferenceSnapshot().quality;
   for(const gone of ['keepLinked','coverage','outputRecovery','adaptiveOutput']) assert.ok(!(gone in saved));
   assert.ok(!('tile' in uiPreferenceSnapshot().images));assert.ok(!('inspect_images' in uiPreferenceSnapshot().features));
   const f=uiPreferenceSnapshot().features;
   assert.equal(f.answeredNote,"facts");
   assert.equal(f.undoDays,30);assert.equal(f.reviewInstructions,"Focus on tests");
   const files=fs.readdirSync(path.join(root,'storage'),{recursive:true}).filter(name=>String(name).endsWith('.json')).map(name=>[String(name),fs.readFileSync(path.join(root,'storage',String(name)),'utf8')]);
   assert.ok(files.find(([name])=>name.includes('dsh_enhanced_agent_work'))[1].includes('undoDays'));
   assert.ok(!/undoDays|turnUndo|completion/.test(files.find(([name])=>name.includes('dsh_enhanced_features'))[1]),'an earlier version can still read its own record');
   assert.equal(f.read_pdf,false);
   assert.equal(f.chatSidebar,false);
   assert.equal(f.inlineImages,true);
   assert.equal(saved.sensitivity,"patient");assert.equal(saved.idleSeconds,10);assert.equal(saved.repeatFailures,false);
   assert.equal(saved.customChecks,"validator,api.verify");
   for(const key of ["verificationView","retryReads","integrity","artifacts","differential","readChanges"]) assert.equal(saved[key],false);
  }
  }
  finally{for(const fiber of fibers.reverse())await fiber.dispose();}
  assert(!uiPreferenceSnapshot().available);
  // Records from earlier versions hold settings of features that are gone. They must load and keep everything else.
  if(!index) for(const name of fs.readdirSync(path.join(root,'storage'),{recursive:true}).map(String)) {
   const file=path.join(root,'storage',name);
   if(!/dsh_enhanced_(ui|features)[^/]*\.json$/.test(name)) continue;
   const record=JSON.parse(fs.readFileSync(file,'utf8'));
   if(name.includes('features')) Object.assign(record.global,{inspect_images:false,verify_package:true,recall_result:false});
   else {
    assert.equal(record.global.images.tile,448,'an earlier version can still read the image settings');
    record.global.videoDataSaver='on';record.global.images.tile=512;Object.assign(record.global.quality,{keepLinked:false,coverage:true,outputRecovery:false,adaptiveOutput:true});
   }
   fs.writeFileSync(file,JSON.stringify(record));changed++;
  }
 }
 assert.equal(changed,2);
 console.log('PASS UI preference defaults visible and persists through real native-storage disposal/reopen independently of compaction');
 for(const value of [null,{},[],{hideDeepseekLogin:'true'},{hideDeepseekLogin:true,enabled:false}])await assert.rejects(saveUiPreferences(value),error=>error.status===400);
 let stored={hideDeepseekLogin:false},fail=false;
 const release=bindUiPreferences({read:()=>stored,async write(next){if(fail)throw new Error('fixture write failure');stored=next;}});
 try{
  await Promise.all([saveUiPreferences({hideDeepseekLogin:true}),saveUiPreferences({hideDeepseekLogin:false})]);assert(!stored.hideDeepseekLogin);
  const quality={tasks:true,evidence:false,restore:true,reminders:false};
  await saveUiPreferences({hideDeepseekLogin:false,quality});
  await saveUiPreferences({hideDeepseekLogin:false});
  for (const invalid of [{idleSeconds:0},{idleSeconds:60},{sensitivity:"wrong"},{protectActivity:0}])
   await assert.rejects(saveUiPreferences({hideDeepseekLogin:false,quality:{...quality,...invalid}}),e=>e.status===400);
  assert.deepEqual(uiPreferenceSnapshot().quality,{adaptiveRestore:true,archiveReview:true,archiveGuard:true,completionReview:true,discovery:true,deliveryChecks:true,recoveryHints:true,progressGuard:true,repeatFailures:true,excludePolling:true,sensitivity:"balanced",protectActivity:true,deferRestart:true,idleSeconds:5,verificationView:true,retryReads:true,readChanges:true,artifacts:true,integrity:true,differential:true,...quality});
  await assert.rejects(saveUiPreferences({hideDeepseekLogin:true,quality:{...quality,tasks:1}}),error=>error.status===400);
  fail=true;await assert.rejects(saveUiPreferences({hideDeepseekLogin:true}));assert(!uiPreferenceSnapshot().hideDeepseekLogin);fail=false;
  const response=()=>({status:0,headers:{},body:'',writeHead(status,headers={}){this.status=status;this.headers=headers;},end(body){this.body=body;}});let handler,route;
  registerUiPreferences({plugin(){},effect:fn=>fn(),webServer:{register:row=>{route=row;handler=row.handler;}}},{sendJson:(res,status,value)=>{res.writeHead(status);res.end(JSON.stringify(value));},readBody:async(req,res,max)=>{if(Buffer.byteLength(req.body)>max){res.writeHead(413);res.end('{}');return null;}return Buffer.from(req.body);}});
  // DSH checks the signed browser session before the handler runs (process-auth-native sends real requests through it).
  assert.equal(route.auth,'required');assert.equal(route.path,'/dsh-enhanced/ui-preferences');
  const host='127.0.0.1:3080',call=async(headers={},body,method=body===undefined?'GET':'POST')=>{const res=response();await handler({method,url:'/dsh-enhanced/ui-preferences',headers:{host,'x-dsh-enhanced':'1',...headers},body:JSON.stringify(body)},res);return res;};
  assert.equal((await call({'sec-fetch-site':'cross-site'})).status,403);assert.equal((await call({'x-dsh-enhanced':''})).status,403);assert.equal((await call({},undefined,'DELETE')).status,405);
  assert.equal((await call({},{hideDeepseekLogin:true})).status,415);assert.equal((await call({'content-type':'application/json'},{hideDeepseekLogin:'true'})).status,400);assert.equal((await call({'content-type':'application/json'},{hideDeepseekLogin:true,other:true})).status,400);assert.notEqual((await call({'content-type':'application/json'},{features:{reviewInstructions:'审'.repeat(1000)}})).status,413);assert.equal((await call({'content-type':'application/json'},{text:'x'.repeat(8300)})).status,413);
  assert.equal((await call({'content-type':'application/json'},{hideDeepseekLogin:true})).status,200);assert(stored.hideDeepseekLogin);assert(JSON.parse((await call()).body).settings.hideDeepseekLogin);
 }finally{release();}
 await assert.rejects(saveUiPreferences({hideDeepseekLogin:true}),error=>error.status===503);
 console.log('PASS strict validation, serialized writes, failed-write rollback, route sign-in required, CSRF header/site protection, body limit and unavailable-store handling');
}finally{fs.rmSync(root,{recursive:true,force:true});}
