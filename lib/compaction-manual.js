import { randomUUID } from "node:crypto";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import { messageCounts } from "./user-words.js";

// Manual compaction is DSH's own compactNow (range, summary and checkpoint
// transaction), run as a server-owned job: it continues after a disconnect,
// shows in Jobs, and /compact status|cancel can find it.

export const MESSAGE_COUNTS_SOURCE = "dsh-enhanced-message-counts";

const active = new WeakMap();
export const manualOperations = new Map();
const DEADLINE_MS = 15 * 60 * 1000;
const CAP = 64;
const failureText = error => error?.cause?.message ?? error?.message ?? "Compaction failed";

function durableStatus(session) {
	// Native job facts survive a host restart. A missing live producer is
	// reported as interrupted; work is never silently replayed on reconnect.
	let settlement;
	for (let seq = session.seq - 1; seq >= 0; seq--) {
		const event = session.eventAt(seq);
		if (event.type === "job/settled" && event.data.kind === "compaction" && !settlement) settlement = event.data;
		if (event.type === "job/registered" && event.data.kind === "compaction") {
			return { id: event.data.jobId, status: settlement?.jobId === event.data.jobId ? settlement.status : "interrupted",
				phase: settlement?.jobId === event.data.jobId ? settlement.detail ?? "Job settled" : "The host stopped before this job settled. Check history before starting a new compaction." };
		}
	}
}

/**
 * The model DSH's compactNow will summarize with, for the job record while it
 * runs: the profile's summarization model for the conversation's route, else
 * the route that last answered, then the latest request's, then the agent's
 * options (the order DSH uses). The finished record reports the model from
 * DSH's own compaction/summary event.
 */
function expectedSummaryModel(engine, agent) {
	const session = agent.session, config = engine.config;
	let route;
	for (let seq = session.seq - 1; seq >= 0 && !route; seq--) {
		const event = session.eventAt(seq);
		if (event?.type === "assistant/message") route = event.data?.message?.source;
	}
	const complete = value => typeof value?.provider === "string" && value.provider && typeof value.model === "string" && value.model ? { provider: value.provider, model: value.model } : undefined;
	const target = complete(route) ?? complete(session.requestHeader?.()?.config) ?? complete(agent.options);
	const override = target && config.modelPolicies.find(p => p.provider === target.provider && p.model === target.model);
	const provider = override?.summarizationProvider ?? config.summarizationProvider;
	if (provider) return { provider, model: override?.summarizationModel ?? config.summarizationModel };
	return target;
}

function summaryModelSince(session, startSeq) {
	for (let seq = session.seq - 1; seq >= startSeq; seq--) {
		const event = session.eventAt(seq);
		if (event?.type === "compaction/summary") return { provider: event.data.provider, model: event.data.model };
	}
}

/**
 * The summary request with the log's count of the user's messages just before the summary
 * instruction, so a checkpoint cannot invent (or carry on) "the user keeps re-sending this".
 */
export function groundedSummaryInput(input, session, retry = false) {
	let counts = "";
	try { counts = messageCounts(session); } catch { return input; }
	if (!counts && !retry) return input;
	const text = "Note from the harness, not from the user, for the checkpoint: " + counts +
		(retry ? " The last summary was truncated. Use a shorter handoff and prioritize unresolved work and constraints." : "");
	const hint = createUserMessage({ source: { kind: MESSAGE_COUNTS_SOURCE }, content: [{ type: "text", text }] });
	const result = { ...input, messages: [...input.messages, hint] };
	if (Number.isSafeInteger(input.inputTokens)) result.inputTokens += Math.ceil(text.length / 4) + 8;
	return result;
}

function remember(record) {
	manualOperations.set(record.id, record);
	for (const [id, operation] of manualOperations) {
		if (manualOperations.size <= CAP) break;
		if (operation.finishedAt) manualOperations.delete(id);
	}
}

export function startManualCompaction(engine, agent, admissionSignal, sourceCommandId, { timeoutMs = DEADLINE_MS } = {}) {
	admissionSignal?.throwIfAborted();
	const running = active.get(agent);
	if (running) return running;
	const controller = new AbortController(), startSeq = agent.session.seq;
	const record = { id: "compaction-" + randomUUID(), session: String(agent.session.id), status: "running", phase: "Compacting", startedAt: Date.now(),
		model: expectedSummaryModel(engine, agent) };
	let work;
	// DSH's compactNow claims the agent's maintenance lock synchronously and
	// throws "busy" while a turn or queued work owns the agent.
	const task = () => engine.nativeCompactNow(agent, controller.signal, sourceCommandId);
	const cancelled = error => controller.signal.aborted || error?.code === "cancelled";
	const jobs = engine.ctx.get("jobs");
	let jobId;
	if (jobs) {
		jobId = jobs.start({ kind: "compaction", label: "Compact conversation history", owner: agent.session.id,
			run(job) {
				job.updateProgress?.("Compacting");
				work = task();
				return { cancel: reason => controller.abort(new Error(reason || "Compaction cancelled")),
					done: work.then(result => ({ status: "completed", detail: result ? "Checkpoint saved" : "No compactable history" }),
						error => ({ status: cancelled(error) ? "killed" : "failed", detail: failureText(error) })) };
			} });
		record.id = String(jobId);
		// A server waiter consumes settlement, suppressing unsolicited model
		// wakeups from the ordinary tool-jobs completion reporter.
		void jobs.wait(jobId, timeoutMs + 1000, agent.session.id).catch(() => {});
	} else work = task();
	const timer = setTimeout(() => controller.abort(new Error("Compaction deadline exceeded")), timeoutMs);
	timer.unref();
	const operation = { id: record.id, record, cancel(reason = "cancelled by the user") {
		if (jobs && jobId) jobs.kill(jobId, agent.session.id, reason);
		else controller.abort(new Error(reason));
	}, promise: work.then(result => {
		record.status = "completed"; record.phase = result ? "Checkpoint saved" : "No compactable history";
		record.model = summaryModelSince(agent.session, startSeq) ?? record.model;
		return result;
	}, error => {
		record.status = cancelled(error) ? "cancelled" : "failed"; record.phase = failureText(error);
		throw error;
	}).finally(() => { clearTimeout(timer); record.finishedAt = Date.now(); active.delete(agent); }) };
	operation.promise.catch(() => {});
	active.set(agent, operation); remember(record);
	return operation;
}

export function installManualCommand(engine, agent) {
	const register = ctx => {
		ctx.commands.register({ name: "compact", definitionId: "@deepseek-ai/dsh-command-compact", description: "Compact history now; continues after disconnect",
			handler(invocation) {
				const argument = invocation.rawInput.trim();
				const existing = active.get(agent);
				if (argument === "status") {
					const record = existing?.record ?? [...manualOperations.values()].reverse().find(r => r.session === String(agent.session.id)) ?? durableStatus(agent.session);
					return { kind: "success", text: record ? `Compaction ${record.id}: ${record.status} — ${record.phase}` : "No compaction job for this conversation." };
				}
				if (argument === "cancel") { existing?.cancel(); return { kind: "success", text: existing ? "Compaction cancellation requested." : "No running compaction." }; }
				if (argument) return { kind: "error", text: "Usage: /compact [status|cancel]" };
				try {
					const operation = startManualCompaction(engine, agent, invocation.signal, invocation.commandId);
					return { kind: "success", text: `Compaction ${existing ? "already running" : "started"}: ${operation.id}. Follow it in Jobs or use /compact status. It continues after disconnect.` };
				} catch (error) { return { kind: "error", text: error.message }; }
			} });
	};
	// A child injection supplies Cordis's service capability and preserves
	// the exact agent scope used for native command shadowing.
	agent.ctx?.inject?.(["commands"], register);
}

export function stopManualCompactions(engine) {
	const pending = [];
	for (const agent of engine.manualAgents) {
		const operation = active.get(agent);
		if (operation) { operation.cancel("DSH compaction plugin is stopping"); pending.push(operation.promise); }
	}
	return Promise.allSettled(pending);
}
