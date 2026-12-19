// Runs outside the dying DSH scope. Start the replacement only after the old
// PID releases its ports, and keep this unit alive until systemd acknowledges
// the replacement's own unit. Never claim success merely because spawn returned.
import { unlinkSync, appendFileSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { launchProcess } from "./restart-process.js";

const envNum = (name, fallback) => {
	const value = Number(process.env[name]);
	return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
};
const [pidText, logPath, ...dshArgs] = process.argv.slice(2);
const oldPid = Number(pidText);
if (!Number.isInteger(oldPid) || oldPid <= 0 || !logPath || !dshArgs.length) {
	writeSync(2, "restart trampoline: expected <oldPid> <logPath> <dshArgv...>\n");
	process.exit(2);
}
const log = text => { try { appendFileSync(logPath, "[restart] " + text + "\n"); } catch {} };
const alive = () => {
	try { process.kill(oldPid, 0); return true; }
	catch (error) { return error.code !== "ESRCH"; }
};
const start = Date.now();
const minMs = envNum("DSH_ENHANCED_TRAMP_MIN_MS", 2500);
const maxMs = envNum("DSH_ENHANCED_TRAMP_MAX_MS", 45000);
const stepMs = envNum("DSH_ENHANCED_TRAMP_STEP_MS", 250);
log("trampoline started: old pid " + oldPid + " — waiting for it to exit and release its ports");
while (alive() || Date.now() - start < minMs) {
	if (Date.now() - start >= maxMs) {
		log("ERROR: old pid still alive at the deadline; no replacement was launched (avoids duplicate servers)");
		process.exit(1);
	}
	await new Promise(resolve => setTimeout(resolve, stepMs));
}
if (process.env.DSH_ENHANCED_PERMIT) {
	if (!/^[a-f0-9-]{36}$/.test(process.env.DSH_ENHANCED_PERMIT)) process.exit(1);
	try { unlinkSync(logPath+"."+process.env.DSH_ENHANCED_PERMIT); }
	catch { log("No final restart confirmation. Replacement cancelled."); process.exit(1); }
	delete process.env.DSH_ENHANCED_PERMIT;
}
log("old process gone after " + (Date.now() - start) + " ms; starting the replacement");
try {
	const result = await launchProcess({
		command: process.execPath, args: dshArgs, cwd: process.cwd(),
		env: { ...process.env }, logPath,
		unit: "dsh-replacement-" + oldPid + "-" + randomUUID().slice(0, 8),
		// The parent sets this only for direct launches on non-systemd hosts.
		...(process.env.DSH_ENHANCED_DIRECT_RESTART === "1" ? { preferSystemd: false } : {})
	});
	log("replacement accepted via " + result.via + " (launcher pid " + result.pid + ")");
} catch (error) {
	log("ERROR: replacement could not start: " + error.message);
	process.exitCode = 1;
}
