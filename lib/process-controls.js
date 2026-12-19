import { admit } from "./activity.js";
// DSH verifies the session cookie. Reject cross-site requests and require a custom header for controls.
export function authorizeBrowser(_ctx, req, res, sendJson) {
	if (req.headers?.["sec-fetch-site"] === "cross-site") {
		sendJson(res, 403, { ok: false, error: "Open DSH in an authenticated browser." });
		return false;
	}
	return true;
}
export function authorizeControl(ctx, req, res, sendJson) {
	if (req.headers?.["x-dsh-enhanced"] !== "1") {
		sendJson(res, 403, { ok: false, error: "Use the controls in DSH." });
		return false;
	}
	return authorizeBrowser(ctx, req, res, sendJson);
}

export function registerProcessControls(ctx, state, { sendJson, readBody, exitAfterResponse, qualityPreferences }) {
	const handler = async (req, res) => {
		if (!["GET", "HEAD", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, error: "Use GET or POST." });
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		if (req.method !== "POST") return sendJson(res, 200, { ok: true, pid: state.pid, boot: state.boot, inFlight: state.inFlight });
		if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { ok: false, error: "Expected application/json." });
		let body;
		try {
			const raw = await readBody(req, res, 4096);
			if (raw === null) return;
			body = JSON.parse(raw.toString("utf8"));
			if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("object required");
		} catch {
			return sendJson(res, 400, { ok: false, error: "Expected a JSON object." });
		}
		if (body.action !== "restart" && body.action !== "shutdown") return sendJson(res, 400, { ok: false, error: "Unknown process action." });
		if (body.pid !== state.pid || body.boot !== state.boot) return sendJson(res, 409, { ok: false, error: "DSH has changed since this page loaded. Refresh before trying again." });
		const ticket=await admit(state,res,sendJson,body.action,qualityPreferences());
		if (!ticket) return;
		exitAfterResponse(res,ticket);
		sendJson(res, 200, { ok: true, action: body.action, pid: state.pid, boot: state.boot });
	};
	ctx.effect(() => ctx.webServer.register({ auth: "required", kind: "prefix", path: "/dsh-enhanced/process", handler }), "dsh-enhanced process controls route");
}
