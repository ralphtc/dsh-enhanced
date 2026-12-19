// Consume typed host evidence only. Paths belong to the tool's execution world,
// so never resolve, normalize case or read them through this process's filesystem.
import { setTimeout as delay } from "node:timers/promises";
import { scopeKey } from "./recall.js";
import { createHash } from "node:crypto";

const hash = input => createHash("sha256").update(input).digest("hex").slice(0, 32);
const pathOK = p => typeof p === "string" && p.length <= 512 && p.trim().length > 0 && !/[\x00-\x1f]/.test(p);
const observations = new WeakMap();

export function observeVersion(target, observation, actor) {
	if (!actor?.agent || actor.parent !== undefined || typeof target?.targetKey !== "string") return;
	const list = observations.get(actor) ?? [];
	if (list.length >= 24) return;
	const version = observation?.version;
	if (observation?.kind !== "absent" && typeof version !== "string") return;
	list.push({path:target.displayPath, key:hash(target.targetKey),
		version:observation.kind === "absent" ? "deleted" : hash(version)});
	observations.set(actor, list);
}

// The same contract can be used by any tool that reports its verification scope.
// Require an explicit complete list. Dropping even one dependency is unsafe.
export function scopePaths(paths, dependencies = []) {
	if (!Array.isArray(paths) || !paths.length || !Array.isArray(dependencies) ||
		paths.length + dependencies.length > 16) return;
	const all = [...paths, ...dependencies];
	if (all.every(pathOK)) return [...new Set(all)];
}

export function revisions(exec, result) {
	const value = result.value;
	const read = ["read", "read_image"].includes(exec.name);
	const files = exec.name === "apply_patch" ?
		value?.operations?.flatMap(op => op.changes ?? []) ?? [] : [value];
	const observed = observations.get(exec) ?? [];
	observations.delete(exec);
	const records = new Map();
	for (const [i,file] of files.slice(0, 24).entries()) {
		if (!pathOK(file?.path)) continue;
		// Use canonical paths from the result. For a single file the backend
		// display path may differ from its canonical execution path.
		const version = observed.length === 1 && files.length === 1 ? observed[0] :
			observed[i]?.path === file.path ? observed[i] : undefined;
		const item = {path:file.path, action:read ? "inspected" : file.after === null ? "deleted" : "edited"};
		if (version) Object.assign(item, {key:version.key, version:version.version});
		if (typeof file.after === "string" && file.after.length <= 2_000_000) item.contentHash = hash(file.after);
		if (read && !version) continue;
		if (read && exec.name === "read") item.partial = file.offset !== 1 || file.lines?.length !== file.totalLines;
		records.set(item.path, item);
	}
	return [...records.values()];
}

export function resetRevisions(s) {
	s.revisions = new Map();
	s.unknownSince = -1;
	s.incomplete = false;
}

export function updateRevisions(s, record, seq) {
	const items = record.revisions ?? [];
	if (record.kind === "edit" && (!items.length || items.length < record.count)) s.unknownSince = seq;
	for (const item of items) {
		const old = s.revisions.get(item.path);
		const compared = old?.version && item.version && old.key === item.key;
		const same = item.contentHash && old?.contentHash && old.key === item.key ?
			item.contentHash === old.contentHash : compared && old.version === item.version;
		const read = item.action === "inspected";
		const changed = !same && (old || !read);
		const entry = { ...item, revision:same ? old.revision : (old?.revision ?? 0)+1,
			seen:seq, changed:changed ? seq : old?.changed ?? -1,
			inspected:read ? seq : same ? old.inspected : undefined,
			partial:read ? item.partial : same ? old.partial : undefined,
			previous:same ? old.previous : old?.seen };
		if (same && old.project && !item.project) entry.project=old.project;
		if (same && old.contentHash) entry.contentHash = old.contentHash;
		s.revisions.delete(item.path);
		s.revisions.set(item.path, entry);
		if (s.revisions.size > 64) {
			s.revisions.delete(s.revisions.keys().next().value);
			s.unknownSince = seq;
			s.incomplete = true;
		}
		if (changed && record.kind==="observed") {
			s.trigger = seq;
			s.lastEdit = seq;
			entry.untracked = true;
		}
		if (same && old.untracked) entry.untracked = true;
	}
}

export function ageOf(s, check, enabled) {
	if (check.superseded) return check.superseded;
	if (check.invalidScope) return "invalid or unavailable scope, coverage unknown";
	if (check.paths && !enabled) return "scope tracking disabled";
	if (check.start < 0) return "timing unknown";
	if (!check.paths && s.unconfirmed?.size && check.start>=s.lastEdit) return "current versions unconfirmed";
	if (!enabled || !check.paths) return check.start < s.lastEdit ? "stale after edit" : "no later tracked edit";
	if (s.unknownSince > check.start) return "scope uncertain after untracked change";
	for (const path of check.paths) {
		const item = s.revisions.get(path);
		if (!item || item.action === "deleted") return "scope has missing or unobserved paths";
		if (item.changed > check.start) return "stale after edit in scope";
	}
	if (check.paths.some(p=>s.unconfirmed?.has(p))) return "current version in scope unconfirmed";
	return check.known ? "no later tracked edit in scope" : "revision at check unknown";
}

export function artifactReport(s, limit = 12) {
	const lines = [];
	// A presentation is evidence of delivery even for binary artifacts that
	// never passed through a version-reporting tool. Never invent a version.
	const entries = [...s.revisions.values()];
	for (const [path,at] of s.deliveries) {
		if (!s.revisions.has(path)) entries.push({path,seen:at,action:"unobserved"});
	}
	const time = r => Math.max(r.seen, s.deliveries.get(r.path) ?? -1);
	entries.sort((a,b)=>time(b)-time(a));
	for (const r of entries.slice(0, limit)) {
		const delivered = s.deliveries.get(r.path);
		const delivery = delivered === undefined ? "" : " presented #" + delivered +
			(r.changed > delivered ? " [later revision]" : "");
		const label = JSON.stringify(r.path.length > 512 ? r.path.slice(0,511)+"…" : r.path);
		if (r.action === "unobserved") {
			lines.push(label + delivery + " [version unknown]");
			continue;
		}
		const checks = limit > 3 ? [...s.checks.values()].filter(c => c.paths?.includes(r.path)).map(c =>
			c.name + " #" + c.seq + " " + (c.status ?? "exit " + c.exit) + " (" + ageOf(s,c,true) + ")") : [];
		lines.push(label + " rev " + r.revision + " " + r.action + " #" + r.seen + delivery +
			(r.previous !== undefined ? " (previous #" + r.previous + ")" : "") +
			(r.inspected !== undefined ? " read" + (r.partial ? " in part" : "") + " #" + r.inspected : "") +
			(s.unconfirmed?.has(r.path) ? " [current version unconfirmed]" : "") +
			(r.untracked ? " [version changed outside tracked edits]" : "") +
			(checks.length ? "\n  " + checks.join("\n  ") : ""));
	}
	if (entries.length > limit || s.incomplete) lines.push("Partial inventory. Only recent observations are listed.");
	return lines;
}

// Only revisit native, versioned targets observed in this same local session,
// workspace and policy. Never substitute the plugin process's own filesystem.
export function observationScope(ctx,session) {
	try {
		const wd=ctx.get?.("workingDirectory");
		const cwd=wd?.get(session), policy=scopeKey(ctx,session);
		if (cwd && policy && typeof wd.host==="function" && !wd.host(session))
			return hash(JSON.stringify([policy,cwd]));
	} catch { /* optional host services */ }
}

export async function revalidate(ctx,session,state,signal,retryReads=true) {
	const unconfirmed=new Set(state.revisions.keys()), changed=[];
	const owner=observationScope(ctx,session);
	const fs=owner && ctx.get("fs");
	if (!fs || signal?.aborted) return {changed,unconfirmed};
	const cwd=ctx.get("workingDirectory").get(session);
	const pending=[...state.revisions.values()].reverse().filter(r=>
		r.owner===owner && r.key && r.version && r.seen>(state.boundary??-1));
	const controller=new AbortController();
	const stop=()=>controller.abort();
	signal?.addEventListener("abort",stop,{once:true});
	const timer=setTimeout(stop,500);
	const seq=session.seq;
	const active=()=>!controller.signal.aborted && session.seq===seq && observationScope(ctx,session)===owner;
	const retried=new Set();
	async function worker() {
		while (pending.length && active()) {
			const r=pending.shift();
			try {
				const target=await fs.resolve(r.path,{cwd,signal:controller.signal});
				if (!active() || hash(target.targetKey)!==r.key || fs.processPath(target)!==r.path) continue;
				const info=await fs.stat(target,controller.signal);
				if (!active()) return;
				if (info!==undefined && (info?.type!=="file" || typeof info.version!=="string")) continue;
				const version=info ? hash(info.version) : "deleted";
				if (version!==r.version) changed.push({path:r.path,key:r.key,owner,version,action:info?"changed":"deleted"});
				unconfirmed.delete(r.path);
			} catch (error) {
				// Retrying a read re-resolves and validates its target. Retries
				// share the original deadline, and never include access errors.
				if (!retryReads || !active() || retried.has(r.path) ||
					!["EAGAIN","EBUSY","ETIMEDOUT","EINTR"].includes(error?.code) || error.retryAfterMs!=null) continue;
				retried.add(r.path);
				await delay(40,undefined,{signal:controller.signal}).catch(()=>{});
				if (active()) pending.push(r);
			}
		}
	}
	try {
		await Promise.race([
			new Promise(resolve=>controller.signal.addEventListener("abort",resolve,{once:true})),
			Promise.all(Array.from({length:4},worker))
		]);
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort",stop);
	}
	if (session.seq!==seq || observationScope(ctx,session)!==owner) return {changed:[],unconfirmed:new Set(state.revisions.keys())};
	return {changed,unconfirmed};
}
