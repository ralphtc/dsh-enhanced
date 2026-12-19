import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launchProcess } from "../lib/restart-process.js";

const tmp = mkdtempSync(join(tmpdir(), "dshe-launch-"));
const options = { command: process.execPath, args: ["-e", ""], cwd: tmp,
  env: { PATH: process.env.PATH, EXACT: "quotes ' and spaces\nand newline" },
  logPath: join(tmp, "restart.log"), unit: "dsh-enhanced-test-" + process.pid,
  preferSystemd: true, requireSystemd: true };
const child = () => Object.assign(new EventEmitter(), { pid: 123, unref() {}, kill() {} });

test("waits for manager acceptance; preserves literal arguments without a shell", async () => {
  const processChild = child();
  let captured;
  let settled = false;
  const pending = launchProcess({ ...options, args: ["-e", "", "a ' b"],
    spawnImpl: (...args) => { captured = args; return processChild; } }).then(value => { settled = true; return value; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(captured[0], "systemd-run");
  assert(captured[1].includes("--service-type=exec"));
  assert(captured[1].includes("--setenv=EXACT=" + options.env.EXACT));
  assert.deepEqual(captured[1].slice(-5), ["--", process.execPath, "-e", "", "a ' b"]);
  processChild.emit("close", 0, null);
  assert.equal((await pending).via, "systemd unit " + options.unit);
});

test("manager rejection leaves caller alive instead of reporting a replacement", async () => {
  const c = child(); let launches = 0;
  const pending = launchProcess({ ...options, spawnImpl: () => { launches++; return c; } });
  c.emit("close", 1, null);
  await assert.rejects(pending, /rejected/);
  assert.equal(launches, 1, "a process in a supervised scope cannot safely fall back into that scope");
});

test("unavailable manager falls back on ordinary hosts and waits for spawn", async () => {
  const managed = child(), direct = child(); let count = 0;
  const pending = launchProcess({ ...options, requireSystemd: false,
    spawnImpl: () => ++count === 1 ? managed : direct });
  managed.emit("error", Object.assign(new Error("missing manager"), { code: "ENOENT" }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count, 2);
  direct.emit("spawn");
  assert.equal((await pending).via, "detached process");
});

test("ambiguous acceptance timeout never starts a duplicate replacement", async () => {
  let count = 0;
  await assert.rejects(launchProcess({ ...options, requireSystemd: false, timeoutMs: 20,
    spawnImpl: () => { count++; return child(); } }), /did not acknowledge/);
  assert.equal(count, 1);
});

test("direct exec failure is propagated before old DSH can shut down", async () => {
  const c = child();
  const pending = launchProcess({ ...options, preferSystemd: false, spawnImpl: () => c });
  c.emit("error", new Error("exec refused"));
  await assert.rejects(pending, /exec refused/);
});

test("real user-manager acknowledgement and replacement execution", {
  skip: process.env.DSH_ENHANCED_TEST_SYSTEMD !== "1"
}, async () => {
  const marker = join(tmp, "systemd-replacement-ran");
  const literal = "literal $HOME ' quotes and %u";
  await launchProcess({ ...options, env: { ...process.env, EXACT: options.env.EXACT }, args: ["-e",
    "require('node:fs').writeFileSync(" + JSON.stringify(marker) + ", JSON.stringify({ args: process.argv.slice(1), env: process.env.EXACT }))",
    literal, ""] });
  const until = Date.now() + 5000;
  while (!existsSync(marker) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 50));
  assert(existsSync(marker), "systemd accepted and executed the harmless replacement");
  assert.deepEqual(JSON.parse(readFileSync(marker, "utf8")), { args: [literal, ""], env: options.env.EXACT });
});

test("real managed trampoline hands replacement to an independent surviving unit", {
  skip: process.env.DSH_ENHANCED_TEST_SYSTEMD !== "1"
}, async () => {
  const marker = join(tmp, "managed-chain-survived");
  const trampoline = fileURLToPath(new URL("../lib/restart-trampoline.js", import.meta.url));
  await launchProcess({ ...options, unit: options.unit + "-chain", env: {
    ...process.env, DSH_ENHANCED_DIRECT_RESTART: "0", DSH_ENHANCED_TRAMP_MIN_MS: "20", DSH_ENHANCED_TRAMP_STEP_MS: "10"
  }, args: [trampoline, "2147483647", options.logPath, "-e",
    "setTimeout(() => require('node:fs').writeFileSync(" + JSON.stringify(marker) + ", 'survived'), 500)"] });
  const until = Date.now() + 8000;
  while (!existsSync(marker) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 50));
  assert(existsSync(marker), "replacement remains alive after the trampoline unit exits");
});

test.after(() => rmSync(tmp, { recursive: true, force: true }));
