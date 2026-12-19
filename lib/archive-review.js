// Directory-only by default. The explicit package check can collect metadata
// for bounded extraction in memory. Never forward entry names to the model.
const budget = 4 * 1024 * 1024;
const endSize = 22;
const maxComment = 65535;

export function entryFinding(name) {
	const path = name.replaceAll("\\","/").toLowerCase();
	const parts = path.split("/");
	const base = parts.at(-1);
	if (/^(?:\/|[a-z]:)/.test(path) || path.includes("\0") || parts.includes("..")) return "unsafe paths";
	if (/^(?:login data|cookies|cookies\.sqlite|logins\.json|key4\.db|\.netrc|\.npmrc|id_(?:rsa|dsa|ecdsa|ed25519)|\.env(?:\..+)?|credentials(?:\.(?:json|md|txt|csv|ini))?|passwords?\.(?:txt|csv)|[^/]+\.(?:p12|pfx|key))$/.test(base)
		&& !/^\.env\.(?:example|sample|template|dist)$/.test(base)) return "possible secrets";
	if (parts.some(p=>/^(?:\.aws|\.ssh|\.gnupg|\.?chrome[-_]profile|browser[-_]profile|\.chrome-home|user data|firefox-profile)$/.test(p))) return "private profiles";
	if (parts.some(p=>/^(?:node_modules|\.git|\.cache|__pycache__|\.venv|\.pytest_cache|\.npm(?:-cache|-logs)?|\.dsh-[a-z0-9_-]+|\.playwright|\.turbo)$/.test(p)) || /\.(?:tmp|log|pyc)$/.test(base)) return "development files";
}

export async function archiveReview(size, read, collect) {
	const unchecked = reason=>({text:"ZIP directory unchecked ("+reason+"). Inspect before sharing."});
	if (!Number.isSafeInteger(size) || size < endSize) return unchecked("incomplete");
	const start = Math.max(0,size-maxComment-endSize);
	const tail = Buffer.from(await read(start,size-start));
	if (tail.length!==size-start) return unchecked("short read");
	let e=tail.length-endSize;
	for (;e>=0;e--) if (tail.readUInt32LE(e)===0x06054b50 && e+endSize+tail.readUInt16LE(e+20)===tail.length) break;
	if (e<0) return unchecked("end marker missing");
	const entries=tail.readUInt16LE(e+10), length=tail.readUInt32LE(e+12), offset=tail.readUInt32LE(e+16);
	if (tail.readUInt32LE(e+4) || tail.readUInt16LE(e+8)!==entries || entries>20000 || length>budget || offset+length!==start+e)
		return unchecked("large, multipart, ZIP64 or invalid bounds");
	const dir=offset>=start ? tail.subarray(offset-start,e) : Buffer.from(await read(offset,length));
	if (dir.length!==length) return unchecked("short directory");
	const counts=new Map();
	const add=reason=>counts.set(reason,(counts.get(reason)??0)+1);
	let pos=0;
	for(let i=0;i<entries;i++) {
		if(pos+46>length || dir.readUInt32LE(pos)!==0x02014b50) return unchecked("invalid entry");
		const n=dir.readUInt16LE(pos+28);
		const next=pos+46+n+dir.readUInt16LE(pos+30)+dir.readUInt16LE(pos+32);
		if (!n || next>length || dir.readUInt32LE(pos+42)+30+n+dir.readUInt32LE(pos+20)>offset) return unchecked("invalid record bounds");
		const name=dir.subarray(pos+46,pos+46+n);
		const finding=entryFinding(name.toString("utf8"));
		collect?.({name,flags:dir.readUInt16LE(pos+8),method:dir.readUInt16LE(pos+10),crc:dir.readUInt32LE(pos+16),
			packed:dir.readUInt32LE(pos+20),size:dir.readUInt32LE(pos+24),start:dir.readUInt32LE(pos+42),
			attributes:dir.readUInt32LE(pos+38),disk:dir.readUInt16LE(pos+34)});
		if (finding) add(finding);
		if ((dir.readUInt32LE(pos+38)>>>28)===10) add("symbolic links");
		if (dir[pos+8]&1) add("encrypted entries");
		pos=next;
	}
	if (pos!==length) return unchecked("unexpected count");
	const review=[...counts].map(([reason,count])=>count+" "+reason).join(", ");
	return {offset,review,sensitive:["unsafe paths","private profiles","possible secrets"].some(k=>counts.has(k)),
		text:entries+" ZIP entries (directory only, contents and CRC unchecked)."+(review?" Review before sharing: "+review+".":"")};
}
