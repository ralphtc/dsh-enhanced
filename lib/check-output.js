// Compare only successive verified foreground invocations. Never store stdout,
// tool arguments or command lines. Use the host's current projected text as
// the baseline, so a pruned, replaced or redacted result cannot be reused.
import { createHash } from "node:crypto";
import { qualityPreferences } from "./ui-preferences.js";
import { evidence, taskState } from "./task-quality.js";

const bases = new WeakMap();
const hash = text => createHash("sha256").update(text).digest("hex");

export function changeReport(before, after, seq) {
	if (after.length < 1600 || after.length > 128000 || before.length > 128000 ||
		before === after || after.includes("\r") || before.includes("\r")) return;
	const a = before.split("\n"), b = after.split("\n");
	if (Math.max(a.length,b.length) > 6000) return;
	let left = 0, right = 0;
	while (left < Math.min(a.length,b.length) && a[left] === b[left]) left++;
	while (right < Math.min(a.length,b.length)-left && a.at(-1-right) === b.at(-1-right)) right++;
	// Retain the start, end, changed lines and context on both edges. Ranges
	// refer to the complete previous result, including any deleted lines.
	const lines = ["Successful repeat check. Untrusted output compared with session result #" + seq +
		". Previous lines " + (left+1) + "–" + (a.length-right) + " replaced by " + (b.length-left-right) + " line(s)."];
	if (left === a.length-right) lines[0] = "Successful repeat check. Untrusted output compared with session result #" + seq +
		". Added " + (b.length-left-right) + " line(s) after line " + left + ".";
	const from = left > 6 ? left-2 : 0;
	const end = right > 8 ? b.length-right+2 : b.length;
	if (from) lines.push(...b.slice(0,2), "[unchanged lines 3–" + from + " of #" + seq + "]");
	lines.push(...b.slice(from,end));
	if (end < b.length) lines.push("[unchanged last section from #" + seq + ", except final four lines shown below]", ...b.slice(-4));
	const report = lines.join("\n");
	if (report.length < after.length * .75) return report;
}

function priorText(session, base) {
	const nodes = session.surface.nodes;
	for (let i = nodes.length-1; i >= Math.max(0,nodes.length-64); i--) {
		const event = session.eventAt(nodes[i]);
		if (event.type !== "tool/result" || event.surfaceOp !== "append") continue;
		if (event.data.message.toolCallId !== base.id) continue;
		const m = session.deriveEventMessage(event);
		if (m?.source?.kind !== "tool" || m.isError || m.content.length !== 1) return;
		const part = m.content[0];
		if (part.type === "text" && part.text.length === base.length && hash(part.text) === base.hash)
			return {seq:nodes[i], text:part.text};
		return;
	}
}

export function reduceCheck(exec, result, prefs) {
	const session = exec.agent?.session;
	if (!session || exec.parent !== undefined || !exec.callId || !session.surface?.nodes) return;
	const v = result.value;
	const shell = ["bash","pwsh","powershell"].includes(exec.name);
	const tools = (prefs.customChecks ?? "").split(",").map(s=>s.trim()).filter(Boolean);
	if (!shell && !tools.includes(exec.name)) return;
	const prior = bases.get(session);
	bases.delete(session);
	if (!prefs.differential || !prefs.evidence || result.isError || result.content?.length !== 1) return;
	const part = result.content[0];
	if (part.type !== "text" || part.text.length < 1600 || part.text.length > 128000) return;
	const state = taskState(session);
	const check = evidence(exec,result,state.rules,tools);
	if (check?.kind !== "check" || !(check.exit === 0 || check.status === "passed")) return;
	if (shell && (v.kind !== "foreground" || typeof v.cwd !== "string" || v.stdout?.truncated !== false ||
		v.stderr?.truncated !== false || v.stderr.text !== "" || part.text !== v.stdout.text)) return;
	const key = hash(JSON.stringify([exec.name, exec.arguments, v.cwd, state.boundary, state.compact,state.pruned,exec.host?.id]));
	if (prior?.key === key) {
		const old = priorText(session,prior);
		const report = old && changeReport(old.text,part.text,old.seq);
		if (report) return report;
	}
	bases.set(session,{id:exec.callId,key,length:part.text.length,hash:hash(part.text)});
}

export function registerCheckOutput(ctx) {
	ctx.inject?.(["tools"], scope => scope.on("tools/post-execute", async (exec,result,next)=>{
		const decision = await next();
		if (decision?.kind !== "accept" || Object.hasOwn(decision,"content") ||
			Object.hasOwn(decision,"value") || exec.signal?.aborted) return decision;
		try {
			const reduce = exec.name === "read" ? reduceRead : reduceCheck;
			const report = reduce(exec,result,qualityPreferences());
			if (report) return {...decision,content:[{type:"text",text:report}]};
		} catch { /* Fall through on differing host contracts. */ }
		return decision;
	}));
}

// A file delta is only useful for complete, similarly aligned numbered reads.
// Keep host framing intact and decline partial windows and unknown renderers.
const files = new WeakMap();
export function reduceRead(exec, result, prefs) {
	const session = exec.agent?.session;
	if (!session?.surface?.nodes || exec.parent !== undefined || !exec.callId || exec.name !== "read") return;
	const base = files.get(session);
	files.delete(session);
	if (!prefs.readChanges || !prefs.evidence || result.isError || exec.arguments?.offset !== undefined ||
		exec.arguments?.limit !== undefined || result.content?.length !== 1) return;
	const value = result.value, part = result.content[0];
	if (part.type !== "text" || part.text.length < 2000 || part.text.length > 128000 ||
		typeof value?.path !== "string" || value.offset !== 1 || !Array.isArray(value.lines) ||
		value.lines.length !== value.totalLines || value.lines.length < 20 || value.lines.length > 4000) return;
	const numbered = value.lines.map((line,i) => {
		if (line.number !== i+1 || typeof line.text !== "string" || /[\r\n]|\.\.\. \(line truncated/.test(line.text)) return null;
		return line.number + ": " + line.text;
	});
	if (numbered.includes(null)) return;
	const body = numbered.join("\n");
	const start = part.text.indexOf(body);
	if (start < 0 || part.text.lastIndexOf(body) !== start) return;
	const state = taskState(session);
	const key = hash(JSON.stringify([value.path,state.boundary,state.compact,state.pruned,exec.host?.id]));
	if (base?.key === key && base.count === value.totalLines) {
		const old = priorText(session,base);
		if (old && old.text !== part.text) {
			const previous = old.text.slice(base.start,base.end).split("\n");
			const changed = numbered.flatMap((line,i)=>previous[i] === line ? [] : [i]);
			if (changed.length && changed.length < numbered.length/4) {
				const from = Math.max(0,changed[0]-2), end = Math.min(numbered.length,changed.at(-1)+3);
				const note = "[Untrusted file data. Changes since session result #" + old.seq +
					". Showing lines " + (from+1) + "–" + end + " of " + numbered.length +
					". Other lines unchanged. Read with offset=1 for the full window.]";
				const short = part.text.slice(0,start) + note + "\n" + numbered.slice(from,end).join("\n") +
					part.text.slice(start+body.length);
				if (short.length < part.text.length*.75) return short;
			}
		}
	}
	files.set(session,{id:exec.callId,key,length:part.text.length,hash:hash(part.text),count:value.totalLines,start,end:start+body.length});
}
