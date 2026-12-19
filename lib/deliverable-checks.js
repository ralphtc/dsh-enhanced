import { registerPackageCheck } from "./package-check.js";
import { archiveReview } from "./archive-review.js";
import { inflateRawSync } from "node:zlib";
import { relative, isAbsolute, sep } from "node:path";
import { observationScope } from "./artifacts.js";
import { qualityPreferences } from "./ui-preferences.js";

const limit=4*1024*1024;
const office={xlsx:"xl/workbook.xml",docx:"word/document.xml",pptx:"ppt/presentation.xml"};

// Inspect only bounded ZIP directories and small cached worksheet data.
// Never extract to disk, follow relationships, execute formulas or load macros.
function packageSummary(bytes,kind) {
	const e=bytes.lastIndexOf(Buffer.from("504b0506","hex"));
	if (e<0 || e+22>bytes.length) return "ZIP end marker missing or incomplete";
	const n=bytes.readUInt16LE(e+10);
	let pos=bytes.readUInt32LE(e+16);
	if (n>2048 || pos===0xffffffff || bytes.readUInt16LE(e+4)) return "large or multipart ZIP, unchecked";
	if (pos+bytes.readUInt32LE(e+12)!==e) return "unexpected ZIP directory bounds";
	const names=new Set();
	let errors=0,remaining=1024*1024,sheets=0,skipped=0;
	for(let i=0;i<n;i++) {
		if (pos+46>e || bytes.readUInt32LE(pos)!==0x02014b50) return "incomplete ZIP directory";
		const len=bytes.readUInt16LE(pos+28),offset=bytes.readUInt32LE(pos+42);
		const name=bytes.toString("utf8",pos+46,pos+46+len);
		names.add(name);
		if (offset+30>e || bytes.readUInt32LE(offset)!==0x04034b50) return "missing ZIP entry header";
		if (kind==="xlsx" && /^xl\/worksheets\/sheet\d+\.xml$/.test(name)) {
			const size=bytes.readUInt32LE(pos+24), compressed=bytes.readUInt32LE(pos+20);
			const method=bytes.readUInt16LE(pos+10);
			const start=offset+30+bytes.readUInt16LE(offset+26)+bytes.readUInt16LE(offset+28);
			if (++sheets>24 || size>remaining || !size || start+compressed>e || bytes[pos+8]&1 || ![0,8].includes(method)) skipped++;
			else {
				remaining-=size;
				const part=bytes.subarray(start,start+compressed);
				const xml=method===8?inflateRawSync(part,{maxOutputLength:size}):part;
				if (xml.length!==size) return "worksheet length mismatch";
				for (const _ of xml.toString().matchAll(/<c\b[^>]{0,512}\st=["']e["']/g)) errors++;
			}
		}
		pos+=46+len+bytes.readUInt16LE(pos+30)+bytes.readUInt16LE(pos+32);
	}
	if (pos!==e) return "unexpected ZIP entry count";
	if (office[kind] && (!names.has("[Content_Types].xml") || !names.has(office[kind]))) return "expected Office package parts missing";
	if (kind==="xlsx") return (sheets-skipped)+" sheets sampled, "+errors+" cached error cells, "+skipped+" skipped. No recalculation";
	if (kind==="pptx") return [...names].filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).length+" slide parts. Layout unchecked";
	return n+" ZIP entries, directory only";
}

function table(text,sep) {
	let quote=false, fields=1, count=0, width, uneven=0;
	for(let i=0;i<=text.length;i++) {
		const ch=text[i];
		if(ch==='"') {
			if(quote && text[i+1]==='"') i++;
			else quote=!quote;
		} else if (!quote && ch===sep) fields++;
		else if (!quote && (ch==="\n" || ch==="\r" || ch===undefined)) {
			if (i && !/[\n\r]/.test(text[i-1])) {
				width??=fields; count++; if (fields!==width) uneven++;
			}
			fields=1;
		}
	}
	return quote?"unclosed quote under standard delimiter rules":count+" rows, "+uneven+" differing widths under standard delimiter rules";
}

export function inspectBytes(kind,bytes) {
	if (!bytes.length) return "empty file";
	if (bytes.length>limit) return "over sample limit";
	if (kind==="pdf") {
		const header=bytes.subarray(0,1024).includes("%PDF-"), end=bytes.subarray(-1024).includes("%%EOF");
		return header && end?"PDF boundary markers found. Pages and rendering unchecked":"missing PDF header or end marker";
	}
	if (kind==="zip" || Object.hasOwn(office,kind)) {
		if (bytes.subarray(0,4).toString("hex")==="d0cf11e0") return "compound or encrypted package, unchecked";
		try { return packageSummary(bytes,kind); } catch { return "could not inspect ZIP structure"; }
	}
	let text;
	try { text=new TextDecoder("utf-8",{fatal:true}).decode(bytes); }
	catch { return "unsupported text encoding"; }
	if (!text.trim()) return "whitespace only";
	if (kind==="csv" || kind==="tsv") return table(text,kind==="csv"?",":"\t");
	if (kind==="json") {
		try { JSON.parse(text); return "JSON parses. Schema unchecked"; }
		catch { return "JSON parse error"; }
	}
	return "nonempty, content unchecked";
}

export async function deliveryReport(ctx,exec,value,signal,report={}) {
	const session=exec.agent?.session;
	const scope=observationScope(ctx,session);
	if (!scope || exec.host!==undefined || !Array.isArray(value?.files)) return;
	const fs=ctx.get("fs"),cwd=ctx.get("workingDirectory").get(session);
	const seq=session.seq;
	const lines=[];
	for (const [i,file] of value.files.slice(0,8).entries()) {
		const path=file?.path;
		let finding="unchecked", sensitive=false;
		if (signal.aborted || !path || !isAbsolute(path)) return;
		const rel=relative(cwd,path);
		if (!rel || rel===".." || rel.startsWith(".."+sep) || isAbsolute(rel)) continue;
		try {
			const target=await fs.resolve(path,{cwd,signal});
			if (fs.processPath(target)!==path) continue;
			const entry=await fs.lstat(path,{cwd},signal);
			if (!entry) { lines.push("#"+(i+1)+" no longer available"); continue; }
			if (entry.type!=="file") continue;
			const info=await fs.stat(target,signal);
			if (!info) finding="no longer available";
			else if(info.type==="file" && typeof info.version==="string" && Number.isSafeInteger(info.size)) {
				const kind=path.split(".").pop().toLowerCase();
				if (!info.size) finding="empty file";
				else if (qualityPreferences().archiveReview && ["zip","jar","war","epub","apk","whl","odt","ods","odp"].includes(kind)) {
					const summary=await archiveReview(info.size,async (offset,length)=>{
						signal.throwIfAborted();
						if (fs.readByteRange) return fs.readByteRange(target,{offset,length},signal);
						return (await fs.readBytes(target,signal,limit)).slice(offset,offset+length);
					});
					finding=summary.text;
					sensitive=summary.sensitive;
				} else if (["tar","gz","tgz","bz2","xz","rar","7z","zst"].includes(kind)) finding="archive format unchecked. Inspect entries before sharing.";
				else if (info.size>limit || !["json","csv","tsv","pdf","zip","docx","xlsx","pptx"].includes(kind)) finding=info.size+" bytes, content unchecked";
				else {
					const bytes=await fs.readBytes(target,signal,limit);
					if (!signal.aborted && bytes.length===info.size) finding=inspectBytes(kind,Buffer.from(bytes));
				}
				const fresh=await fs.resolve(path,{cwd,signal});
				if (target.targetKey!==fresh.targetKey || (await fs.stat(fresh,signal))?.version!==info.version) finding="changed during inspection, unchecked";
				else if(sensitive) report.block=true;
			}
		} catch { finding="inspection unavailable"; }
		if (signal.aborted || observationScope(ctx,session)!==scope || session.seq!==seq) return;
		lines.push("#"+(i+1)+" "+finding);
	}
	if (lines.length && !signal.aborted && observationScope(ctx,session)===scope && session.seq===seq) return "Presented file observations at delivery (limited structural checks only)\n"+lines.join("\n");
}

export function registerDeliverables(ctx) {
	registerPackageCheck(ctx);
	ctx.on("tools/post-execute",async (exec,result,next)=>{
		const decision=await next();
		if (exec.name!=="present" || exec.parent!==undefined || result.isError || decision?.kind!=="accept" ||
			Object.hasOwn(decision,"value") || Object.hasOwn(decision,"content") || !qualityPreferences().deliveryChecks) return decision;
		try {
			const timeout=AbortSignal.timeout(900);
			const signal=exec.signal?AbortSignal.any([exec.signal,timeout]):timeout;
			const report={};
			const text=await Promise.race([deliveryReport(ctx,exec,result.value,signal,report),
				new Promise(resolve=>signal.addEventListener("abort",()=>resolve(),{once:true}))]);
			if(text && !signal.aborted && report.block && qualityPreferences().archiveGuard)
				return {...decision,kind:"block",feedback:[{type:"text",text:"Presentation withheld. Review flagged archive entries and create a clean export. Leave originals intact. No files were changed.\n"+text}]};
			if (text && !signal.aborted) return {...decision,content:[...result.content,{type:"text",text}]};
		} catch { /* an unavailable optional check cannot block a delivery */ }
		return decision;
	});
}
