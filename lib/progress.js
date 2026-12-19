import { createHash } from "node:crypto";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { failureOutcome, guidance } from "./outcomes.js";
import { qualityPreferences } from "./ui-preferences.js";

// This window is per-agent, transient and digest-only. Insufficient evidence,
// opaque results, and large/deep values break the chain rather than sampling.
function fingerprint(value) {
	let budget=16384, nodes=512;
	function visit(v,depth) {
		if (--nodes<0 || depth>10) throw RangeError();
		if (v && typeof v==="object") {
			if (Array.isArray(v)) {
				if (v.length>nodes) throw RangeError();
				return v.map(item=>visit(item,depth+1));
			}
			const keys=[];
			for (const k in v) if (Object.hasOwn(v,k)) {
				if ((budget-=k.length)<0 || keys.length>=nodes) throw RangeError();
				keys.push(k);
			}
			return Object.fromEntries(keys.sort().map(k=>[k,visit(v[k],depth+1)]));
		}
		if (typeof v==="string" && (budget-=v.length)<0) throw RangeError();
		return v;
	}
	return createHash("sha256").update(JSON.stringify(visit(value,0))).digest("hex");
}

const polling=/(?:^|[.:/_-])(?:wait|watch|poll|monitor|status|job_output|ask_user_question)(?:$|[.:/_-])/i;
const cursors=["offset","page","cursor","pageToken","continuationToken","startIndex","since","after"];
const resetEvents=new Set(["turn/start","working-directory/change","workspace-root/change","permission/preset",
	"execution-host/change","tool-exec-host/change","sandbox/mode","approval/policy","goal/change","compaction/start"]);

function sample(exec,result,prefs) {
	const args=exec.arguments, value=result.value;
	if (exec.signal?.aborted || args?.run_in_background || result.concludesTurn ||
		result.additionalContexts?.some(m=>m.source?.kind==="repeat-tool-reminder")) return;
	if (prefs.excludePolling!==false && (polling.test(exec.name) || args?.wait || args?.poll ||
		cursors.some(k=>args?.[k]!=null) || value?.nextCursor!=null || value?.hasMore ||
		["pending","running","queued","in_progress","waiting"].includes(value?.status))) return;
	const key=fingerprint([exec.name,exec.host?.id,args]);
	if (result.isError) {
		const error=result.error?.info ?? result.error;
		const status=failureOutcome(error);
		if (status==="cancelled" || prefs.repeatFailures===false) return;
		return {key,status,state:fingerprint([exec.name,exec.host?.id,error?.code,error?.name,result.error?.message])};
	}
	// An acknowledgement alone says nothing about the resulting state.
	if (value==null || value===true || value===false || value==="" ||
		(typeof value==="object" && (Array.isArray(value) ? !value.length :
			(value.ok || value.success || value.status==="ok") && Object.keys(value).length===1)) ||
		value?.changed===true || value?.progress===true) return;
	return {key,state:fingerprint([value,result.content])};
}

export class ProgressWindow {
	history=[];
	cooldown=0;
	observe(exec,result,prefs) {
		if (exec.parent!==undefined) return;
		let item;
		try { if (prefs.progressGuard!==false) item=sample(exec,result,prefs); } catch { /* unsafe to compare */ }
		if (!item) { this.history=[]; return; }
		const h=this.history;
		h.push(item);
		if (h.length>16) h.shift();
		if (this.cooldown>0) { this.cooldown--; return; }
		const repeats=prefs.sensitivity==="early" ? 2 : prefs.sensitivity==="patient" ? 4 : 3;
		// Native DSH owns consecutive identical calls. Look only for varying
		// calls with the same failure or a complete repeating sequence.
		if (item.status && h.length>=repeats && h.slice(-repeats).every(v=>v.status===item.status && v.state===item.state)
			&& h.at(-2).key!==item.key) {
			this.cooldown=12;
			return "Different calls returned the same error. "+(prefs.recoveryHints!==false && guidance[item.status] || "Check prerequisites and the current state before trying again.");
		}
		for (let period=2;period<=4 && period*repeats<=h.length;period++) {
			const cycle=h.slice(-period*repeats);
			if (new Set(cycle.map(v=>v.key)).size<2 || cycle.some((v,i)=>i>0 && v.key===cycle[i-1].key)) continue;
			if (cycle.every((v,i)=>i<period || (v.key===cycle[i-period].key && v.state===cycle[i-period].state && v.status===cycle[i-period].status))) {
				this.cooldown=12;
				return "A sequence of calls returned unchanged results. Check for progress before repeating it. Continue if the repetition is intentional.";
			}
		}
	}
}

export function registerProgress(ctx) {
	const windows=new WeakMap();
	ctx.on("session/event",(session,event)=>{
		if (resetEvents.has(event.type) || (event.type==="user/message" && event.data.source?.kind==="user")) windows.delete(session);
	});
	ctx.on("tools/result",(exec,result)=>{
		const session=exec.agent?.session;
		if (!session || exec.parent!==undefined) return;
		let state=windows.get(session);
		if (!state) windows.set(session,state=new ProgressWindow());
		// Later evidence in the same batch supersedes earlier cycle advice.
		const prefs=qualityPreferences();
		state.notice=state.observe(exec,result,prefs);
		if (prefs.recoveryHints && result.isError && !state.warned) {
			const status=failureOutcome(result.error?.info ?? result.error);
			if (status==="uncertain" || status==="timed out") state.uncertain=true;
		}
	});
	ctx.on("agent/pre-step",async ({agent,messages},next)=>{
		const decision=await next();
		const session=agent.session;
		if (messages.some(m=>m.source?.kind==="user")) windows.delete(session);
		const state=windows.get(session);
		if (!state?.notice && !state?.uncertain) return decision;
		const prefs=qualityPreferences();
		const uncertain=state.uncertain && prefs.recoveryHints;
		const text=uncertain ? "A tool outcome is uncertain. Verify the current state before repeating an action that could have side effects." :
			prefs.progressGuard && state.notice;
		state.notice=undefined;
		state.uncertain=false;
		if (!text || decision.kind==="reject" ||
			decision.messages.some(m=>["repeat-tool-reminder","dsh-enhanced-progress"].includes(m.source?.kind))) return decision;
		if (uncertain) state.warned=true;
		const notice=createUserMessage({source:{kind:"dsh-enhanced-progress",form:"notice",summary:"Review progress"},
			content:[{type:"text",text}]});
		return {...decision,messages:[...decision.messages,notice]};
	});
}
