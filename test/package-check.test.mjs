import test from "node:test";
import assert from "node:assert/strict";
import {crc32, deflateRawSync} from "node:zlib";
import {checkPackage,verifyPackage} from "../lib/package-check.js";
import {archiveReview} from "../lib/archive-review.js";
import {bindUiPreferences} from "../lib/ui-preferences.js";

// Small deterministic ZIPs. Keep local headers and directory fields separately mutable.
function zip(...items) {
	const local=[],central=[];
	let offset=0;
	for(const [path,text="",method=0,attributes=0] of items) {
		const name=Buffer.from(path),bytes=Buffer.from(text);
		const packed=method===8?deflateRawSync(bytes):bytes;
		const a=Buffer.alloc(30),b=Buffer.alloc(46);
		a.writeUInt32LE(0x04034b50); a.writeUInt16LE(20,4); a.writeUInt16LE(0x800,6); a.writeUInt16LE(method,8);
		a.writeUInt32LE(crc32(bytes),14); a.writeUInt32LE(packed.length,18); a.writeUInt32LE(bytes.length,22); a.writeUInt16LE(name.length,26);
		b.writeUInt32LE(0x02014b50); a.copy(b,6,4,30);
		b.writeUInt32LE(attributes,38); b.writeUInt32LE(offset,42);
		local.push(a,name,packed);central.push(b,name);
		offset+=30+name.length+packed.length;
	}
	const end=Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50);end.writeUInt16LE(items.length,8);end.writeUInt16LE(items.length,10);
	end.writeUInt32LE(Buffer.concat(central).length,12);end.writeUInt32LE(offset,16);
	return Buffer.concat([...local,...central,end]);
}
const reader=b=>(offset,length)=>b.subarray(offset,offset+length);
const check=(b,required,signal)=>checkPackage(b.length,reader(b),required,signal);

test("required paths measure delivery separately from integrity, without leaking data",async()=>{
	const b=zip(["index.html","<html>"],["images/"],["images/snow-☃.png","hello",8],[".env","private"],["empty/"]);
	const text=await check(b,["index.html","images/","empty/","img/","images/snow-☃.png"]);
	assert.match(text,/3 files.*CRC-32 match.*Missing required paths #3, #4.*possible secrets/);
	assert.doesNotMatch(text,/private|snow|env|hello/);
	assert.match(await check(b,["images/"]),/All 1 required paths present/);
	assert.match(await check(b),/Required paths unspecified/);
	await assert.rejects(check(b,["../leak"]));
	await assert.rejects(check(b,Array(65).fill("a")));
});

test("local name drift, damaged payloads, truncated archives and excess inflation fail closed",async()=>{
	const b=zip(["a","text"],["b","x".repeat(180000),8]);
	for(const offset of [0,14,30,32,66]) {
		const copy=Buffer.from(b); copy[offset]^=1;
		const metadata=await archiveReview(copy.length,reader(copy));
		assert.match(metadata.text,/CRC unchecked/);
		assert.match(await check(copy),/checksum failed/);
	}
	assert.match(await check(b.subarray(0,-1)),/unchecked/);
	const altered=zip(["b","x".repeat(180000),8]);
	const dir=altered.readUInt32LE(altered.length-6);
	altered.writeUInt32LE(1,22);altered.writeUInt32LE(1,dir+24);
	assert.match(await check(altered),/checksum failed/);
	altered.writeUInt32LE(300*1024*1024,dir+24);
	assert.match(await check(altered),/expanded limit/);
});

test("unsafe, duplicate, conflicting, unsupported or missing files never pass",async()=>{
	for(const b of [zip(),zip(["folder/"]),zip(["../file"]),zip([".\\file"]),zip(["/abs"]),zip(["C:x"]),
		zip(["x"],["x"]),zip(["x"],["x/y"]),zip(["x","link",0,0xa0000000]),zip(["x","file",99])])
		assert.doesNotMatch(await check(b),/CRC-32 match/);
});

test("bounded streaming, explicit cancellation and disabled inspection",async()=>{
	const b=zip(["binary",Buffer.alloc(3*1024*1024+1)],["large",Buffer.alloc(5*1024*1024),8]);
	let maximum=0;
	assert.match(await checkPackage(b.length,(offset,length)=>{
		maximum=Math.max(maximum,length);return reader(b)(offset,length);
	}),/CRC-32 match/);
	assert.equal(maximum,1024*1024);
	assert.match(await checkPackage(300*1024*1024,()=>assert.fail()),/unchecked/);
	await assert.rejects(check(b,[],AbortSignal.abort()),{name:"AbortError"});
	const release=bindUiPreferences({read:()=>({quality:{archiveReview:false}})});
	try { await assert.rejects(verifyPackage({}, {}, {}),/disabled/); } finally {release()}
});

test("workspace changes discard results and foreign paths, hosts and aliases are refused",async()=>{
	const b=zip(["f","ok"]),session={id:"s"},exec={agent:{session}};
	let version=0;
	const services={workingDirectory:{get:()=>process.cwd(),host:()=>undefined},
		sandboxPolicy:{resolve:()=>({workspaceRoot:process.cwd(),mode:"read-only"})},
		fs:{resolve:async path=>({targetKey:path}),processPath:t=>t.targetKey,lstat:()=>({type:"file"}),
			stat:()=>({type:"file",version:String(version++),size:b.length}),
			readByteRange:(_,r)=>reader(b)(r.offset,r.length)}};
	const ctx={get:k=>services[k]},args={file_path:"one.zip"};
	assert.match(await verifyPackage(ctx,args,exec),/discarded/);
	await assert.rejects(verifyPackage(ctx,{file_path:"../file.zip"},exec),/workspace/);
	await assert.rejects(verifyPackage(ctx,args,{...exec,host:{}}),/local/);
	services.fs.processPath=()=>"elsewhere";
	await assert.rejects(verifyPackage(ctx,args,exec),/symlinks/);
});
