// Session-owned metadata only. DSH retains the actual bytes. Never take a
// path from a model argument, transcript text or a remote execution host.
import { createHash } from "node:crypto";
import { freezeMessage } from "@deepseek-ai/dsh-llm";
import { qualityPreferences } from "./ui-preferences.js";

const digest=text=>createHash("sha256").update(text).digest("hex");
const native=new WeakMap();
const shells=new Set(["bash","pwsh","powershell"]);
const pages=new Set(["job_output","terminal_read","terminal_send"]);
const maxBytes=4*1024*1024;

function local(ctx,session) {
	const wd=ctx.get?.("workingDirectory");
	if (typeof wd?.host==="function" && !wd.host(session)) return wd.get(session);
}

async function stamp(ctx,session,file,signal) {
	const cwd=local(ctx,session), fs=cwd && ctx.get("fs");
	if (!fs || !file) return;
	const target=await fs.resolve(file,{cwd,signal});
	if (fs.processPath(target)!==file || !target.targetKey) return;
	const info=await fs.stat(target,signal);
	if (info?.type!=="file" || !info.version || !Number.isSafeInteger(info.size) || info.size>maxBytes) return;
	return {fs,target,id:digest(JSON.stringify([cwd,target.targetKey,info.version,info.size]))};
}

export function observeOutput(ctx,exec,result,scope) {
	const session=exec.agent?.session, tool=exec.name;
	if (!session || !scope || !exec.callId || exec.parent!==undefined || result.isError ||
		!qualityPreferences().outputRecovery || !(shells.has(tool)||pages.has(tool))) return;
	const value=result.value, part=result.content?.[0];
	if (!value || part?.type!=="text" || result.content.length!==1) return;
	if (part.text.length>1_000_000) return;
	const entry={scope,tool,hash:digest(part.text),streams:{},status:"partial"};
	if (shells.has(tool)) {
		if (value.kind!=="foreground" || value.aborted || value.timedOut || value.stopped ||
			value.signal || value.sandbox?.denied || value.sandbox?.runnerFailed) return;
		entry.exit=value.exitCode;
		if (value.stdout?.truncated===false && value.stderr?.truncated===false &&
			(!value.stdout.text || part.text.includes(value.stdout.text)) &&
			(!value.stderr.text || part.text.includes(value.stderr.text))) entry.status="complete";
		// Only follow a typed local spill that the host itself advertised.
		for (const stream of ["stdout","stderr"]) {
			const data=value[stream], file=data?.spillPath;
			if (exec.host!==undefined || !data?.truncated || typeof file!=="string" || !file ||
				!part.text.includes(file) || !data.text || !part.text.includes(data.text)) continue;
			const suffix=data.text.slice(-512);
			entry.streams[stream]={file,suffix:digest(suffix),length:suffix.length,
				version:stamp(ctx,session,file,exec.signal).then(x=>x?.id,()=>undefined)};
		}
	}
	let map=native.get(session);
	if (!map) native.set(session,map=new Map());
	map.set(exec.callId,entry);
	if (map.size>128) map.delete(map.keys().next().value);
}

export function nativeItem(session,scope,call,text) {
	if (!pages.has(call.name) && !shells.has(call.name)) return;
	const entry=native.get(session)?.get(call.id);
	if (entry && entry.scope===scope && entry.tool===call.name && entry.hash===digest(text)) {
		native.get(session).delete(call.id);
		return entry;
	}
	// A restored result still has projected text, but no live file identity.
	return {status:pages.has(call.name) || /\[output truncated|\[unchanged /.test(text)?"partial":"unknown",streams:{}};
}

export async function readSpill(ctx,session,entry,stream,signal) {
	const source=entry?.streams?.[stream];
	if (!source?.version) return;
	const version=await source.version;
	if (!version) return;
	const current=await stamp(ctx,session,source.file,signal);
	if (current?.id!==version) return;
	const bytes=await current.fs.readBytes(current.target,signal,maxBytes);
	const after=await stamp(ctx,session,source.file,signal);
	if (after?.id!==version) return;
	const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
	if (digest(text.slice(-source.length))===source.suffix) return text;
}

// No inference or assumed model size. Missing or mismatched telemetry leaves
// native output untouched. Use stable projections to avoid changing the prefix.
export function previewBudget(session,meter) {
	const header=session.requestHeader?.(), config=header?.config, info=session.requestContext?.();
	if (!config || !info || info.provider!==config.provider || info.model!==config.model) return;
	const room=info.contextWindow-(config.maxTokens??0);
	if (!Number.isSafeInteger(room) || room<=0) return;
	const cost=meter.measure(session,header)?.totalTokens;
	if (!Number.isSafeInteger(cost) || cost<0) return;
	const ratio=cost/room;
	return ratio>=.9?2400:ratio>=.75?4800:ratio>=.55?9000:undefined;
}

export function preview(text,item,budget) {
	if (!budget || text.length<budget*1.5) return;
	const width=Math.floor(budget/4);
	const parts=[text.slice(0,width)];
	if (Number.isInteger(item.native?.exit)) parts.unshift("Exit code "+item.native.exit);
	const pattern=/\b(?:error|failed|failure|fatal|panic|exception|traceback|assertionerror)\b/ig;
	const seen=new Set();
	let end=width;
	// Heuristic highlights only. Retain both edges including exit markers.
	for (const match of text.matchAll(pattern)) {
		if (match.index<end || match.index>=text.length-width) continue;
		const label=text.slice(match.index,match.index+60).toLowerCase().replace(/\d+/g,"#");
		if (seen.has(label)) continue;
		seen.add(label);
		const start=Math.max(end,match.index-80);
		end=Math.min(text.length-width,match.index+Math.floor(budget/10));
		parts.push("[…] "+text.slice(start,end));
		if (seen.size===3) break;
	}
	parts.push("[... tool result middle pruned ...]",text.slice(-width));
	const notice="[Partial preview of "+item.length+" characters. Original result: "+item.completeness+
		". Use recall_result with handle "+item.handle+" for exact text. Omitted lines may contain other failures.]";
	return [notice,...parts].join("\n").toWellFormed();
}

export function projectOutputs(session,state,meter) {
	if (state.busy || !meter?.estimateMessage || !session.append || !session.surface?.nodes || session.seq!==state.next) return;
	const candidates=[];
	for (const seq of session.surface.nodes.slice(-32)) {
		const item=state.items.get(seq);
		if (!item?.native || item.removed || item.considered || item.length<3600) continue;
		item.considered=true;
		if (item.completeness!=="complete" || !shells.has(item.tool)) continue;
		candidates.push([seq,item]);
	}
	if (!candidates.length) return;
	const budget=previewBudget(session,meter);
	if (!budget) return;
	for (const [seq,item] of candidates) {
		const event=session.eventAt(seq), original=session.deriveEventMessage(event);
		if (event.type!=="tool/result" || event.surfaceOp!=="append" || original?.content.length!==1 ||
			original.content[0].type!=="text" || digest(original.content[0].text)!==item.native.hash) continue;
		const text=preview(original.content[0].text,item,budget);
		if (!text) continue;
		const message=freezeMessage({...original,content:[{type:"text",text}]});
		session.append("compaction/prune",{shadowedRange:{start:seq,end:seq},shadowedSeqs:[seq],
			shadowedTokenCount:meter.estimateMessage(original)});
		session.append("tool/result",{...event.data,message},{surfaceOp:{op:"replace",startSeq:seq,endSeq:seq},sourceEventSeqs:[seq]});
	}
}
