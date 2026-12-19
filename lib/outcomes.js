// Closed vocabulary only. Never treat an error message as evidence of execution.
export function failureOutcome(error) {
	switch (error?.code) {
		case "TOOL_NOT_STARTED": case "ABORTED_BEFORE_DISPATCH": return "not started";
		case "TOOL_OUTCOME_UNKNOWN": case "OUTCOME_UNCERTAIN": case "ECONNRESET":
		case "BACKEND_DISCONNECTED": return "uncertain";
		case "TOOL_TIMEOUT": case "TIMEOUT": case "ETIMEDOUT": return "timed out";
		case "APPROVAL_CANCELLED": case "ABORTED": case "ABORT_ERR": case "CANCELLED": return "cancelled";
		case "FS_SANDBOX_DENIED": case "APPROVAL_REJECTED": case "DENIED": case "EACCES": case "EPERM": return "blocked";
		case "APPROVAL_UNAVAILABLE": case "TOOL_CONTEXT_UNAVAILABLE": case "HOST_UNSUPPORTED":
		case "UNKNOWN_TOOL": case "HOST_UNAVAILABLE": return "unavailable";
		case "FS_NOT_OBSERVED": case "FS_STALE_VERSION": return "reread required";
		case "BAD_ARGS": case "INVALID_ARGUMENT": case "INVALID_PARAMS": case "STALE_REF":
		case "STALE_OBSERVATION": case "STALE_SCREENSHOT": case "INVALID_ARGS": return "invalid input";
		case "EBUSY": case "EAGAIN": case "EINTR": return "temporary error";
		case "TEST_FAILURE": return "failed";
	}
	if (error?.name==="AbortError") return "cancelled";
	if (error?.name==="ToolArgsError") return "invalid input";
	return "unknown";
}

export const guidance = Object.freeze({
	"not started":"not started, verify prerequisites before trying again",
	uncertain:"outcome uncertain, inspect current state before repeating any action",
	"timed out":"timed out, outcome uncertain, inspect current state before repeating any action",
	cancelled:"cancelled, no automatic retry",
	blocked:"denied, respect the existing permission decision",
	unavailable:"unavailable, check the active host and capabilities",
	"reread required":"read the current file and reconcile changes before editing",
	"invalid input":"invalid input, check arguments and the current target",
	"temporary error":"temporary failure, only retry known safe reads"
});

export const statuses = ["failed","outdated","uncertain","timed out","unknown","not started",
	"cancelled","blocked","unavailable","reread required","invalid input","temporary error","partial","check passed"];
