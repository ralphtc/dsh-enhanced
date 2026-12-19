import { setTimeout as delay } from "node:timers/promises";

// No process, hardware or provider probes. Check every owner bucket because
// jobs.list() without a session only returns unowned jobs.
export function activity(ctx) {
	const agents=ctx.get("agents").list();
	const sessions=ctx.get("sessions").list();
	const jobs=ctx.get("jobs");
	if (!Array.isArray(agents) || !Array.isArray(sessions)) throw Error("Unavailable registries");
	for (const a of agents) {
		if (a.status!=="idle" || (a.phase && a.phase.kind!=="idle") ||
			a.inbox.nextTurn.length || a.inbox.nextStep.length) return "agent work or queued input";
	}
	const owners=new Set([undefined,...sessions.map(s=>s.id),...agents.map(a=>a.id)]);
	for (const owner of owners) {
		if (jobs.list(owner).some(job=>!["completed","killed","failed"].includes(job.status))) return "background jobs";
	}
}

// The guard is scoped to one host registration. Event generations also catch
// work that starts and ends in the interval between consecutive checks.
export function createIdleGuard(ctx,{now=()=>performance.now(),sleep=delay}={}) {
	let revision=0, pending=0, disposed=false;
	const compacting=new Set();
	const touch=()=>{ revision++; };
	ctx.effect(()=>()=>{ disposed=true; touch(); },"dsh-enhanced idle guard");
	for (const event of ["agent/status","agent/inbox/inserted","agent/created","agent/disposed"]) ctx.on(event,touch);
	ctx.on("session/event",(session,e)=>{
		if (e.type==="compaction/start") compacting.add(session);
		else if (e.type==="compaction/end") compacting.delete(session);
		else if (!["turn/start","turn/end","job/registered","job/settled","agent/inbox/spliced"].includes(e.type)) return;
		touch();
	});
	ctx.on("session/disposed",session=>{ compacting.delete(session); touch(); });
	ctx.on("tools/execute",async (_,next)=>{
		pending++; touch();
		try { return await next(); } finally { pending--; touch(); }
	});
	ctx.on("llm/stream",async function* (_,next){
		pending++; touch();
		try { yield* next(); } finally { pending--; touch(); }
	});
	function busy() {
		if (disposed) throw Error("Host changed");
		return pending ? "inference or tool activity" : compacting.size ? "context compaction" : activity(ctx);
	}
	return async (prefs,res)=>{
		if (prefs.protectActivity===false) return ()=>true;
		const deadline=now()+20000;
		const quietMs=(prefs.idleSeconds??5)*1000;
		let epoch, since;
		while (!res.destroyed && now()<deadline) {
			const reason=busy();
			if (reason) {
				if (prefs.deferRestart===false) return;
				since=undefined;
			} else {
				if (since===undefined || epoch!==revision) { since=now(); epoch=revision; }
				if (now()-since>=quietMs) return ()=>!busy() && epoch===revision;
			}
			await sleep(250);
		}
	};
}

// Both HTTP entry points acquire the same lock before any await. No deferred
// action survives an abandoned request or an inconclusive activity check.
export async function admit(state,res,sendJson,action,prefs) {
	if (state.inFlight) {
		sendJson(res,409,{ok:false,error:"A restart or shutdown is already in progress."});
		return;
	}
	state.inFlight=true;
	let current, spawned, launching=false;
	try {
		current=await state.guard(prefs,res);
		if (current && !res.destroyed && current()) {
			if (action==="restart") {
				launching=true;
				spawned=await state.spawner({guarded:true});
				launching=false;
			}
			if (!res.destroyed && current()) return {current,spawned};
		}
	} catch (err) {
		state.inFlight=false;
		if (!res.destroyed) sendJson(res,launching?500:503,{ok:false,error:launching ?
			"Could not start the replacement process: "+err.message : "Cannot verify DSH activity. The host is still running."});
		return;
	}
	state.inFlight=false;
	if (!res.destroyed) sendJson(res,409,{ok:false,error:"DSH is busy or activity changed. Try again when idle."});
}
