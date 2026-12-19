// Use a marker script to verify that replacement waits for the old PID and preserves argv.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as pathJoin, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TRAMPOLINE = process.argv[2] ? resolve(process.argv[2]) : pathJoin(dirname(fileURLToPath(import.meta.url)), "..", "lib", "restart-trampoline.js");
if (!existsSync(TRAMPOLINE)) {
  console.error("missing lib/restart-trampoline.js");
  process.exit(1);
}

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("ok    " + name);
  else { failures += 1; console.log("FAIL  " + name + (detail !== undefined ? " — " + JSON.stringify(detail) : "")); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = mkdtempSync(pathJoin(tmpdir(), "dshe-tramp-"));
const marker = pathJoin(tmp, "replacement-ran.txt");
const logPath = pathJoin(tmp, "dsh-restart.log");
const fakeDsh = pathJoin(tmp, "fake-dsh.js");
writeFileSync(fakeDsh,
  "import { appendFileSync } from \"node:fs\";\n" +
  "appendFileSync(process.argv[2], \"restarted args=\" + process.argv.slice(3).join(\"|\") + \"\\n\");\n");

function runTrampoline(args, env) {
  return new Promise((resolve) => {
    const out = [];
    const child = spawn(process.execPath, [TRAMPOLINE].concat(args), {
      cwd: tmp,
      env: Object.assign({}, process.env, { DSH_ENHANCED_DIRECT_RESTART: "1" }, env),
      stdio: ["ignore", "pipe", "pipe"]
    });
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => out.push(d));
    child.on("error", (err) => resolve({ code: -1, output: String(err) }));
    child.on("close", (code) => resolve({ code, output: Buffer.concat(out).toString("utf8") }));
  });
}
async function waitMarker(timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (existsSync(marker)) return true;
    await sleep(50);
  }
  return existsSync(marker);
}

/* ── T1. normal: old process dies, replacement starts only after it ───── */

{
  const oldProc = spawn(process.execPath, ["-e", "setTimeout(() => {}, 900)"]);
  const start = Date.now();
  const tPromise = runTrampoline(
    [String(oldProc.pid), logPath, fakeDsh, marker, "web", "--no-open"],
    { DSH_ENHANCED_TRAMP_MIN_MS: "1200", DSH_ENHANCED_TRAMP_MAX_MS: "15000", DSH_ENHANCED_TRAMP_STEP_MS: "100" }
  );
  await sleep(100); // the old process is still alive; the replacement must NOT have started
  const early = existsSync(marker);
  const t = await tPromise;
  const elapsed = Date.now() - start;
  const markerWait = await waitMarker(2000);
  const markerContent = markerWait ? readFileSync(marker, "utf8").trim() : null;
  const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
  check("T1: early marker absent (replacement did not start early)", early === false, early);
  check("T1: trampoline exited 0", t.code === 0, [t.code, t.output]);
  check("T1: replacement ran", markerWait === true, null);
  check("T1: replacement started no earlier than the minimum margin", elapsed >= 1200, elapsed);
  check("T1: replacement started after the old process (900ms) — ports were free", elapsed > 900, elapsed);
  check("T1: replacement got the EXACT argv", markerContent === "restarted args=web|--no-open", markerContent);
  check("T1: log records the old process gone", /old process gone after \d+ ms/.test(log), log.slice(-400));
  check("T1: log records the replacement command", /replacement accepted via detached process/.test(log), log.slice(-400));
  oldProc.kill();
  await sleep(100);
  rmSync(marker, { force: true });
  rmSync(logPath, { force: true });
}

/* ── T2. deadline: old pid never dies -> no replacement ────────── */

{
  const start = Date.now();
  const t = await runTrampoline(
    ["1", logPath, fakeDsh, marker, "web"], // pid 1 is (almost) certainly alive
    { DSH_ENHANCED_TRAMP_MIN_MS: "200", DSH_ENHANCED_TRAMP_MAX_MS: "700", DSH_ENHANCED_TRAMP_STEP_MS: "50" }
  );
  const elapsed = Date.now() - start;
  const markerWait = await waitMarker(150);
  const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
  check("T2: deadline fails closed", t.code === 1, [t.code, t.output]);
  check("T2: gave up waiting near the max deadline", elapsed >= 700 && elapsed < 5000, elapsed);
  check("T2: no replacement while old process holds ports", markerWait === false, null);
  check("T2: log explains no replacement was launched", /old pid still alive.*no replacement was launched/.test(log), log.slice(-400));
  rmSync(marker, { force: true });
  rmSync(logPath, { force: true });
}

/* ── T3. bad usage -> exit 2 ──────────────────────────────────────────── */

{
  const t = await runTrampoline(["only-one-arg"], {});
  check("T3: bad usage exits 2", t.code === 2, [t.code, t.output]);
  check("T3: usage message on stderr", /expected/.test(t.output), t.output.slice(0, 200));
}

// A later unrelated exit cannot authorize a previously cancelled restart.
{
  const token = "6a1aa6c5-3656-49a8-8caf-39b10653f110";
  const permit = logPath+"."+token;
  const target = pathJoin(tmp,"guarded");
  const run = () => runTrampoline(["2147483647",logPath,fakeDsh,target],{
    DSH_ENHANCED_TRAMP_MIN_MS:"30",DSH_ENHANCED_TRAMP_STEP_MS:"10",DSH_ENHANCED_PERMIT:token
  });
  check("T4: no final confirmation prevents replacement",(await run()).code===1 && !existsSync(target));
  writeFileSync(permit,"");
  const accepted=await run();
  for(let i=0;i<50 && !existsSync(target);i++) await sleep(20);
  check("T4: final confirmation starts replacement exactly once",accepted.code===0 && existsSync(target) && !existsSync(permit));
  check("T4: confirmation cannot be reused",(await run()).code===1);
}
rmSync(tmp, { recursive: true, force: true });
console.log(failures === 0 ? "\nALL TRAMPOLINE TESTS PASSED" : "\n" + failures + " TRAMPOLINE TEST(S) FAILED");
process.exit(failures === 0 ? 0 : 1);
