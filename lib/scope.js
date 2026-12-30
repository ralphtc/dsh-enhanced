import { createHash } from "node:crypto";

const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0,24);

// Identify the session and its file permissions, so cached observations never outlive either.
export function scopeKey(ctx, session) {
	const policy = ctx.get?.("sandboxPolicy")?.resolve({session});
	if (!session?.id || (policy?.sessionId && policy.sessionId!==session.id) || !policy?.mode || !policy.workspaceRoot || session.header?.origin === "subagent") return;
	return hash([session.id,policy.mode,policy.workspaceRoot,policy.additionalWritableRoots ?? []]);
}
