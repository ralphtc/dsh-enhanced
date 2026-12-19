import { authorizeControl } from "./process-controls.js";
import { qualityPreferences } from "./ui-preferences.js";
import { coverageRows } from "./criteria.js";
import { refreshEvidence } from "./task-quality.js";

// Resolve only live sessions. No transcript, raw tool output or command arguments
// cross this boundary. Refresh is read-only and cannot change the agent's state.
export function registerVerification(ctx,sendJson) {
	const handler=async(req,res)=>{
		if (req.method!=="GET") return sendJson(res,405,{ok:false});
		if (!authorizeControl(ctx,req,res,sendJson)) return;
		const prefs=qualityPreferences();
		if (!prefs.verificationView || !prefs.tasks || !prefs.evidence || !prefs.coverage)
			return sendJson(res,200,{ok:true,disabled:true});
		try {
			const id=new URL(req.url,"http://localhost").searchParams.get("session");
			const sessions=ctx.get?.("sessions");
			const session=id && sessions?.get(id);
			if (!session || session.header?.origin==="subagent") return sendJson(res,404,{ok:false});
			const state=await refreshEvidence(ctx,session,prefs,AbortSignal.timeout(1500));
			if (sessions.get(id)!==session) return sendJson(res,404,{ok:false});
			const rows=coverageRows(state,prefs);
			const recent=[...state.checks.values()].reverse().map(c=>({seq:c.seq,name:c.name,callId:c.callId}));
			return sendJson(res,200,{ok:true,rows,recent});
		} catch { return sendJson(res,503,{ok:false}); }
	};
	ctx.effect(()=>ctx.webServer.register({auth:"required",kind:"exact",path:"/dsh-enhanced/verification",handler}),"dsh-enhanced verification view");
}
