// Reserve output space from recent usage when enough samples are available.
// The stock threshold is the earliest compaction point. A larger reply can still
// overflow the context, and recovery depends on DSH recognizing the provider error.

import { BasicCompactionEngine } from "@deepseek-ai/dsh-compaction-basic";
import { SessionSeq } from "@deepseek-ai/dsh-session";
import { lastAssistantStreamChunk } from "@deepseek-ai/dsh-llm";
import z from "@deepseek-ai/schemastery";
import { createRequire } from "node:module";
import { collectOutputObservations } from "./compaction-observations.js";
import { preferenceSnapshot } from "./compaction-preferences.js";
import { groundedSummaryInput, startManualCompaction, installManualCommand, stopManualCompactions } from "./compaction-manual.js";
import {
	CHECKPOINT_LIMITS, budgetInstruction, checkpointEffort, firstTarget, fitsSpan, framedTokens, framingTokens,
	pressureSpanBound, requestTokens, retryableFailure, shorterTarget, spanCost, summaryTokens
} from "./compaction-checkpoint.js";

export const SMART_DEFAULTS = Object.freeze({
	enabled: true,
	// multiply the recent output peak before reserving it
	margin: 1.5,
	// never reserve less than this once at least one output is observed
	minReserveTokens: 4096,
	// how many recent assistant outputs count toward the peak
	windowSteps: 8,
	// Establish a baseline before trusting smaller reservations.
	minSamples: 4,
	// Keep older spikes, fading them over this many further replies.
	spikeDecaySteps: 16,
	// Successful replies required after a capacity incident before adapting.
	cooldownSteps: 4,
	// hard cap on log events scanned per evaluation (cold start bound)
	maxScanEvents: 512
});
const SMART_KEYS = new Set(Object.keys(SMART_DEFAULTS));

/**
 * Validate the `smart` block. Accepts an object, `true` (defaults on) or
 * `false` (scheduler off, stock policy only).
 * @returns a detached frozen configuration.
 */
export function resolveSmartConfig(raw) {
	if (raw === void 0 || raw === true) return Object.freeze({ ...SMART_DEFAULTS });
	if (raw === false) return Object.freeze({ ...SMART_DEFAULTS, enabled: false });
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("smart compaction: config must be an object (or true/false)");
	for (const key of Object.keys(raw)) if (!SMART_KEYS.has(key)) throw new Error(`smart compaction: unknown key "${key}" (allowed: ${[...SMART_KEYS].join(", ")})`);
	const resolved = { ...SMART_DEFAULTS, ...raw };
	if (raw.minSamples === undefined) resolved.minSamples = Math.min(resolved.minSamples, resolved.windowSteps);
	if (typeof resolved.enabled !== "boolean") throw new Error("smart compaction: enabled must be a boolean");
	for (const key of ["margin", "minReserveTokens", "windowSteps", "minSamples", "spikeDecaySteps", "cooldownSteps", "maxScanEvents"]) {
		if (typeof resolved[key] !== "number" || !Number.isFinite(resolved[key])) throw new Error(`smart compaction: ${key} must be a number`);
	}
	if (resolved.margin < 1 || resolved.margin > 8) throw new Error(`smart compaction: margin (${resolved.margin}) must be in [1, 8]`);
	for (const key of ["minReserveTokens", "windowSteps", "minSamples", "maxScanEvents"]) {
		if (!Number.isSafeInteger(resolved[key]) || resolved[key] < 1) throw new Error(`smart compaction: ${key} must be a positive safe integer`);
	}
	for (const key of ["spikeDecaySteps", "cooldownSteps"]) {
		if (!Number.isSafeInteger(resolved[key]) || resolved[key] < 0) throw new Error(`smart compaction: ${key} must be a non-negative safe integer`);
	}
	if (resolved.windowSteps > resolved.maxScanEvents) throw new Error(`smart compaction: windowSteps (${resolved.windowSteps}) must not exceed maxScanEvents (${resolved.maxScanEvents})`);
	if (resolved.minSamples > resolved.windowSteps) throw new Error("smart compaction: minSamples must not exceed windowSteps");
	return Object.freeze(resolved);
}

/** Reserve up to the request cap. Missing or invalid observations keep the full reservation. */
export function adaptiveReservation(peakObserved, smart, staticCap) {
	if (!Number.isInteger(staticCap) || staticCap < 0) return 0;
	// No (or unusable) observations: keep the stock conservative reservation.
	if (peakObserved === null || peakObserved === void 0 || !Number.isInteger(peakObserved) || peakObserved < 0) return staticCap;
	if (peakObserved === 0) return Math.min(smart.minReserveTokens, staticCap);
	const want = Math.ceil(peakObserved * smart.margin);
	return Math.min(Math.max(want, smart.minReserveTokens), staticCap);
}

/**
 * The dsh-compaction-basic pressure threshold for a given output
 * reservation: `floor(min(W * thresholdRatio, W - reserved - headroom))`.
 * Mirrors resolveCompactSpec() so the scheduler and the backend agree.
 */
export function compactionThreshold(contextWindow, thresholdRatio, headroomTokens, reservedTokens) {
	return Math.floor(Math.min(contextWindow * thresholdRatio, contextWindow - reservedTokens - headroomTokens));
}

// Preserve the native durable compaction lock before skipping its pressure
// method. Cache only transaction metadata, by Session identity; subsequent
// checks read appended events once rather than rescanning the whole log.
const transactionStates = new WeakMap();
function compactionInProgress(session) {
	const end = session.seq;
	let state = transactionStates.get(session);
	if (!state || end < state.through) {
		state = { through: end, active: false };
		for (let seq = end - 1; seq >= 0; seq--) {
			const event = session.eventAt(SessionSeq(seq));
			if (!event) throw new Error("smart compaction: incomplete session history");
			if (event.type === "compaction/start") { state.active = true; break; }
			if (event.type === "compaction/end" || event.type === "session/end-seed") break;
		}
	} else {
		for (let seq = state.through; seq < end; seq++) {
			const event = session.eventAt(SessionSeq(seq));
			if (!event) throw new Error("smart compaction: incomplete session history");
			if (event.type === "compaction/start") state.active = true;
			else if (event.type === "compaction/end" || event.type === "session/end-seed") state.active = false;
		}
		state.through = end;
	}
	transactionStates.set(session, state);
	return state.active;
}

// Process-local decisions for the status route.

export const DECISIONS_CAP = 64;
/**
 * Module scope: per PROCESS. Every SmartCompactionEngine instance (one per
 * mounted preset group) records its pressure evaluations here, so the
 * profile-level status route can report on all of them.
 */
export const compactionRegistry = {
	/** engine instance -> { version, smart, thresholdRatio, headroomTokens, modelPolicies } */
	engines: new Map(),
	/** session id -> latest pressure-evaluation snapshot */
	decisions: new Map(),
	// Process-lifetime metadata only. No text, timing of individual users,
	// or extra requests are collected; counters restart with the server.
	metrics: {
		evaluations: 0, deferrals: 0, nativeCompactions: 0, overflowSignals: 0, nearCapacityStops: 0, recoveries: 0, recoveryFailures: 0,
		smallSpanPrunes: 0, smallSpanDeferrals: 0, checkpointRetries: 0, checkpointRetryFailures: 0
	}
};
function count(name) { compactionRegistry.metrics[name] = Math.min(Number.MAX_SAFE_INTEGER, compactionRegistry.metrics[name] + 1); }

function rememberDecision(sessionId, snapshot) {
	if (typeof sessionId !== "string" || sessionId === "") sessionId = "unknown";
	// Updating an existing key does not change a Map's insertion order.
	// Keep the latest active sessions when the bounded diagnostic fills up.
	compactionRegistry.decisions.delete(sessionId);
	compactionRegistry.decisions.set(sessionId, snapshot);
	while (compactionRegistry.decisions.size > DECISIONS_CAP) {
		compactionRegistry.decisions.delete(compactionRegistry.decisions.keys().next().value);
	}
}

let cachedPackageVersion;
function packageVersion() {
	if (cachedPackageVersion !== void 0) return cachedPackageVersion;
	try {
		cachedPackageVersion = createRequire(import.meta.url)("../package.json").version;
	} catch {
		cachedPackageVersion = "unknown";
	}
	return cachedPackageVersion;
}

const thresholdRatioSchema = z.number();
const headroomTokensSchema = z.number().step(1).min(0);
const retainRatioSchema = z.number();
const retainTokensSchema = z.number().step(1).min(0);
const summarizationProviderSchema = z.string();
const summarizationModelSchema = z.string();
const maxTokensSchema = z.number().step(1).min(1);
const compactionRetriesSchema = z.number().step(1).min(0);
const maxOverflowRetriesSchema = z.number().step(1).min(0);
const modelPolicySchema = z.object({
	provider: z.string().required(),
	model: z.string().required(),
	thresholdRatio: thresholdRatioSchema,
	headroomTokens: headroomTokensSchema,
	retainRatio: retainRatioSchema,
	retainTokens: retainTokensSchema,
	summarizationProvider: summarizationProviderSchema,
	summarizationModel: summarizationModelSchema,
	maxTokens: maxTokensSchema,
	compactionRetries: compactionRetriesSchema,
	maxOverflowRetries: maxOverflowRetriesSchema
});
/**
 * Same surface as BasicCompactionEngine.Config plus the optional `smart`
 * block. All fields stay optional, matching the stock loader contract;
 * the stock module-level validator still runs on everything but `smart`.
 */
const SmartCompactionConfig = z.object({
	thresholdRatio: thresholdRatioSchema,
	headroomTokens: headroomTokensSchema,
	retainRatio: retainRatioSchema,
	retainTokens: retainTokensSchema,
	summarizationProvider: summarizationProviderSchema,
	summarizationModel: summarizationModelSchema,
	maxTokens: maxTokensSchema,
	compactionRetries: compactionRetriesSchema,
	maxOverflowRetries: maxOverflowRetriesSchema,
	modelPolicies: z.array(modelPolicySchema),
	auto: z.boolean(),
	smart: z.union([z.object({
		enabled: z.boolean(),
		margin: z.number().min(1).max(8),
		minReserveTokens: z.number().step(1).min(1),
		windowSteps: z.number().step(1).min(1),
		minSamples: z.number().step(1).min(1),
		spikeDecaySteps: z.number().step(1).min(0),
		cooldownSteps: z.number().step(1).min(0),
		maxScanEvents: z.number().step(1).min(1)
	}), z.boolean()])
});

/**
 * BasicCompactionEngine with an observation-driven delay for automatic
 * pressure compaction. Only DSH's public engine surface is used: the
 * compactIfNeeded/compactNow overrides decide or wrap and then call the
 * stock methods, and summarize() is the documented subclass hook. Ranges,
 * summaries and checkpoint transactions stay DSH's own.
 */
export class SmartCompactionEngine extends BasicCompactionEngine {
	static inject = [...new Set([...(BasicCompactionEngine.inject ?? []), "llm", "tokenMeter", "sessions", "sessionProjections"])];
	static Config = SmartCompactionConfig;

	/** Resolved `smart` scheduler configuration. */
	smart;
	observations = new WeakMap();
	incidents = new WeakMap();
	manualAgents = new Set();
	/** Checkpoint calls this engine owns: call signal -> request plan. */
	checkpointCalls = new Map();
	/** session -> { compactionId, retried }: one corrective retry per compaction. */
	checkpointRetries = new WeakMap();

	constructor(ctx, config = {}) {
		const { smart, ...baseConfig } = config ?? {};
		// The stock validator rejects unknown keys, so the smart block is
		// stripped before super(); it is validated here instead.
		super(ctx, baseConfig);
		this.smart = resolveSmartConfig(smart);
		if (typeof ctx.on === "function") {
			trackManualJobs(this, ctx);
			// Only checkpoint calls made by this engine's summarize() carry a
			// registered signal; every other model request passes untouched.
			ctx.on("llm/stream", (options, next) => this._checkpointStream(options, next), { global: true, prepend: true });
		}
		ctx.effect(() => {
			compactionRegistry.engines.set(this, {
				version: packageVersion(),
				smart: this.smart,
				thresholdRatio: this.config.thresholdRatio,
				headroomTokens: this.config.headroomTokens,
				modelPolicies: this.config.modelPolicies
			});
			return () => { compactionRegistry.engines.delete(this); };
		}, "smart compaction status registry");
	}

	/**
	 * DSH's summary request, plus the log's count of the user's messages,
	 * budgeted against the span it replaces.
	 *
	 * The checkpoint call keeps DSH's route, instruction and assembly; the
	 * `llm/stream` listener adds a low-thinking effort, an output cap that fits
	 * the request, and a length target. DSH checks the framed checkpoint size
	 * only after this hook returns, so the candidate is checked here with the
	 * same pricing first. One corrective retry per compaction: a shorter target
	 * for an oversized checkpoint, lower reasoning for an empty or truncated
	 * one. A failed retry throws, and DSH closes the compaction with that error
	 * and leaves the history as it was. Cancellation is never retried.
	 */
	async summarize(input, agent, signal) {
		signal?.throwIfAborted();
		const session = agent.session, meter = this.ctx.tokenMeter;
		const span = spanCost(session, meter, input);
		const framing = framingTokens(meter);
		const grounded = groundedSummaryInput(input, session);
		const ledger = this._retryLedger(session);
		const first = await this._checkpointAttempt(grounded, agent, signal, span, { spanTokens: span.tokens, framing });
		if (first.result) return first.result;
		if (ledger.retried) throw first.error;
		signal?.throwIfAborted();
		ledger.retried = true;
		count("checkpointRetries");
		const plan = first.kind === "oversized"
			? { spanTokens: span.tokens, framing, targetTokens: shorterTarget(first.target, first.candidateTokens), lowerReasoning: first.lowerReasoning }
			: { spanTokens: span.tokens, framing, targetTokens: first.target, lowerReasoning: true };
		this.ctx.logger.info?.(`smart compaction: checkpoint ${first.kind} (${first.error.message}); retrying once with ` +
			(first.kind === "oversized" ? `a ${plan.targetTokens}-token target` : "lower reasoning"));
		let second;
		try {
			second = await this._checkpointAttempt(grounded, agent, signal, span, plan);
		} catch (error) {
			if (!signal?.aborted) count("checkpointRetryFailures");
			throw error;
		}
		if (second.result) return second.result;
		count("checkpointRetryFailures");
		throw new Error(`checkpoint retry failed: ${second.error.message} (first attempt: ${first.error.message})`, { cause: second.error });
	}

	/** One checkpoint call: `{ result }`, or a retryable `{ kind, error, target }`. */
	async _checkpointAttempt(input, agent, signal, span, plan) {
		const call = signal ? AbortSignal.any([signal]) : new AbortController().signal;
		this.checkpointCalls.set(call, plan);
		try {
			const result = await super.summarize(input, agent, call);
			signal?.throwIfAborted();
			const target = plan.applied?.targetTokens ?? plan.targetTokens;
			const framed = framedTokens(this.ctx.tokenMeter, result.summary);
			if (!fitsSpan(framed, span)) {
				return { kind: "oversized", target, lowerReasoning: plan.lowerReasoning, candidateTokens: summaryTokens(result.summary),
					error: new Error(`summary is not smaller than the shadowed content (${framed} estimated framed tokens >= ${span.tokens})`) };
			}
			return { result: plan.applied?.cap === undefined ? result : { ...result, maxTokens: plan.applied.cap } };
		} catch (error) {
			if (signal?.aborted) throw error;
			const kind = retryableFailure(error);
			if (!kind) throw error;
			return { kind, error, target: plan.applied?.targetTokens ?? plan.targetTokens, lowerReasoning: plan.lowerReasoning };
		} finally {
			this.checkpointCalls.delete(call);
		}
	}

	/** Retry bookkeeping for the compaction this session has open. */
	_retryLedger(session) {
		let compactionId;
		for (let seq = session.seq - 1; seq >= 0; seq--) {
			const event = session.eventAt(SessionSeq(seq));
			if (event?.type === "compaction/end") break;
			if (event?.type === "compaction/start") { compactionId = event.data?.compactionId; break; }
		}
		let ledger = this.checkpointRetries.get(session);
		if (!ledger || compactionId === undefined || ledger.compactionId !== compactionId) {
			ledger = { compactionId, retried: false };
			this.checkpointRetries.set(session, ledger);
		}
		return ledger;
	}

	/** `llm/stream` listener: apply the plan of a checkpoint call this engine owns. */
	_checkpointStream(options, next) {
		const plan = options?.purpose === "compaction" && options.signal ? this.checkpointCalls.get(options.signal) : undefined;
		if (plan === undefined || plan.used || Object.isFrozen(options)) return next();
		plan.used = true;
		const engine = this;
		return (async function* () {
			await engine._applyCheckpointPlan(options, plan);
			yield* next();
		})();
	}

	/** Effort, output cap and length target for one checkpoint request. */
	async _applyCheckpointPlan(options, plan) {
		let info;
		try {
			info = await this.ctx.llm.resolveModelInfo(options.provider, options.model, options.signal);
		} catch (error) {
			if (options.signal?.aborted) throw error;
		}
		options.signal?.throwIfAborted();
		const effort = checkpointEffort(info?.reasoning?.efforts, plan.lowerReasoning);
		let cap = Number.isSafeInteger(options.maxTokens) && options.maxTokens > 0 ? options.maxTokens : info?.defaultMaxTokens;
		const window = info?.context?.contextWindow;
		if (Number.isSafeInteger(window)) {
			// Output shares the window with the replayed prompt: keep the cap
			// inside the room the request leaves.
			const room = window - requestTokens(this.ctx.tokenMeter, options.messages, options.tools) - CHECKPOINT_LIMITS.requestSafetyTokens;
			if (room > 0 && !(cap <= room)) cap = room;
		}
		let target = plan.targetTokens ?? firstTarget(plan.spanTokens, plan.framing, cap);
		// Reserve output for the checkpoint text: thinking never gets all of it.
		if (Number.isSafeInteger(cap)) target = Math.max(CHECKPOINT_LIMITS.minTargetTokens, Math.min(target, Math.floor(cap * CHECKPOINT_LIMITS.capShare)));
		const last = options.messages.at(-1);
		const budget = budgetInstruction(target, plan.spanTokens);
		const instruction = last?.role === "user" && last.content?.length === 1 && last.content[0].type === "text"
			? { ...last, content: [{ ...last.content[0], text: last.content[0].text + "\n" + budget }] }
			: { role: "user", content: [{ type: "text", text: budget.trim() }] };
		options.messages = last?.role === "user" ? [...options.messages.slice(0, -1), instruction] : [...options.messages, instruction];
		if (effort !== undefined) options.reasoningEffort = effort;
		if (Number.isSafeInteger(cap) && cap > 0) options.maxTokens = cap;
		plan.applied = { effort, cap: options.maxTokens, targetTokens: target };
	}

	/** DSH's own manual compaction, run as a tracked job that outlives a disconnect. */
	compactNow(agent, signal, sourceCommandId) {
		return startManualCompaction(this, agent, signal, sourceCommandId).promise;
	}

	/** The stock compactNow, for the job runner. */
	nativeCompactNow(agent, signal, sourceCommandId) {
		return super.compactNow(agent, signal, sourceCommandId);
	}

	/**
	 * Stock policy plus one observation-driven gate.
	 *
	 * For the automatic `pressure` trigger, the session's recent output peak
	 * sizes the next-response reservation, and the user's ceiling (General
	 * settings) may raise the threshold ratio. While the measured history is
	 * below that adaptive threshold, compaction is DEFERRED (null). Otherwise,
	 * and for every other trigger, the stock method decides, so DSH's own
	 * threshold stays the floor. A reply that stopped near capacity or a
	 * context overflow asks the stock engine for overflow compaction once.
	 * Any evaluation anomaly falls back to the stock policy.
	 */
	async compactIfNeeded(agent, trigger, signal) {
		signal?.throwIfAborted();
		// Read the preference once, before any await: a concurrent save applies
		// to the next evaluation, never half of this one.
		const preferences = preferenceSnapshot();
		const enabled = this.smart.enabled && preferences.enabled;
		const session = agent?.session;
		if (trigger === "context-overflow" && enabled && session) {
			const note = this._noteIncident(session, { seq: session.seq - 1, kind: "overflow" });
			note.attempted = note.seq;
			return this._stock(agent, trigger, signal, true);
		}
		if (trigger !== "pressure" || !enabled || !session) return this._stock(agent, trigger, signal);
		count("evaluations");
		try {
			const target = this._routedTarget(session);
			if (!target) return this._stock(agent, trigger, signal);
			const info = await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal);
			signal?.throwIfAborted();
			const requestHeader = session.requestHeader();
			const header = requestHeader?.config;
			// Model metadata resolved asynchronously: do not apply it to a route
			// that changed while the lookup was in flight.
			if (header?.provider !== target.provider || header?.model !== target.model) return this._stock(agent, trigger, signal);
			const contextWindow = info?.context?.contextWindow;
			const staticCap = header.maxTokens ?? info?.defaultMaxTokens ?? 0;
			const policy = this._targetPolicy(target);
			const ratio = this._ceilingRatio(policy.thresholdRatio, preferences.ceilingPercent);
			const thresholdStatic = compactionThreshold(contextWindow, policy.thresholdRatio, policy.headroomTokens, staticCap);
			const messageBudget = contextWindow - staticCap;
			const retained = policy.retainTokens ?? Math.floor(messageBudget * policy.retainRatio);
			// An invalid native policy (output/headroom consuming the window or
			// invalid retention) keeps DSH's own validation and error path.
			if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0 ||
				!Number.isSafeInteger(staticCap) || staticCap < 0 ||
				messageBudget <= 0 || messageBudget - policy.headroomTokens <= 0 ||
				retained >= thresholdStatic || compactionInProgress(session)) {
				return this._stock(agent, trigger, signal);
			}
			// DSH's own meter and request envelope: the same number the stock
			// engine compares against its threshold.
			const measure = () => this.ctx.tokenMeter.measure(session, requestHeader);
			let measurement = measure();
			if (!Number.isSafeInteger(measurement.totalTokens) || measurement.totalTokens < 0) return this._stock(agent, trigger, signal);
			const observation = this._observe(session, target, contextWindow, staticCap);
			const base = {
				at: Date.now(), totalTokens: measurement.totalTokens, contextWindow,
				thresholdStatic, reservedStatic: staticCap, ceilingPercent: ratio * 100,
				samples: observation.samples, cooldownRemaining: observation.cooldownRemaining,
				reason: observation.cooldownRemaining ? "capacity-cooldown" : observation.reason
			};
			const sessionId = typeof session.id === "string" ? session.id : String(session.id ?? "");
			if (observation.incident) {
				const note = this._noteIncident(session, observation.incident);
				if (!observation.incident.recovered && (observation.incident.successfulSince === 0 || observation.cooldownRemaining > 0) && note.attempted !== observation.incident.seq) {
					note.attempted = observation.incident.seq;
					rememberDecision(sessionId, { ...base, action: "capacity-recovery", thresholdAdaptive: thresholdStatic, reservedAdaptive: staticCap, peakOutput: observation.peak });
					// Preserve the committed partial reply and tool results. DSH's
					// overflow compaction prepares future requests; nothing is replayed.
					return this._stock(agent, "context-overflow", signal, true);
				}
			}
			const peak = observation.cooldownRemaining ? null : observation.peak;
			const reserved = adaptiveReservation(peak, this.smart, staticCap);
			const thresholdAdaptive = Math.max(thresholdStatic, compactionThreshold(contextWindow, ratio, policy.headroomTokens, reserved));
			let defer = measurement.totalTokens >= thresholdStatic && measurement.totalTokens < thresholdAdaptive;
			let pruned = false;
			const prune = this.ctx.get("toolResultPruner");
			// Above DSH's threshold the stock engine would prune tool results
			// first; a deferral keeps that step (DSH's public pruner service).
			const pruneNow = () => {
				prune.pruneSession(session);
				measurement = measure();
				signal?.throwIfAborted();
				if (!Number.isSafeInteger(measurement.totalTokens) || measurement.totalTokens < 0 || compactionInProgress(session)) return false;
				base.totalTokens = measurement.totalTokens;
				pruned = true;
				return true;
			};
			if (defer && prune !== undefined) {
				if (!pruneNow()) return this._stock(agent, trigger, signal);
				defer = measurement.totalTokens < thresholdAdaptive;
			}
			// A span this small cannot pay for a checkpoint: summarizing it again
			// costs a model call and saves almost nothing. Prune, then wait while
			// the next request still fits; otherwise DSH compacts as usual, and
			// provider-confirmed overflow recovery is unchanged.
			let smallSpan;
			if (!defer && measurement.totalTokens >= thresholdStatic) {
				const small = () => {
					const bound = pressureSpanBound(session, measurement, retained);
					return bound !== null && bound - framingTokens(this.ctx.tokenMeter) - CHECKPOINT_LIMITS.minCheckpointTokens < CHECKPOINT_LIMITS.minSavingsTokens ? bound : undefined;
				};
				smallSpan = small();
				if (smallSpan !== undefined && prune !== undefined && !pruned) {
					if (!pruneNow()) return this._stock(agent, trigger, signal);
					smallSpan = small();
				}
				if (smallSpan !== undefined && measurement.totalTokens >= thresholdStatic) {
					const occupancy = this._confirmedOccupancy(session, measurement.totalTokens);
					base.spanTokens = smallSpan;
					base.occupancyTokens = occupancy;
					if (occupancy + reserved + policy.headroomTokens <= contextWindow) {
						rememberDecision(sessionId, { ...base, action: "deferred-small-span", thresholdAdaptive, reservedAdaptive: reserved, peakOutput: peak, pruned });
						count("smallSpanDeferrals");
						this.ctx.logger.debug?.(`smart compaction: deferred a ${smallSpan}-token span at ${measurement.totalTokens} measured / ${occupancy} provider tokens`);
						return null;
					}
				}
			}
			const action = measurement.totalTokens < thresholdStatic ? (smallSpan !== undefined ? "pruned-small-span" : "below-threshold")
				: defer ? "deferred" : smallSpan !== undefined ? "delegated-small-span" : "delegated";
			rememberDecision(sessionId, { ...base, action, thresholdAdaptive, reservedAdaptive: reserved, peakOutput: peak, pruned });
			if (measurement.totalTokens < thresholdStatic) {
				if (smallSpan !== undefined) count("smallSpanPrunes");
				return null;
			}
			if (defer) {
				count("deferrals");
				this.ctx.logger.debug?.(
					`smart compaction: deferred at ${measurement.totalTokens} tokens ` +
					`(adaptive threshold ${thresholdAdaptive} vs stock ${thresholdStatic}; ` +
					`output reservation ${reserved} of ${staticCap}, recent peak ${peak})`
				);
				return null;
			}
		} catch (error) {
			// Cancellation is not a policy failure: preserve it without a warning.
			if (signal?.aborted) throw error;
			const message = error instanceof Error ? error.message : String(error);
			this.ctx.logger.warn?.(`smart compaction evaluation failed (${message}); falling back to the stock threshold`);
		}
		return this._stock(agent, trigger, signal);
	}

	/**
	 * Tokens the next request will hold by the provider's own count: the
	 * latest reported prompt plus the surface's movement since (DSH's
	 * contextPressure projection), with the latest reply counted at the
	 * provider's output figure when that is larger than its estimate (it
	 * includes reasoning, so this can only overcount). The meter's estimate
	 * when no usage is recorded.
	 */
	_confirmedOccupancy(session, measured) {
		try {
			const projected = this.ctx.sessionProjections?.snapshot?.(session, ["contextPressure"])?.values?.contextPressure?.projectedTokens;
			if (!Number.isSafeInteger(projected) || projected < 0) return measured;
			let extra = 0;
			for (let seq = session.seq - 1, seen = 0; seq >= 0 && seen < this.smart.maxScanEvents; seq--, seen++) {
				const event = session.eventAt(SessionSeq(seq));
				if (event?.type !== "assistant/message") continue;
				const usage = event.data?.usage ?? (Array.isArray(event.data?.stream) ? lastAssistantStreamChunk(event.data.stream, "usage")?.usage : undefined);
				const output = usage?.outputTokens;
				if (!Number.isSafeInteger(output) || output < 0) return measured;
				const message = session.deriveEventMessage?.(event);
				const estimate = message ? this.ctx.tokenMeter.estimateMessage(message) : 0;
				extra = Math.max(0, output - estimate);
				break;
			}
			return projected + extra;
		} catch {
			return measured;
		}
	}

	/** The user's ceiling as a threshold ratio; never below the configured one. */
	_ceilingRatio(stockRatio, ceiling) {
		if (typeof ceiling !== "number" || !Number.isFinite(ceiling)) return stockRatio;
		// A ceiling saved by 3.4 or earlier may sit below the threshold; the
		// settings route no longer accepts one, and DSH's threshold applies.
		return Math.max(stockRatio, ceiling / 100);
	}

	_observe(session, target, contextWindow, staticCap) {
		const key = JSON.stringify([session.seq, target.provider, target.model, contextWindow, staticCap]);
		let cached = this.observations.get(session);
		if (cached?.key !== key) {
			cached = { key, value: collectOutputObservations(session, this.smart, target, contextWindow, staticCap) };
			this.observations.set(session, cached);
		}
		return cached.value;
	}
	_noteIncident(session, incident) {
		let note = this.incidents.get(session);
		if (!note || incident.seq > note.seq) {
			note = { seq: incident.seq, attempted: -1 };
			this.incidents.set(session, note);
			count(incident.kind === "near-capacity" ? "nearCapacityStops" : "overflowSignals");
		}
		return note;
	}
	/** DSH's own decision for this trigger, with the result counted. */
	async _stock(agent, trigger, signal, recovery = false) {
		const generation = agent?.session?.surface?.replaceGeneration;
		try {
			const result = await super.compactIfNeeded(agent, trigger, signal);
			if (result !== null) count("nativeCompactions");
			if (recovery) count(result !== null || agent.session.surface.replaceGeneration !== generation ? "recoveries" : "recoveryFailures");
			return result;
		} catch (error) {
			if (recovery && !signal?.aborted) count(agent.session.surface.replaceGeneration !== generation ? "recoveries" : "recoveryFailures");
			throw error;
		}
	}

	/** The exact provider/model durably routed for the latest request. */
	_routedTarget(session) {
		const config = session.requestHeader()?.config;
		if (config === void 0 || config === null || typeof config.provider !== "string" || typeof config.model !== "string" || config.provider.length === 0 || config.model.length === 0) return;
		return { provider: config.provider, model: config.model };
	}

	/** Exact-model threshold and exclusive retention merge, matching DSH. */
	_targetPolicy(target) {
		const override = this.config.modelPolicies.find((policy) => policy.provider === target.provider && policy.model === target.model);
		const retention = override?.retainTokens !== undefined ? { retainTokens: override.retainTokens }
			: override?.retainRatio !== undefined ? { retainRatio: override.retainRatio }
			: this.config.retainTokens !== undefined ? { retainTokens: this.config.retainTokens }
			: { retainRatio: this.config.retainRatio };
		return {
			thresholdRatio: override?.thresholdRatio ?? this.config.thresholdRatio,
			headroomTokens: override?.headroomTokens ?? this.config.headroomTokens,
			...retention
		};
	}
}

// Hosts with native checkpoint quoting and bounded pressure recovery own
// scheduling and sizing. Keep tracked manual jobs and bounded truncation recovery.
export const nativePressure = Boolean(BasicCompactionEngine.Config?.dict?.maxPressureFailures);
class TrackedCompactionEngine extends BasicCompactionEngine {
	manualAgents = new Set();

	constructor(ctx, options = {}) {
		const { smart: _legacy, compactionRetries: _retries, ...native } = options;
		super(ctx, native);
		trackManualJobs(this, ctx);
		ctx.effect(() => {
			compactionRegistry.engines.set(this, {
				version: packageVersion(), smart: { enabled: false }, thresholdRatio: this.config.thresholdRatio,
				headroomTokens: this.config.headroomTokens, modelPolicies: this.config.modelPolicies
			});
			return () => { compactionRegistry.engines.delete(this); };
		}, "native compaction status");
	}

	async summarize(input, agent, signal) {
		signal?.throwIfAborted();
		const request = groundedSummaryInput(input, agent.session);
		try {
			return await super.summarize(request, agent, signal);
		} catch (error) {
			if (signal?.aborted) throw error;
			// Native preflight has sent nothing. Drop optional counts before DSH
			// would have to omit conversation history to fit the checkpoint.
			if (hintExceedsBudget(error, input, request)) return super.summarize(input, agent, signal);
			if (error?.code !== "MAX_TOKENS") throw error;
			const retry = groundedSummaryInput(input, agent.session, true);
			count("checkpointRetries");
			try {
				return await super.summarize(retry, agent, signal);
			} catch (failure) {
				if (!signal?.aborted && hintExceedsBudget(failure, input, retry)) throw error;
				throw failure;
			}
		}
	}

	compactNow(agent, signal, sourceCommandId) {
		return startManualCompaction(this, agent, signal, sourceCommandId).promise;
	}

	nativeCompactNow(agent, signal, sourceCommandId) {
		return super.compactNow(agent, signal, sourceCommandId);
	}
}

function hintExceedsBudget(error, input, request) {
	const budget = error?.inputBudgetTokens;
	return error?.code === "COMPACTION_SUMMARY_TOO_LARGE" && Number.isSafeInteger(budget)
		&& Number.isSafeInteger(input.inputTokens) && input.inputTokens >= 0
		&& input.inputTokens <= budget && budget < request.inputTokens;
}

function trackManualJobs(engine, ctx) {
	ctx.on("agent/created", ({ agent }) => {
		if (agent.ctx?.get("compaction")?.manualAgents !== engine.manualAgents) return;
		engine.manualAgents.add(agent);
		installManualCommand(engine, agent);
	});
	ctx.on("agent/disposed", ({ agent }) => engine.manualAgents.delete(agent));
	ctx.effect(() => () => stopManualCompactions(engine), "manual compaction jobs teardown");
	ctx.inject?.(["jobs"], scope => scope.jobs.attachController("dsh-enhanced compaction"));
}

export default nativePressure ? TrackedCompactionEngine : SmartCompactionEngine;

export const __testing = { compactionRegistry, rememberDecision, SMART_DEFAULTS, DECISIONS_CAP };
