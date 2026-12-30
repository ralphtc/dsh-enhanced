import { authorizeControl } from "./process-controls.js";
import { qualityPreferences } from "./ui-preferences.js";
import { ageOf } from "./artifacts.js";
import { refreshEvidence } from "./task-quality.js";

const inconclusive=["blocked","cancelled","timed out","unavailable","partial","unknown"];

// One recorded check as the Verification tab shows it. A pass counts until a later edit it could cover.
export function checkOutcome(s,check,settings) {
	const age=ageOf(s,check,settings.artifacts!==false);
	const fresh=age===(check.paths ? "no later tracked edit in scope" : "no later tracked edit");
	let status="unknown";
	if (check.superseded) status=check.retryOutcome ?? "unknown";
	else if (age.startsWith("stale") || (check.known && age.includes("missing"))) status="outdated";
	else if (check.status==="failed" || (Number.isInteger(check.exit) && check.exit!==0)) status="failed";
	else if (!check.invalidScope && check.start>=0) {
		if (inconclusive.includes(check.status)) status=check.status;
		else if (fresh && (check.status==="passed" || check.exit===0)) status="check passed";
	}
	const exit=Number.isInteger(check.exit) && check.exit!==0 ? "exit "+check.exit : "";
	const reason=check.superseded ? age :
		status==="outdated" ? [check.paths?.find(p=>s.revisions.get(p)?.changed>check.start),exit].filter(Boolean).join(", ") :
		status==="failed" ? exit : status==="partial" && check.optional ? "exit 0, optional check may have been skipped" :
		status==="unknown" ? age : "";
	return {seq:check.seq,name:check.name,callId:check.retryId ?? check.callId,status,reason};
}

// Resolve only live sessions. No transcript, raw tool output or command arguments
// cross this boundary. Refresh is read-only and cannot change the agent's state.
export function registerVerification(ctx,sendJson) {
	const handler=async(req,res)=>{
		if (req.method!=="GET") return sendJson(res,405,{ok:false});
		if (!authorizeControl(ctx,req,res,sendJson)) return;
		const prefs=qualityPreferences();
		if (!prefs.verificationView || !prefs.evidence) return sendJson(res,200,{ok:true,disabled:true});
		try {
			const id=new URL(req.url,"http://localhost").searchParams.get("session");
			const sessions=ctx.get?.("sessions");
			const session=id && sessions?.get(id);
			if (!session || session.header?.origin==="subagent") return sendJson(res,404,{ok:false});
			const state=await refreshEvidence(ctx,session,prefs,AbortSignal.timeout(1500));
			if (sessions.get(id)!==session) return sendJson(res,404,{ok:false});
			return sendJson(res,200,{ok:true,checks:[...state.checks.values()].reverse().map(c=>checkOutcome(state,c,prefs))});
		} catch { return sendJson(res,503,{ok:false}); }
	};
	ctx.effect(()=>ctx.webServer.register({auth:"required",kind:"exact",path:"/dsh-enhanced/verification",handler}),"dsh-enhanced verification view");
}
