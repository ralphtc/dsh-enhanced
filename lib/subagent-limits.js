// How many agents each model may have running at once, counting the main agent, set on Settings → Models.
// The model only learns the number; whether and when to use subagents stays its own choice.
import { defineDomain } from "@deepseek-ai/dsh-storage-domain";
import { z } from "zod";
import { authorizeControl } from "./process-controls.js";

export const MAX_AGENTS = 65;
// The tools that start agents, and the one that only serves them.
const SPAWNING = ["subagent", "subagent_fork"], STARTING = [...SPAWNING, "workflow"], HIDDEN = [...STARTING, "list_subagent_models"];

const FULL = (running, max) => `Not started: agents running, including the main agent: ${running}. Maximum: ${max}.`;
const DELEGATION = "tool:subagent", NOTE = "dsh-enhanced:agent-limit"; // DSH's delegation instructions, and the later correction
// DSH states its subagent limit in one sentence of those instructions. The model's own maximum takes its place there,
// so a new chat holds one number and nothing that DSH would not say itself.
const SENTENCE = /(?<=^|\s)[^.\s][^.]*\blimit\b[^.]*\b\d+\b[^.]*\.(?=\s|$)/;
const OURS = max => `The concurrency limit of all agents, including the main agent, is ${max}.`;
const isOurs = sentence => sentence === OURS(numberIn(sentence)), numberIn = sentence => Number(/\d+/.exec(sentence)[0]);
const totalIn = sentence => isOurs(sentence) ? numberIn(sentence) : numberIn(sentence) + 1; // DSH leaves out the main agent

const id = z.string().min(1).max(512);
const entrySchema = z.object({ provider: id, model: id, enabled: z.boolean(), max: z.number().int().min(2).max(MAX_AGENTS).nullable() }).strict();
export const subagentLimitsDomain = defineDomain({
	name: "dsh_enhanced_subagent_limits", version: 1,
	global: { schema: z.object({ models: z.array(entrySchema).max(2000) }).strict(), initial: Object.freeze({ models: [] }) }, tables: {}
});
const fail = (message, status) => Object.assign(new Error(message), { status });
const same = (a, b) => a.provider === b.provider && a.model === b.model;

/** The rules, apart from the wiring. `read` returns the saved entries. */
export class SubagentLimits {
	constructor(ctx, read) {
		this.ctx = ctx; this.read = read;
		this.hidden = new Map(); // agent -> disposer of its tool restriction
		this.pending = new Map(); // tool call token -> agent, from approval until its child exists
		this.external = new Map(); // child id -> parent id, for agents that run outside DSH
		this.sessions = new WeakMap(); // session -> { sentence, told }: the limit its instructions state, and whether a correction followed
		this.stated = true; // whether DSH's instructions still have a limit sentence to use
		this.waiting = new Set(); // workflow agents held until a place is free
	}
	/** DSH counts subagents only. Every number here includes the main agent. */
	hostLimit() { return this.ctx.subagents.maxActiveSubagents + 1; }
	/** What applies to a model now: 1 is the main agent alone. DSH's own limit always holds as well. */
	limitFor(selection) {
		const entry = selection && this.read().find(item => same(item, selection));
		if (entry && !entry.enabled) return 1;
		return Math.min(entry?.max ?? Infinity, this.hostLimit());
	}
	configured(selection) { return !!selection && this.read().some(item => same(item, selection)); }
	of(agent) { return this.limitFor(agent.model.current()); }

	/** Agents of one conversation that are running or about to, counting its main agent. */
	running(agent, except) {
		const root = this.ctx.subagents.rootOf(agent), held = new Set([...this.waiting].map(item => item.child));
		const inTree = other => { try { return this.ctx.subagents.rootOf(other) === root; } catch { return false; } };
		let count = 1;
		for (const other of this.ctx.agents.list()) if (other !== except && !held.has(other) && other.session.header.origin === "subagent" && inTree(this.parentOf(other) ?? other)) count++;
		for (const caller of this.pending.values()) if (inTree(caller)) count++;
		for (const parent of this.external.values()) { const caller = this.ctx.agents.get(parent); if (caller && inTree(caller)) count++; }
		return count;
	}
	parentOf(child) { return this.ctx.agents.get(child.session.header.parentSession); }

	guard(execution) {
		const { agent, name, token } = execution;
		if (!agent || !STARTING.includes(name) || !this.configured(agent.model.current())) return;
		const max = this.of(agent);
		const refuse = reason => ({ reason, info: { name: "SubagentLimitError", code: "ACTIVATION_LIMIT_REACHED" } });
		if (max === 1) return refuse(FULL(1, 1));
		if (!SPAWNING.includes(name)) return;
		const running = this.running(agent);
		if (running >= max) return refuse(FULL(running, max));
		this.pending.set(token, agent);
	}
	release(token) { if (this.pending.delete(token)) this.advance(); }
	/** The caller's approved start has its child now, so stop counting it twice. */
	settle(caller) {
		for (const [token, agent] of this.pending) if (agent === caller) { this.pending.delete(token); return true; }
		return false;
	}
	/** Runs before a new agent does any work. Without a calling agent it is the user's own action. */
	async created({ agent, source, signal }) {
		this.apply(agent);
		if (agent.session.header.origin !== "subagent") return;
		const caller = this.ctx.agents.currentInitiator();
		if (!caller || caller === agent || this.settle(caller) || !this.configured(caller.model.current())) return;
		const fits = () => this.running(caller, agent) < this.of(caller);
		if (fits()) return;
		const max = this.of(caller);
		if (max === 1 || source === "resume") throw new Error(FULL(this.running(caller, agent), max));
		// A workflow script starts its agents itself and expects them to run, so they take turns.
		await new Promise((resolve, reject) => {
			const item = { child: agent, fits: () => this.of(caller) === 1 || fits(), resolve: () => { done(); resolve(); } };
			const abort = () => { done(); reject(signal.reason); };
			const done = () => { this.waiting.delete(item); signal?.removeEventListener("abort", abort); };
			this.waiting.add(item);
			if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
		});
		if (this.of(caller) === 1) throw new Error(FULL(1, 1));
	}
	advance() {
		for (const item of [...this.waiting]) {
			let free = true;
			try { free = item.fits(); } catch { /* The caller is gone. DSH ends its agents itself. */ }
			if (free) item.resolve();
		}
	}
	/** Nothing a finished turn asked for is still about to start. */
	turnEnded(session) { for (const [token, agent] of this.pending) if (agent.session === session) this.release(token); }

	/** Offer or hide the starting tools before the agent's next step reads its tool list. */
	apply(agent) {
		const off = this.of(agent) === 1, hidden = this.hidden.get(agent);
		if (off && !hidden) {
			try { this.hidden.set(agent, agent.ctx.tools.restrict({ deny: HIDDEN })); }
			catch (error) { this.ctx.logger?.warn?.("dsh-enhanced: subagent tools stay visible, but every start is refused: " + error.message); }
		}
		else if (!off && hidden) { this.hidden.delete(agent); hidden(); }
	}
	refresh() { for (const agent of this.ctx.agents.list()) this.apply(agent); this.advance(); }
	gone(agent) { this.hidden.delete(agent); this.advance(); }

	/** The delegation instructions with this model's maximum. A chat keeps the sentence it started with: changing the
	 * section would repeat all of DSH's delegation advice late in the chat. The note carries later changes. */
	instructions(assembly, { session, agent, modelSelection }) {
		const at = assembly.sections.findIndex(section => section.name === DELEGATION && !section.retire && section.text);
		if (at < 0) return assembly; // No agent tools here, so no limit to state.
		const section = assembly.sections[at], current = SENTENCE.exec(section.text)?.[0], kept = session && this.known(session).sentence;
		this.stated = !!current;
		if (!current || !this.read().length && !(kept && isOurs(kept))) return assembly;
		const sentence = kept || OURS(this.limitFor(modelSelection ?? agent?.model.current()));
		return { ...assembly, sections: assembly.sections.with(at, { ...section, text: section.text.replace(current, () => sentence) }) };
	}
	/** The current maximum, only once it differs from the instructions: after a model switch or a changed setting. */
	note({ agent, modelSelection }) {
		if (!agent) return "";
		const { sentence, told } = this.known(agent.session);
		if (!told && !this.read().length && !(sentence && isOurs(sentence))) return "";
		const depth = Math.max(agent.session.header.delegationDepth ?? 0, agent.options.subagentDepth ?? 0);
		if (depth >= this.ctx.subagents.resolveMaxDepth()) return "";
		const max = this.limitFor(modelSelection ?? agent.model.current());
		if (max > 1 && !this.ctx.tools.getAll(agent).some(tool => STARTING.includes(tool.name))) return "";
		if (!told && (sentence ? totalIn(sentence) === max : this.stated)) return "";
		return `Maximum number of agents running at once with the current model, including the main agent: ${max}.`;
	}
	/** What a chat has been told since its last compaction. */
	known(session) {
		let state = this.sessions.get(session);
		if (state) return state;
		state = { sentence: undefined, told: undefined };
		for (let seq = session.seq - 1; seq >= 0 && (state.sentence === undefined || state.told === undefined); seq--) {
			const event = session.eventAt(seq);
			if (event?.type === "compaction/summary") break;
			const seen = this.seen(event);
			state.sentence ??= seen.sentence; state.told ??= seen.told;
		}
		this.sessions.set(session, state = { sentence: state.sentence ?? "", told: state.told ?? false });
		return state;
	}
	seen(event) {
		if (event?.type === "user/message") {
			const sections = (event.data.message ?? event.data).source?.sections;
			return Array.isArray(sections) ? { told: sections.some(section => section.name === NOTE) } : {};
		}
		if (event?.type !== "system/message") return {};
		const { source, content } = event.data.message, section = source.sections?.find(item => item.name === DELEGATION);
		if (!section) return source.reset ? { sentence: "" } : {};
		return { sentence: section.state === "retired" ? "" : SENTENCE.exec(content[section.contentIndex].text)?.[0] ?? "" };
	}
	observe(session, event) {
		const state = this.sessions.get(session);
		if (!state) return;
		if (event.type === "compaction/summary") this.sessions.set(session, { sentence: "", told: false });
		else Object.assign(state, this.seen(event));
	}
	dispose() {
		for (const restore of this.hidden.values()) restore();
		this.hidden.clear(); this.pending.clear();
		for (const item of [...this.waiting]) item.resolve();
	}
}

/** Models DSH can use now, grouped by provider. A provider that fails to answer is left out. */
async function availableModels(llm) {
	const groups = await Promise.all(llm.listProviders().map(async provider => {
		try { return { id: provider.id, name: provider.name, models: (await llm.listModels(provider.id)).map(({ id, name }) => ({ id, name: name || id })) }; }
		catch { return null; }
	}));
	return groups.filter(group => group?.models.length);
}

export function registerSubagentLimits(ctx, { sendJson, readBody }) {
	ctx.plugin({ name: "dsh-enhanced-subagent-limits", inject: ["storageDomain", "subagents", "agents", "tools", "llm", "systemPrompt", "webServer"], async apply(scope) {
		const domain = await scope.storageDomain.open(subagentLimitsDomain);
		scope.effect(() => () => domain.close(), "dsh-enhanced subagent limit storage");
		const read = () => domain.global.get().models, limits = new SubagentLimits(scope, read);
		scope.effect(() => () => limits.dispose(), "dsh-enhanced subagent limits");
		scope.effect(() => scope.tools.guard(execution => limits.guard(execution)), "dsh-enhanced subagent limit guard");
		scope.on("tools/result", execution => { limits.release(execution.token); });
		scope.on("agent/created", event => limits.created(event));
		scope.on("agent/disposed", ({ agent }) => { limits.gone(agent); });
		scope.on("session/event", (session, event) => {
			limits.observe(session, event);
			if (event.type === "turn/end") limits.turnEnded(session);
			if (event.type !== "model/selection") return;
			const agent = scope.agents.get(session.id);
			if (agent?.session === session) { limits.apply(agent); limits.advance(); }
		});
		scope.on("subagent/start", run => {
			if (run.local) return;
			limits.external.set(run.id, run.parentSessionId);
			const caller = scope.agents.get(run.parentSessionId);
			if (caller) limits.settle(caller);
		});
		scope.on("subagent/end", run => { if (limits.external.delete(run.id)) limits.advance(); });
		scope.systemPrompt.context({ name: NOTE, order: scope.systemPrompt.getContextOrder("SUBAGENT_DELEGATION"), text: context => limits.note(context) });
		scope.on("system-prompt/assemble", async (_assembly, context, next) => limits.instructions(await next(), context));
		limits.refresh();

		let chain = Promise.resolve();
		const save = value => {
			const parsed = entrySchema.safeParse(value);
			if (!parsed.success) throw fail(`Choose a model and a whole number from 2 to ${MAX_AGENTS}.`, 400);
			const entry = parsed.data;
			const task = chain.then(async () => {
				const others = read().filter(item => !same(item, entry));
				// On with DSH's limit is the state of a model that was never set.
				await domain.global.set({ models: entry.enabled && entry.max === null ? others : [...others, entry] });
				limits.refresh();
			});
			chain = task.catch(() => {});
			return task;
		};
		const handler = async (req, res) => {
			if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, error: "Use GET or POST." });
			if (!authorizeControl(scope, req, res, sendJson)) return;
			if (req.method === "POST") {
				if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { ok: false, error: "Expected application/json." });
				let value;
				try {
					const raw = await readBody(req, res, 8192);
					if (raw === null) return;
					value = JSON.parse(raw.toString("utf8"));
				} catch { return sendJson(res, 400, { ok: false, error: "Expected a JSON object." }); }
				try { await save(value); }
				catch (error) { return sendJson(res, error.status || 500, { ok: false, error: error.status ? error.message : "Could not save the subagent limit. The previous setting is unchanged." }); }
			}
			sendJson(res, 200, { ok: true, hostLimit: limits.hostLimit(), saved: read(), providers: await availableModels(scope.llm) });
		};
		scope.effect(() => scope.webServer.register({ auth: "required", kind: "exact", path: "/dsh-enhanced/subagent-limits", handler }), "dsh-enhanced subagent limit route");
	} });
}
