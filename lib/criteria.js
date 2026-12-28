// Associations are explicit session records. Never infer acceptance from
// wording, task completion, tool output prose or file names.
import { statuses } from "./outcomes.js";
import { ageOf } from "./artifacts.js";

const items = text => (text??"").split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
const checkAt = (s,id) => [...s.checks.values()].find(c=>c.seq===id);
const usage = "Use /criteria set TEXT, add TEXT, edit C1 TEXT, exclude TEXT, link C1 #42, unlink C1 or clear.";

export function criterionChange(s,input,prefs) {
	if (input==="clear") return {kind:"criteria",criteria:"",exclusions:""};
	if (!prefs.tasks) throw Error("Enable task tracking in General settings first.");
	const lines=items(s.criteria);
	const link=/^(link|unlink) C?([1-9]\d*)(?:\s+(.+))?$/i.exec(input);
	if (link) {
		const index=Number(link[2])-1;
		if (!lines[index] || index>=16) throw Error("Choose a criterion shown by /criteria.");
		const ids=[];
		if (link[1].toLowerCase()==="link") {
			if (!prefs.evidence || prefs.coverage===false) throw Error("Enable evidence and criterion links in General settings.");
			if (!/^#?\d+(?:[ ,]+#?\d+){0,3}$/.test(link[3]??"")) throw Error("Link one to four check numbers, e.g. /criteria link C1 #42 #48.");
			for (const raw of link[3].split(/[ ,]+/)) {
				const id=Number(raw.replace("#",""));
				if (!checkAt(s,id)) throw Error("Choose a recent check number shown by /criteria.");
				if (!ids.includes(id)) ids.push(id);
			}
		} else if (link[3]) throw Error(usage);
		return {kind:"criterion-links",index,ids,pinned:s.pinned};
	}
	const edit=/^edit C?([1-9]\d*)\s+([^\r\n]+)$/i.exec(input);
	const match=/^(set|add|exclude)\s+([\s\S]+)$/.exec(input);
	if (!match && !edit) throw Error(usage);
	const result={kind:"criteria",criteria:s.criteria??"",exclusions:s.exclusions??""};
	if (edit) {
		const index=Number(edit[1])-1;
		if (!lines[index]) throw Error("Unknown criterion. Use /criteria to see the list.");
		lines[index]=edit[2].trim();
		result.criteria=lines.join("\n");
	} else if (match[1]==="exclude") result.exclusions=match[2];
	else {
		result.criteria=match[1]==="set" ? match[2] : [...lines,...items(match[2])].join("\n");
		if (match[1]==="set") result.replace=true;
	}
	if (result.criteria.length>800 || result.exclusions.length>800 || items(result.criteria).length>16)
		throw Error("Use up to 16 criteria, 800 characters total and 800 for exclusions.");
	return result;
}

export function foldCriteria(s,d,seq) {
	if (d.kind==="criteria") {
		const lines=items(d.criteria), old=items(s.criteria);
		if (d.replace || s.exclusions!==d.exclusions) s.links.clear();
		for (const i of s.links.keys()) if (lines[i]!==old[i]) s.links.delete(i);
		return;
	}
	if (d.pinned!==s.pinned || !items(s.criteria)[d.index] || !Array.isArray(d.ids) || d.ids.length>4) return;
	const checks=d.ids.map(id=>checkAt(s,id));
	if (checks.some(c=>!c)) return;
	if (!checks.length) s.links.delete(d.index);
	else s.links.set(d.index,checks);
	s.trigger=seq;
}

// Share the original check object with the recent list until eviction. Only
// explicit links (16 x 4 at most) keep references. Replay rebuilds this index.
export function activeChecks(s, keep=true) {
	const all=new Set(s.checks.values());
	if (keep) for (const checks of s.links.values()) for (const check of checks) all.add(check);
	return all;
}

export function followRetry(s,check) {
	if (!check.key) return;
	for (const checks of s.links.values()) {
		for (const [index,prior] of checks.entries()) {
			if (prior.identity!==check.identity || prior.start>=check.start) continue;
			checks[index]=check;
			s.trigger=check.seq;
		}
	}
}

function outcome(s,check,settings) {
	if (settings.keepLinked===false && !checkAt(s,check.seq))
		return {status:"unknown",seq:check.seq,reason:"outside recent history"};
	const age=ageOf(s,check,settings.artifacts!==false);
	let status="unknown";
	if (check.superseded) status=check.retryOutcome ?? "unknown";
	else if (age.startsWith("stale") || (check.known && age.includes("missing"))) status="outdated";
	else if (check.status==="failed" || (Number.isInteger(check.exit) && check.exit!==0)) status="failed";
	else if (!check.invalidScope && check.start>=0) {
		if (["blocked","cancelled","timed out","unavailable","partial","unknown"].includes(check.status)) status=check.status;
		else if (check.status==="passed" || check.exit===0) {
			if (age==="no later tracked edit in scope") status="check passed";
			else if (age==="no later tracked edit") status="partial";
		}
	}
	const changed=check.paths?.find(p=>s.revisions.get(p)?.changed>check.start);
	const reason=!check.superseded && ["blocked","cancelled","timed out","unavailable"].includes(status) ? "execution "+status : status==="failed" && !check.superseded && Number.isInteger(check.exit) ? "exit "+check.exit :
		age==="stale after edit in scope" && changed ? age+" ("+changed+")" :
		status==="partial" && check.optional ? "exit 0, optional check may have been skipped" :
		status==="partial" && !check.paths ? "no declared scope" : age;
	return {status,reason,seq:check.seq,name:check.name,exit:check.superseded ? undefined : check.exit,
		callId:check.retryId ?? check.callId,at:check.at};
}

export function coverageRows(s,settings) {
	if (!s.criteria || !settings.tasks || !settings.evidence || settings.coverage===false) return [];
	return items(s.criteria).slice(0,16).map((line,i)=>{
		const results=(s.links.get(i)??[]).map(check=>outcome(s,check,settings));
		const status=statuses.find(label=>results.some(r=>r.status===label)) ?? "unlinked";
		return {id:"C"+(i+1),line,status,results};
	});
}

export function coverageLines(s,settings,full) {
	if (!full && !s.links.size) return [];
	const out=[];
	for (const {id,line,status,results} of coverageRows(s,settings)) {
		if (!full && status==="check passed") continue;
		const refs=results.map(r=>"#"+r.seq+(full?" "+r.status+" ("+JSON.stringify(r.reason.slice(0,150))+")":"")).join(", ");
		out.push(id+" "+(full?JSON.stringify(line)+" — ":"")+status+(refs?" ("+refs+")":""));
	}
	if (!out.length) return [];
	if (full && items(s.criteria).length>16) out.push("Only the first 16 criteria can be linked.");
	return [full?"Criterion evidence. Unscoped successes are partial. Link checks with /criteria link C1 #42.":"Criterion gaps in pinned line order",...out];
}
