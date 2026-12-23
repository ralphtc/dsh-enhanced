// Tells the browser whether a main agent is really finished, so it can play a sound.
// The browser sees a chat stop running; only the host knows whether the user stopped it, whether
// queued messages continue it, and whether background subagents are still working for it.
import { authorizeControl } from "./process-controls.js";
import { featureEnabled } from "./ui-preferences.js";

export const COMPLETION_ROUTE = "/dsh-enhanced/completion";
const OUTCOMES = { completed: "completed", aborted: "stopped" };

export function registerCompletion(ctx, { sendJson }) {
	const ended = new Map(), begun = new Map();
	ctx.on?.("session/event", (session, event) => {
		const { origin, delegationDepth } = session.header ?? {};
		if (origin === "subagent" || (delegationDepth ?? 0) > 0) return;
		if (event.type === "turn/start") {
			// A turn that follows at once continues the same work, so its time counts from the first one.
			const last = ended.get(session.id);
			if (!begun.has(session.id) || !last || Date.now() - last.at > 3000) begun.set(session.id, Date.now());
			ended.delete(session.id);
		} else if (event.type === "turn/end") {
			const at = Date.now(), from = begun.get(session.id);
			ended.set(session.id, { at, turn: event.data.turn, outcome: OUTCOMES[event.data.reason?.kind] ?? "failed", ...(from === undefined ? {} : { seconds: Math.round((at - from) / 1000) }) });
		}
	});
	ctx.on?.("session/disposed", session => { ended.delete(session.id); begun.delete(session.id); });
	const state = id => {
		const last = ended.get(id), agent = ctx.get?.("agents")?.get(id);
		if (!last || !agent || agent.status === "running" || agent.inbox?.nextTurn?.length || agent.inbox?.nextStep?.length) return { finished: false };
		const agents = ctx.get("agents"), subagents = ctx.get("subagents");
		const working = agents.list().some(child => {
			// A subagent still at work will wake this agent when it reports back.
			try { return child !== agent && child.status === "running" && child.session.header?.origin === "subagent" && subagents?.rootOf(child) === agent; }
			catch { return false; }
		});
		if (working) return { finished: false };
		const { at: _at, ...result } = last;
		return { finished: true, ...result };
	};
	const handler = (req, res) => {
		if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "Use GET." });
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		const id = new URL(req.url, "http://localhost").searchParams.get("session") ?? "";
		return sendJson(res, 200, { ok: true, ...(featureEnabled("completionSound") ? state(id) : { finished: false }) });
	};
	ctx.effect(() => ctx.webServer.register({ auth: "required", kind: "exact", path: COMPLETION_ROUTE, handler }), "dsh-enhanced completion route");
}
