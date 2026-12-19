// Bounded, read-only observations. No prompt text or new model calls.
import { lastAssistantStreamChunk, CONTEXT_WINDOW_EXCEEDED_CODE } from "@deepseek-ai/dsh-llm";
import { SessionSeq } from "@deepseek-ai/dsh-session";

export function eventUsage(event) {
	return event.data?.usage ?? (Array.isArray(event.data?.stream)
		? lastAssistantStreamChunk(event.data.stream, "usage")?.usage : undefined);
}
export function eventFinish(event) {
	return Array.isArray(event.data?.stream) ? lastAssistantStreamChunk(event.data.stream, "finish")?.reason : undefined;
}
export function nearCapacityStop(event, contextWindow, outputCap) {
	if (event.data?.interrupted || eventFinish(event)?.kind !== "max-tokens") return false;
	const usage = eventUsage(event);
	if (!Number.isSafeInteger(usage?.outputTokens) || usage.outputTokens <= 0 || usage.outputTokens >= outputCap) return false;
	// totalTokens is the native authoritative aggregate, including cached
	// input. Never add cache counters to it (that would count them twice).
	const total = usage.totalTokens ?? (usage.inputTokens + usage.outputTokens);
	return Number.isSafeInteger(contextWindow) && contextWindow > 0 && Number.isSafeInteger(total) && total >= contextWindow - Math.max(1, Math.ceil(contextWindow * 0.01));
}

export function collectOutputObservations(session, smart, target, contextWindow, outputCap) {
	let samples = 0, outputs = 0, peak = 0, uncertain = false, truncated = false, successful = 0;
	let incident = null, lastCompactionEnd = -1;
	const limit = Math.max(smart.windowSteps + smart.spikeDecaySteps, smart.cooldownSteps + 1);
	const start = Math.max(0, session.seq - smart.maxScanEvents);
	for (let seq = session.seq - 1; seq >= start && outputs < limit; seq--) {
		const event = session.eventAt(SessionSeq(seq));
		if (!event) throw new Error("smart compaction: incomplete session history");
		if (event.type === "compaction/end" && event.data?.error === undefined && lastCompactionEnd < 0) lastCompactionEnd = seq;
		if (event.type === "request/header") {
			const route = event.data?.header?.config;
			if (route && (route.provider !== target.provider || route.model !== target.model)) break;
		}
		if (event.type === "assistant/attempt") {
			if (!incident && eventFinish(event)?.failure?.code === CONTEXT_WINDOW_EXCEEDED_CODE) {
				incident = { seq, kind: "overflow", successfulSince: successful };
			}
			continue;
		}
		if (event.type !== "assistant/message") continue;
		const source = event.data?.message?.source;
		if (source?.provider !== target.provider || source?.model !== target.model) break;
		const usage = eventUsage(event), out = usage?.outputTokens;
		const valid = !event.data?.interrupted && Number.isSafeInteger(out) && out >= 0;
		const censored = valid && eventFinish(event)?.kind === "max-tokens" && out < outputCap;
		const near = nearCapacityStop(event, contextWindow, outputCap);
		if (!incident && near) incident = { seq, kind: "near-capacity", successfulSince: successful };
		if (valid && eventFinish(event)?.kind !== "max-tokens") successful++;
		if (outputs < smart.windowSteps) {
			if (!valid) uncertain = true;
			// An early cutoff only bounds what was allowed, not what the
			// model needed. Never teach the predictor that 195 tokens sufficed.
			else if (censored) truncated = true;
			else { samples++; peak = Math.max(peak, out); }
		} else if (valid && outputs < smart.windowSteps + smart.spikeDecaySteps) {
			// A spike retains full weight for the recent window, then fades
			// linearly to zero instead of disappearing on the ninth reply.
			const weight = (smart.windowSteps + smart.spikeDecaySteps - outputs) / (smart.spikeDecaySteps + 1);
			peak = Math.max(peak, Math.ceil(out * weight));
		}
		outputs++;
	}
	const reason = uncertain ? "missing-usage" : truncated ? "truncated-output" : samples < smart.minSamples ? "warming-up" : null;
	return {
		peak: reason ? null : peak, samples, reason,
		incident: incident ? { ...incident, recovered: lastCompactionEnd > incident.seq } : null,
		cooldownRemaining: incident ? Math.max(0, smart.cooldownSteps - incident.successfulSince) : 0
	};
}
