// Optional llama-swap integration. Its owned routes must have ttl: 0; this
// host, which can see tool/agent activity, then owns the idle-unload decision.
// No keepalive inference, GPU queries, model preloads or implicit route swaps.
import { z } from "zod";
import { authorizeControl } from "./process-controls.js";

const schema = z.object({
	enabled: z.boolean().default(false),
	baseUrl: z.string().default("http://127.0.0.1:8080"),
	provider: z.string().min(1).default("llama-swap"),
	models: z.array(z.string().min(1).max(512)).max(128).default([]),
	idleSeconds: z.number().int().min(30).max(86400).default(300),
	backendIdleUnloadingDisabled: z.boolean().default(false)
}).strict();

export function residencyOptions(raw) {
	const value = schema.parse(raw ?? {}), url = new URL(value.baseUrl);
	if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
		|| url.username || url.password || url.search || url.hash || url.pathname !== "/") throw Error("Model residency needs a local, loopback llama-swap URL without credentials or a path.");
	if (value.enabled && (!value.backendIdleUnloadingDisabled || !value.models.length)) throw Error("Model residency requires explicit owned models with llama-swap ttl: 0.");
	return Object.freeze({ ...value, baseUrl: url.origin, models: Object.freeze([...new Set(value.models)]) });
}

const runningSchema = z.object({ running: z.array(z.object({ model: z.string(), state: z.string() })) });
const isBusy = agent => agent.status !== "idle" || agent.phase?.kind !== "idle"
	|| !agent.inbox || agent.inbox.nextStep.length > 0 || agent.inbox.nextTurn.length > 0;
async function waitForOperation(operation, signal) {
	if (!operation) return;
	if (!signal) return operation;
	signal.throwIfAborted();
	let abort;
	try { await Promise.race([operation, new Promise((_, reject) => {
		abort = () => reject(signal.reason); signal.addEventListener("abort", abort, { once: true });
	})]); }
	finally { signal.removeEventListener("abort", abort); }
}

export class ModelResidency {
	constructor(ctx, options, { fetch: request = globalThis.fetch, now = () => performance.now() } = {}) {
		this.ctx = ctx; this.options = options; this.fetch = request; this.now = now;
		this.closed = false; this.streams = 0; this.compactions = new Set(); this.epoch = 0;
		this.idleSince = now(); this.checkedEpoch = undefined; this.retryAt = 0;
		this.abort = new AbortController(); this.disposers = []; this.unloaded = [];
	}
	busy() {
		if (this.closed || this.streams || this.compactions.size) return true;
		try { return this.ctx.agents.list().some(isBusy); }
		catch { return true; } // Unknown host state must never authorize unloading.
	}
	touch() { this.epoch++; this.idleSince = this.busy() ? null : this.now(); }
	status() {
		return { enabled: true, provider: this.options.provider, models: this.options.models, idleSeconds: this.options.idleSeconds,
			busy: this.busy(), inFlightRequests: this.streams, compacting: this.compactions.size,
			idleForSeconds: this.idleSince === null ? 0 : Math.max(0, Math.floor((this.now() - this.idleSince) / 1000)),
			unloading: !!this.operation, lastUnloadedModels: [...this.unloaded], error: this.error ?? null };
	}
	install() {
		for (const name of ["agent/status", "agent/inbox/inserted", "agent/inbox/discarded", "agent/created", "agent/disposed"]) {
			this.disposers.push(this.ctx.on(name, () => this.touch()));
		}
		this.disposers.push(this.ctx.on("session/event", (session, event) => {
			if (event.type === "compaction/start") { this.compactions.add(session.id); this.touch(); }
			else if (event.type === "compaction/end") { this.compactions.delete(session.id); this.touch(); }
		}));
		this.disposers.push(this.ctx.on("agent/disposed", ({ agent }) => { this.compactions.delete(agent.id); this.touch(); }));
		this.disposers.push(this.ctx.on("llm/stream", (request, next) => this.stream(request, next)));
		this.timer = setInterval(() => { void this.tick(); }, 1000); this.timer.unref?.();
	}
	async *stream(request, next) {
		if (request.provider !== this.options.provider) { yield* next(); return; }
		this.streams++; this.touch();
		try {
			// An idle unload that already reached the manager must finish before
			// this new request starts. Never interrupt an in-flight generation.
			await waitForOperation(this.operation, request.signal);
			request.signal?.throwIfAborted();
			yield* next();
		} finally { this.streams--; this.touch(); }
	}
	async call(path, method = "GET") {
		const signal = AbortSignal.any([this.abort.signal, AbortSignal.timeout(10000)]);
		const response = await this.fetch(this.options.baseUrl + path, { method, signal, redirect: "error" });
		if (!response.ok) { await response.body?.cancel(); throw Error("llama-swap control returned HTTP " + response.status); }
		return response;
	}
	async tick() {
		if (this.closed || this.operation) return;
		if (this.busy()) { this.idleSince = null; return; }
		if (this.idleSince === null) this.idleSince = this.now();
		if (this.now() - this.idleSince < this.options.idleSeconds * 1000 || this.checkedEpoch === this.epoch || this.now() < this.retryAt) return;
		const epoch = this.epoch;
		// Assign the gate before executing any asynchronous work.
		this.operation = Promise.resolve().then(async () => {
			try {
				const response = await this.call("/running");
				const { running } = runningSchema.parse(await response.json());
				if (this.closed || this.busy() || this.epoch !== epoch) return;
				// Don't interfere with a manager currently loading/swapping models.
				if (running.some(model => model.state !== "ready")) { this.retryAt = this.now() + 30000; return; }
				const owned = running.filter(model => this.options.models.includes(model.model));
				this.unloaded = [];
				for (const model of owned) {
					if (this.closed || this.busy() || this.epoch !== epoch) return;
					const result = await this.call("/api/models/unload/" + encodeURIComponent(model.model), "POST");
					await result.body?.cancel();
					this.unloaded.push(model.model);
				}
				this.error = undefined; this.checkedEpoch = epoch;
			} catch (error) {
				if (this.closed) return;
				// Fail warm. Never fall back to an unload-all endpoint or a model
				// request. Fixed backoff bounds control traffic when unavailable.
				this.error = "Idle model unloading could not be confirmed; models are left loaded. Check the local llama-swap connection.";
				this.retryAt = this.now() + 30000;
				this.ctx.logger?.warn?.("Model residency: " + this.error);
			}
		}).finally(() => { this.operation = undefined; });
		await this.operation;
	}
	async close() {
		this.closed = true; clearInterval(this.timer); this.abort.abort();
		for (const dispose of this.disposers.splice(0).reverse()) dispose();
		await this.operation;
		// No unload on teardown: the host may be restarting ongoing work.
	}
}

export function registerModelResidency(ctx, raw, { sendJson }) {
	const options = residencyOptions(raw);
	if (!options.enabled) return;
	ctx.inject(["agents", "llm"], scope => {
		const controller = new ModelResidency(scope, options);
		scope.effect(() => { controller.install(); return () => controller.close(); }, "prompt-aware model residency");
		scope.effect(() => scope.webServer.register({ auth: "required", kind: "exact", path: "/dsh-enhanced/model-residency", handler(req, res) {
			if (!["GET", "HEAD"].includes(req.method)) return sendJson(res, 405, { ok: false, error: "Use GET." });
			if (!authorizeControl(scope, req, res, sendJson)) return;
			sendJson(res, 200, { ok: true, ...controller.status() });
		} }), "model residency status");
	});
}
