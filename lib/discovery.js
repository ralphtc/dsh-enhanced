// Summarize declarations, never execute or retain project-provided script bodies.
// Use only complete observations. A dependency, directory or filename alone
// cannot establish that a particular test exists, ran, or covers a change.
const slash=path=>path.replaceAll("\\","/");
const script=/^(?:test|lint|check|build|typecheck|type-check|validate|verify)(?::[a-z0-9_-]{1,24})?$/;
const manifests=new Set(["package.json","Cargo.toml","go.mod","pyproject.toml","Makefile","GNUmakefile","pom.xml","build.gradle","build.gradle.kts","composer.json"]);
const dir=path=>slash(path).slice(0,slash(path).lastIndexOf("/")+1);
export function discover(path,text) {
	const file=slash(path).split("/").pop();
	if (!manifests.has(file) || !text || text.length>131072) return;
	const unique=items=>[...new Set(items)].slice(0,8);
	if (file==="package.json" || file==="composer.json") {
		let data;
		try { data=JSON.parse(text); } catch { return; }
		if (!data?.scripts || typeof data.scripts!=="object" || Array.isArray(data.scripts)) return;
		const manager=file==="composer.json"?"composer":/^(npm|pnpm|yarn|bun)@\d/.exec(data.packageManager)?.[1];
		const names=Object.keys(data.scripts).filter(key=>script.test(key) &&
			typeof data.scripts[key]==="string" && data.scripts[key].trim() &&
			!/no test specified|^\s*(?:echo|true|exit|:)(?:\s|$)/i.test(data.scripts[key]));
		return {basis:manager?"declared scripts":"script names only, runner unknown",checks:unique(names.map(k=>manager?manager+" run "+k:k))};
	}
	if (file.endsWith("akefile")) {
		const targets=[...text.matchAll(/^([a-z][a-z0-9_-]{0,30})\s*:(?!=)/gm)].map(m=>m[1]).filter(k=>script.test(k));
		return {basis:"possible Make targets",checks:unique(targets.map(k=>"make "+k))};
	}
	const checks=file==="pyproject.toml" ? [
		...(/^\[tool\.pytest(?:\.ini_options)?\]/m.test(text)?["pytest"]:[]),
		...(/^\[tool\.ruff(?:\.lint)?\]/m.test(text)?["ruff check"]:[]),
		...(/^\[tool\.mypy\]/m.test(text)?["mypy"]:[])]
		: file==="go.mod" && /^module\s+\S/m.test(text)?["go test ./...","go vet ./..."]
		: file==="Cargo.toml" && /^\[(?:workspace|package)\]/m.test(text)?["cargo check","cargo test"]
		: file==="pom.xml" && /<project[\s>]/.test(text)?["mvn test"]
		: file.startsWith("build.gradle") && /\btest\b/.test(text)?["gradle test"]:[];
	return {basis:"conventions, availability unknown",checks};
}

export function annotateDiscovery(data,value,prefs) {
	if (!prefs.discovery || !data.revisions) return;
	const files=data.kind==="edit" && Array.isArray(value?.operations) ?
		value.operations.flatMap(op=>op.changes??[]) : [value];
	for(const rev of data.revisions) {
		if (rev.partial || !manifests.has(slash(rev.path).split("/").pop())) continue;
		const file=files.find(f=>f?.path===rev.path);
		let text=file?.after;
		if (rev.action==="inspected" && file?.lines?.length<=4000 && file.offset===1 &&
			file.lines.length===file.totalLines && file.lines.every((l,i)=>l.number===i+1 &&
				typeof l.text==="string" && !l.text.includes("... (line truncated"))) text=file.lines.map(l=>l.text).join("\n");
		const found=discover(rev.path,text);
		if (found?.checks.length) rev.project=found;
	}
}

export function suggestions(state,full=false) {
	const roots=[...state.revisions.values()].filter(r=>manifests.has(slash(r.path).split("/").pop()) && r.action!=="deleted")
		.sort((a,b)=>dir(b.path).length-dir(a.path).length);
	const projects=roots.filter(r=>r.project && r.seen>(state.boundary??-1) &&
		r.seen>state.unknownSince && !state.unconfirmed?.has(r.path));
	const near=new Set();
	for(const path of state.files) {
		const first=roots.find(p=>slash(path).startsWith(dir(p.path)));
		if(first) for(const p of projects) if(dir(first.path)===dir(p.path)) near.add(p);
	}
	const rows=(full?projects:[...near]).slice(0,full?12:3);
	if (!rows.length) return [];
	return ["Possible checks from observed manifests. Review scope and permissions. Nothing run or verified.",
		...rows.map(p=>JSON.stringify(p.path.slice(-220))+" ("+p.project.basis+"): "+p.project.checks.join(", "))];
}
