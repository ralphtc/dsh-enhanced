import test from "node:test";
import assert from "node:assert/strict";
import { discover, annotateDiscovery, suggestions } from "../lib/discovery.js";
import { inspectBytes, deliveryReport, registerDeliverables } from "../lib/deliverable-checks.js";
import { bindUiPreferences } from "../lib/ui-preferences.js";
import { deflateRawSync } from "node:zlib";

const manifest=JSON.stringify({packageManager:"pnpm@9",scripts:{test:"runner --private",build:"real",lint:"echo placeholder","test;command":"bad"}});
test("on/off fixture: only observed declarations become candidates, never a pass",()=>{
	for(const discovery of [false,true]) {
		const item={path:"Q:\\project\\package.json",action:"edited",seen:2};
		annotateDiscovery({kind:"edit",revisions:[item]},{path:item.path,after:manifest},{discovery});
		const nested={path:"Q:\\project\\lib\\go.mod",project:discover("go.mod","module example"),seen:4};
		const s={revisions:new Map([[item.path,item],[nested.path,nested]]),files:["Q:\\project\\main.ts"],unknownSince:-1};
		const text=suggestions(s).join(" ");
		assert.equal(text.includes("pnpm run test"),discovery);
		assert.doesNotMatch(text,/go test|--private|placeholder|test;command|passed/);
		s.files=["Q:\\project\\lib\\main.go"];
		assert.match(suggestions(s).join(" "),/go test/);
		assert.doesNotMatch(suggestions(s).join(" "),/pnpm/);
		s.unconfirmed=new Set([nested.path]);
		assert.deepEqual(suggestions(s),[]);
		s.unconfirmed.add(item.path);
		assert.deepEqual(suggestions(s,true),[]);
	}
});
test("bounded discovery across ecosystems",()=>{
	for(const [name,text,expected] of [
		["Cargo.toml","[package]","cargo check"],["pyproject.toml","[tool.pytest.ini_options]","pytest"],
		["Makefile","test:\n\tbad","make test"],["pom.xml","<project>","mvn test"],
		["composer.json",'{"scripts":{"check":"php verify"}}',"composer run check"]
	]) assert.ok(discover(name,text).checks.includes(expected));
	for(const value of ["{","x".repeat(140000)]) assert.equal(discover("package.json",value),undefined);
	const item={action:"inspected",path:"package.json",partial:true};
	annotateDiscovery({revisions:[item]},{path:item.path,lines:[{number:1,text:manifest}],totalLines:1,offset:1},{discovery:true});
	assert.equal(item.project,undefined);
});
test("structured file checks distinguish limited inspection from semantic correctness",()=>{
	for (const [kind,text,match] of [
		["json","{",/parse error/],["json","[]",/Schema unchecked/],["csv",'a,b\n"one,\nline",2',/2 rows, 0/],
		["tsv","a\tb\n1",/1 differing/],["csv",'a,"b',/unclosed/],["pdf","%PDF-1.7",/missing/],
		["pdf","%PDF-1.7\n%%EOF",/rendering unchecked/],["xlsx","PK",/incomplete/],["docx","",/empty/]
	]) assert.match(inspectBytes(kind,Buffer.from(text)),match);
	for(let size=0;size<256;size++) assert.doesNotThrow(()=>inspectBytes("pptx",Buffer.alloc(size)));
});
test("sample a compressed worksheet and count cached errors without evaluating formulas",()=>{
	const local=[],central=[];let offset=0;
	for(const name of ["[Content_Types].xml","xl/workbook.xml","xl/worksheets/sheet1.xml"]) {
		const source=Buffer.from('<c t="e"><v>#REF!</v></c>'),data=deflateRawSync(source);
		const a=Buffer.alloc(30),b=Buffer.alloc(46);
		a.writeUInt32LE(0x04034b50);a.writeUInt16LE(name.length,26);
		b.writeUInt32LE(0x02014b50);b.writeUInt16LE(8,10);b.writeUInt32LE(offset,42);
		b.writeUInt16LE(name.length,28);b.writeUInt32LE(data.length,20);b.writeUInt32LE(source.length,24);
		local.push(a,Buffer.from(name),data);central.push(b,Buffer.from(name));offset+=30+name.length+data.length;
	}
	const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(3,10);
	end.writeUInt32LE(offset,16);end.writeUInt32LE(Buffer.concat(central).length,12);
	assert.match(inspectBytes("xlsx",Buffer.concat([...local,...central,end])),/1 cached error/);
});
test("delivery inspection can be disabled and never follows another execution host",async()=>{
	let hook;
	registerDeliverables({on:(k,fn)=>hook=fn});
	const release=bindUiPreferences({read:()=>({quality:{deliveryChecks:false}})});
	try {
		const initial={kind:"accept"};
		assert.equal(await hook({name:"present"},{},async()=>initial),initial);
		const remote={host:{id:"different"}};
		assert.equal(await deliveryReport({get:()=>undefined},remote,{},new AbortController().signal),undefined);
	} finally {release()}
});
