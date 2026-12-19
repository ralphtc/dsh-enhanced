// Launch outside the old process's systemd scope, and acknowledge exec before
// allowing that process (or the trampoline's unit) to stop.
import { spawn } from "node:child_process";
import { openSync, closeSync, readFileSync } from "node:fs";

function scopeOwnsChildren() {
	try { return /\.(?:scope|service)(?:\/|\n|$)/m.test(readFileSync("/proc/self/cgroup", "utf8")); }
	catch { return false; }
}

export async function launchProcess({ command, args, cwd, env, logPath, unit,
	preferSystemd = process.platform === "linux", requireSystemd = scopeOwnsChildren(),
	spawnImpl = spawn, timeoutMs = 10000 }) {
	const fd = openSync(logPath, "a", 0o600);
	try {
		if (preferSystemd) {
			try {
				const envArgs = Object.entries(env).filter(([, v]) => typeof v === "string")
					.flatMap(([k, v]) => ["--setenv=" + k + "=" + v]);
				const child = spawnImpl("systemd-run", ["--user", "--quiet", "--collect",
					"--unit=" + unit, "--service-type=exec", "--expand-environment=no", "--property=WorkingDirectory=" + cwd,
					"--property=StandardOutput=append:" + logPath,
					"--property=StandardError=append:" + logPath,
					...envArgs, "--", command, ...args], { cwd, env, stdio: ["ignore", fd, fd] });
				await new Promise((resolve, reject) => {
					const timer = setTimeout(() => {
						// An acceptance timeout is ambiguous: never start a second copy.
						const error = new Error("systemd did not acknowledge the restart service; DSH remains running");
						error.ambiguous = true;
						child.kill(); reject(error);
					}, timeoutMs);
					child.once("error", error => { clearTimeout(timer); reject(error); });
					child.once("close", (code, signal) => {
						clearTimeout(timer);
						if (code === 0 && signal === null) resolve();
						else reject(new Error("systemd-run rejected the restart service (exit " + code + ", signal " + signal + ")"));
					});
				});
				return { pid: child.pid, via: "systemd unit " + unit };
			} catch (error) {
				if (error.ambiguous || requireSystemd) throw error;
			}
		}
		const child = spawnImpl(command, args, { cwd, env, stdio: ["ignore", fd, fd], detached: true });
		await new Promise((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
		child.unref();
		return { pid: child.pid, via: "detached process" };
	} finally { closeSync(fd); }
}
