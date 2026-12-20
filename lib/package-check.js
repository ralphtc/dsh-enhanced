// Read-only clean extraction. Stream each member into a checksum sink. No files,
// processes or paths derived from archive data are passed to the host.
import { defineTool } from "@deepseek-ai/dsh-tools";
import { createInflateRaw, crc32 } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { archiveReview } from "./archive-review.js";
import { observationScope } from "./artifacts.js";
import { qualityPreferences, registerFeatureTool } from "./ui-preferences.js";

const chunk = 1024 * 1024, budget = 256 * chunk;
const clean = name => name && name.length <= 1024 && !/[\\\x00-\x1f]/.test(name) &&
	!name.replace(/\/$/,"").split("/").some(part => !part || part==="." || part==="..") && !/^[a-z]:/i.test(name);

async function checkMember(record, end, read, signal) {
	const {start,name,packed,size,flags,method,crc}=record;
	const header=Buffer.from(await read(start,30+name.length));
	if (header.length!==30+name.length || header.readUInt32LE()!==0x04034b50 ||
		header.readUInt16LE(6)!==flags || header.readUInt16LE(8)!==method ||
		header.readUInt16LE(26)!==name.length || !header.subarray(30).equals(name) ||
		(!(flags&8) && (header.readUInt32LE(14)!==crc || header.readUInt32LE(18)!==packed || header.readUInt32LE(22)!==size))) return false;
	const offset=start+header.length+header.readUInt16LE(28);
	if (offset+packed>end || (method===0 && packed!==size)) return false;
	async function* content() {
		for(let pos=0;pos<packed;pos+=chunk) {
			signal.throwIfAborted();
			const length=Math.min(chunk,packed-pos);
			const bytes=await read(offset+pos,length);
			if(bytes.length!==length) throw Error("short read");
			yield bytes;
		}
	}
	let total=0, sum=0;
	const stream=method===8 ? createInflateRaw() : null;
	const sink=async parts=>{
		for await(const part of parts) {
			total+=part.length;
			if(total>size) throw Error("size mismatch");
			sum=crc32(part,sum);
		}
	};
	if(stream) await pipeline(content(),stream,sink,{signal});
	else await sink(content());
	return total===size && sum===crc && (!stream || stream.bytesWritten===packed);
}

export async function checkPackage(size,read,required=[],signal=AbortSignal.timeout(30000)) {
	signal.throwIfAborted();
	if(!Array.isArray(required) || required.length>64 || required.some(p=>typeof p!=="string" || !clean(p)))
		throw Error("Use up to 64 exact relative ZIP paths. End folder prefixes with /.");
	if(size>budget) return "ZIP unchecked (256 MiB archive limit).";
	const entries=[];
	const dir=await archiveReview(size,read,r=>entries.push(r));
	if(dir.offset===undefined) return dir.text;
	const findings=dir.review ? " Review before sharing: "+dir.review+"." : "";
	if(!entries.length) return "Empty ZIP. No files delivered.";
	if(entries.length>4096 || entries.reduce((n,r)=>n+r.size,0)>budget)
		return "ZIP extraction unchecked (4096 entries or 256 MiB expanded limit)."+findings;
	const files=new Set(),names=new Set();
	const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
	entries.sort((a,b)=>a.start-b.start);
	for (const r of entries) {
		let path;
		try { path=decoder.decode(r.name); } catch { return "ZIP unchecked (unsupported filename encoding)."+findings; }
		const type=r.attributes>>>28, folder=path.endsWith("/");
		if(!clean(path) || path.split("/").length>64 || names.has(path) ||
			(type && type!==(folder?4:8)) || (folder && r.size) || r.disk || (r.flags & ~0x80e) ||
			![0,8].includes(r.method)) return "ZIP extraction unchecked (ambiguous, unsafe or unsupported entry)."+findings;
		names.add(path);
		if(!folder) files.add(path);
	}
	if(!files.size) return "ZIP contains no files."+findings;
	for(const name of names) {
		for(let at=name.indexOf("/");at>=0;at=name.indexOf("/",at+1)) {
			if(files.has(name.slice(0,at))) return "ZIP contains conflicting paths."+findings;
		}
	}
	const paths=[...files];
	const missing=required.flatMap((p,i)=>(p.endsWith("/") ? paths.some(f=>f.startsWith(p)) : files.has(p)) ? [] : [i+1]);
	const scope=required.length ? (missing.length ? " Missing required paths #"+missing.join(", #")+"." : " All "+required.length+" required paths present.") : " Required paths unspecified.";
	for(const [i,entry] of entries.entries()) {
		signal.throwIfAborted();
		try {
			if(await checkMember(entry,entries[i+1]?.start ?? dir.offset,read,signal)) continue;
		} catch { signal.throwIfAborted(); }
		return "ZIP extraction or checksum failed at entry #"+(i+1)+"."+scope+findings;
	}
	return "Extracted "+files.size+" files in memory. Sizes and CRC-32 match."+scope+findings+" Runtime and content quality unchecked.";
}

export async function verifyPackage(ctx,{file_path,required},exec) {
	const {deliveryChecks,archiveReview:enabled}=qualityPreferences();
	if(!deliveryChecks || !enabled) throw Error("Delivery or ZIP checks disabled.");
	const session=exec.agent?.session, scope=observationScope(ctx,session);
	if(!scope || exec.host!==undefined) throw Error("Requires a local session workspace.");
	const cwd=ctx.get("workingDirectory").get(session), fs=ctx.get("fs");
	const path=resolve(cwd,file_path), rel=relative(cwd,path);
	if(!rel || rel===".." || rel.startsWith(".."+sep) || isAbsolute(rel)) throw Error("Select a ZIP within this workspace.");
	const timeout=AbortSignal.timeout(30000);
	const signal=exec.signal ? AbortSignal.any([exec.signal,timeout]) : timeout;
	const target=await fs.resolve(path,{cwd,signal});
	if(fs.processPath(target)!==path || (await fs.lstat(path,{cwd},signal))?.type!=="file")
		throw Error("Select a regular workspace file without symlinks.");
	const info=await fs.stat(target,signal);
	if(info?.type!=="file" || typeof info.version!=="string" || !fs.readByteRange) throw Error("Versioned range reads unavailable.");
	const report=await checkPackage(info.size,(offset,length)=>fs.readByteRange(target,{offset,length},signal),required,signal);
	const fresh=await fs.resolve(path,{cwd,signal});
	if(target.targetKey!==fresh.targetKey || (await fs.stat(fresh,signal))?.version!==info.version ||
		observationScope(ctx,session)!==scope) return "File or workspace changed during verification. Results discarded.";
	return report;
}

export function registerPackageCheck(ctx) {
	registerFeatureTool(ctx, defineTool({
		name:"verify_package", description:"Test a workspace ZIP in memory against CRCs and optional required paths. No execution or disk extraction.",
		parameters:{file_path:{type:"string",required:true},
			required:{type:"array",items:{type:"string"},description:"Exact member paths or nonempty folder prefixes ending in /, up to 64."}},
		output:{schema:{type:"string"},render:(_,text)=>[{type:"text",text}]},
		timeoutMs:35000, execute:(args,exec)=>verifyPackage(ctx,args,exec)
	}));
}
