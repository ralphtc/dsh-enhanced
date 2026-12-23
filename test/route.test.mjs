import { pagedPdf } from "./support/pdf-fixtures.mjs";
// Exercise the registered handlers with a fake host. Stub process launch and exit.
import { mkdtempSync, existsSync, readFileSync as read, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("ok    " + name);
  else { failures++; console.log("FAIL  " + name + (detail !== undefined ? " — " + JSON.stringify(detail) : "")); }
}

// ── mock ctx ──
const registered = [];
const effects = [];
const tools = [];
const promptSections = [];
const ctx = {
  on() {},
	plugin: () => {}, // Recycle Bin has its own lifecycle/integration suite.
  get: (k) => undefined,
  inject: (services, mount) => {
    if (services.includes("systemPrompt")) mount({
      systemPrompt: { getSectionOrder: () => 9000, section: section => promptSections.push(section) }
    });
  },
  tools: { register: (t) => { tools.push(t); } },
  webServer: {
    // DSH's own node:http server is private; the restart never reaches it.
    register: (row) => { registered.push(row); }
  },
  effect: (fn, label) => { effects.push(label); try { fn(); } catch (err) { console.log("effect threw: " + err.message); } },
  fs: { resolve: async () => { throw new Error("unused"); }, stat: async () => null, readBytes: async () => { throw new Error("unused"); } }
};
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), "dsh-enhanced-home-")); // Chat mode and settings migration stay in a fixture home.
const mod = await import("../lib/index.js");
mod.apply(ctx);
mod.__testing.restartState.guard=async()=>()=>true; // isolated guard tests exercise the real registries
const expectedRoutes = ["/dsh-enhanced/chat", "/dsh-enhanced/compaction", "/dsh-enhanced/completion", "/dsh-enhanced/continue", "/dsh-enhanced/process",
  "/dsh-enhanced/restart", "/dsh-enhanced/restart-status", "/dsh-enhanced/ui-preferences", "/dsh-enhanced/undo", "/dsh-enhanced/verification", "/show-image"];
check("registered routes: continuation, UI preferences, compaction status, process controls and the historical image route",
  JSON.stringify(registered.map(row => row.path).sort()) === JSON.stringify(expectedRoutes), registered.map(row => row.path));
// DSH checks the signed browser session before a route handler runs.
check("every route is admitted only with DSH's browser sign-in", registered.every(row => row.auth === "required"), registered.map(row => row.path + ":" + row.auth));
check("route labels", effects.includes("show-image route") && effects.includes("dsh-enhanced restart route") && effects.includes("dsh-enhanced restart-status route"), effects);
const attachRoute = registered.find((r) => r.path === "/dsh-enhanced/attach");
check("no PDF upload route: read_pdf reads workspace files directly", !registered.some(r => r.path === "/dsh-enhanced/extract-pdf"));
check("native DSH replaces the generic upload route", attachRoute === undefined);
check("show_image is no longer advertised to agents", !tools.some(tool => tool.name === "show_image"));
check("inline-image guidance follows DSH's file guidance", promptSections.some(section =>
  section.order === 9001 && section.text.includes("final reply") && section.text.includes("![Description]")));

check("image previews stay outside prose and lists", promptSections.some(section =>
  section.name === "ui:dsh-enhanced-image-replies" && /line of its own/.test(section.text) &&
  /blank line before and after/.test(section.text) && /list item/.test(section.text)));

// ── fake req/res ──
function fakeReq(method, chunks, headers = {}) {
  return {
    method,
    url: "/dsh-enhanced/attach",
    headers,
    [Symbol.asyncIterator]: () => {
      let i = 0;
      return {
        next: () => (i < chunks.length ? Promise.resolve({ value: chunks[i++], done: false }) : Promise.resolve({ done: true }))
      };
    }
  };
}
function fakeRes() {
  const r = { status: 0, headers: null, body: "", listeners: {} };
  r.writeHead = (s, h) => { r.status = s; r.headers = h; };
  r.on = (ev, fn) => { (r.listeners[ev] = r.listeners[ev] || []).push(fn); };
  r.end = (b) => {
    r.body = b === undefined ? "" : (Buffer.isBuffer(b) ? b.toString("utf8") : String(b));
    if (Array.isArray(r.listeners.finish)) for (const fn of r.listeners.finish) { try { fn(); } catch (err) {} }
  };
  return r;
}
function fakeReqJson(method, bodyBuf) {
  return fakeReq(method, [bodyBuf], { "x-dsh-enhanced": "1", "content-type": "application/json" });
}

// Smart-compaction diagnostics must use the same browser admission as process
// controls. Missing/foreign browser requests cannot read session decisions.
{
  const route = registered.find(row => row.path === "/dsh-enhanced/compaction");
  for (const [label, method, headers, status] of [
    ["authenticated", "GET", { "x-dsh-enhanced": "1" }, 200],
    ["missing browser header", "GET", {}, 403],
    ["cross-site", "GET", { "x-dsh-enhanced": "1", "sec-fetch-site": "cross-site" }, 403],
    ["unsupported method", "DELETE", { "x-dsh-enhanced": "1" }, 405]
  ]) {
    const res = fakeRes();
    await route.handler({ method, headers, url: "/dsh-enhanced/compaction" }, res);
    check("compaction status: " + label, res.status === status, res.status);
    if (status === 200) {
      const body = JSON.parse(res.body);
      check("compaction status: initialized registry", body.ok === true && Array.isArray(body.engines) && Array.isArray(body.decisions));
    }
  }
}

// Recorded image cards still load safely after the model-facing tool is gone.
{
  const originalFs = ctx.fs;
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  ctx.fs = { resolve: async path => path, stat: async () => ({ type: "file", size: image.length }), readBytes: async () => image };
  const route = registered.find(row => row.path === "/show-image");
  const response = fakeRes();
  await route.handler({ method: "GET", url: "/show-image?path=%2Ftmp%2Fold.png" }, response);
  check("historical image route still serves its verified format", response.status === 200 && response.headers["Content-Type"] === "image/png");
  const head = fakeRes();
  await route.handler({ method: "HEAD", url: "/show-image?path=%2Ftmp%2Fold.png" }, head);
  check("historical image HEAD keeps size without a body", head.status === 200 && head.headers["Content-Length"] === String(image.length) && head.body === "");
  ctx.fs = { ...ctx.fs, stat: async () => ({ type: "file", size: 16 * 1024 * 1024 }) };
  const oversized = fakeRes();
  await route.handler({ method: "GET", url: "/show-image?path=%2Ftmp%2Fold.png" }, oversized);
  check("historical image route retains its size guard", oversized.status === 422);
  ctx.fs = originalFs;
}

// ── restart routes + restart_dsh tool ───────────────────────────────────
const { __testing } = mod;
const restartRoute = registered.find((r) => r.path === "/dsh-enhanced/restart");
const statusRoute = registered.find((r) => r.path === "/dsh-enhanced/restart-status");
check("restart route registered", restartRoute !== undefined && restartRoute.kind === "prefix");
check("restart-status route registered", statusRoute !== undefined && statusRoute.kind === "prefix");

const spawnCalls = [];
let finishCalls = 0;
__testing.setSpawner(() => {
  spawnCalls.push({ at: Date.now() });
  return { pid: 99999, logPath: "/tmp/fake-dsh-restart.log", command: "node /fake/.bin/dsh web" };
});
__testing.setFinisher(() => { finishCalls++; });

// R1. successful restart: 200, spawner called, port released, finisher run,
//     request consumed
{
  const res = fakeRes();
  __testing.restartState.pending.set("req-1", { reason: "deploy", at: Date.now() });
  await restartRoute.handler(fakeReqJson("POST", Buffer.from(JSON.stringify({ request: "req-1", reason: "deploy" }))), res);
  const j = JSON.parse(res.body);
  check("restart: 200 ok + replacement info", res.status === 200 && j.ok === true && j.replacementPid === 99999 && typeof j.logPath === "string", res.status + " " + res.body);
  check("restart: replacement spawned once", spawnCalls.length === 1, spawnCalls.length);
  check("restart: response before finisher", finishCalls === 0, finishCalls);
  await new Promise((r) => setTimeout(r, 120)); // finish → finisher
  check("restart: finisher called once", finishCalls === 1, finishCalls);
  check("restart: request moved to consumed", __testing.restartState.consumed.has("req-1") === true, null);
  check("restart: request removed from pending", __testing.restartState.pending.has("req-1") === false, null);
  __testing.restartState.inFlight = false; // production never resets (the process dies)
}
// R2. a second restart while one is in flight → 409, no second spawn
{
  __testing.restartState.inFlight = true;
  const res = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from("{}")), res);
  const j = JSON.parse(res.body);
  check("restart in-flight: 409 + message", res.status === 409 && j.ok === false && /already in progress/i.test(j.error), res.status + " " + (j.error || ""));
  check("restart in-flight: no second spawn", spawnCalls.length === 1, spawnCalls.length);
  __testing.restartState.inFlight = false;
}
// R3. GET rejected
{
  const res = fakeRes();
  await restartRoute.handler(fakeReqJson("GET", Buffer.alloc(0)), res);
  check("restart GET: 405", res.status === 405, res.status);
}
// R4. invalid JSON body → 400
{
  const res = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from("not json {")), res);
  const j = JSON.parse(res.body);
  check("restart bad json: 400", res.status === 400 && j.ok === false, res.status + " " + (j.error || ""));
}
// Valid JSON still has to be an object. Replayed cards may not restart.
for (const value of [null, [], "restart", 42]) {
  const res = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from(JSON.stringify(value))), res);
  check("restart rejects non-object JSON " + JSON.stringify(value), res.status === 400);
}
{
  const res = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from(JSON.stringify({ request: "stale-offer" }))), res);
  check("stale restart offer cannot launch another process", res.status === 409 && !__testing.restartState.inFlight);
}
// R5. spawner failure → 500 with the reason, process stays restartable
{
  const boom = () => { throw new Error("boom-spawn-failed"); };
  __testing.setSpawner(boom);
  const res = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from("{}")), res);
  const j = JSON.parse(res.body);
  check("restart spawn fail: 500 + reason", res.status === 500 && j.ok === false && /boom-spawn-failed/.test(j.error), res.status + " " + (j.error || ""));
  check("restart spawn fail: not in-flight (recoverable)", __testing.restartState.inFlight === false, null);
  __testing.setSpawner(() => {
    spawnCalls.push({ at: Date.now() });
    return { pid: 99999, logPath: "/tmp/fake-dsh-restart.log", command: "node /fake/.bin/dsh web" };
  });
  const res2 = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from("{}")), res2);
  check("restart after failure: 200 again", res2.status === 200, res2.status);
  await new Promise((r) => setTimeout(r, 120));
  __testing.restartState.inFlight = false;
}
// R6. status route states
{
  __testing.restartState.pending.set("pend-1", { reason: "x", at: 0 });
  const q = (request) => {
    const res = fakeRes();
    const url = "/dsh-enhanced/restart-status" + (request !== undefined ? "?request=" + encodeURIComponent(request) : "");
    statusRoute.handler({ method: "GET", url, headers: { "x-dsh-enhanced": "1" } }, res);
    return { status: res.status, body: JSON.parse(res.body) };
  };
  const s1 = await q("pend-1");
  check("status pending: state + signature", s1.status === 200 && s1.body.state === "pending" && s1.body.pid === process.pid && typeof s1.body.boot === "number", s1);
  const s2 = await q("req-1");
  check("status consumed: req-1 consumed", s2.body.state === "consumed", s2);
  const s3 = await q("never-seen");
  check("status stale: unknown id", s3.body.state === "stale", s3);
  const s4 = await q(undefined);
  check("status stale: missing id", s4.body.state === "stale", s4);
  const res405 = fakeRes();
  await statusRoute.handler(fakeReqJson("POST", Buffer.alloc(0)), res405);
  check("status POST: 405", res405.status === 405, res405.status);
}
// R7. the restart_dsh tool
{
  const tool = tools.find((t) => t !== null && typeof t === "object" && (t.name === "restart_dsh" || (t.definition !== null && t.definition !== undefined && t.definition.name === "restart_dsh")));
  check("restart_dsh tool registered", tool !== undefined, tools.map((t) => (t && t.name) || "?"));
  if (tool !== undefined) {
    const def = tool.name === "restart_dsh" ? tool : tool.definition;
    check("restart guidance keeps timing, hot reload, user confirmation and deduplication",
      /once.*last action.*hot-reload.*user's click.*repeat the offer/.test(def.description), def.description);
    const out = await def.execute({ reason: "  test reason  " }, {});
    check("tool execute: uuid + offered + signature", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(out.request) && out.status === "offered" && out.pid === process.pid && typeof out.boot === "number", out);
    check("tool execute: request recorded pending", __testing.restartState.pending.has(out.request) === true, null);
    const rendered = def.output.render({}, out)[0].text;
    const m = /restart request ([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\s*\(host (\d+)\/(\d+)\)/i.exec(rendered);
    check("tool render: client-parseable identity (contract)", m !== null && m[1] === out.request && Number(m[2]) === process.pid && Number(m[3]) === out.boot, rendered);
    let threw = false;
    try { await def.execute({ reason: "   " }, {}); } catch (err) { threw = true; }
    check("tool execute: blank reason throws", threw === true, null);
  }
}

// Concurrent requests must wait for restart service acceptance, and async
// launch rejection must leave both the web port and process alive.
{
  let accept;
  const starts = finishCalls;
  __testing.setSpawner(() => new Promise(resolve => { accept = resolve; }));
  const first = fakeRes();
  const pending = restartRoute.handler(fakeReqJson("POST", Buffer.from("{}")), first);
  await new Promise(resolve => setImmediate(resolve));
  const second = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from("{}")), second);
  check("async restart admission: concurrent POST rejected", second.status === 409);
  check("async restart admission: no shutdown before launch acknowledgement", first.status === 0 && finishCalls === starts);
  accept({ pid: 99999, logPath: "/tmp/test.log", command: "node fake" });
  await pending;
  await new Promise(resolve => setTimeout(resolve, 120));
  check("async restart admission: shutdown after acknowledgement", first.status === 200 && finishCalls === starts + 1);
  __testing.restartState.inFlight = false;
  __testing.setSpawner(async () => { throw new Error("service activation refused"); });
  const rejected = fakeRes();
  await restartRoute.handler(fakeReqJson("POST", Buffer.from("{}")), rejected);
  check("async restart rejection: host remains alive and retryable", rejected.status === 500 && !__testing.restartState.inFlight && finishCalls === starts + 1);
}

// Settings actions share the restart card's lock and graceful exit path.
{
  const control = registered.find(row => row.path === "/dsh-enhanced/process");
  const state = __testing.restartState;
  let starts = 0;
  __testing.setSpawner(async () => { starts++; return { pid: 99999 }; });
  const signature = { pid: state.pid, boot: state.boot };
  const call = async (body, headers, method = "POST") => {
    const req = fakeReqJson(method, Buffer.from(typeof body === "string" ? body : JSON.stringify(body)));
    req.url = "/dsh-enhanced/process";
    if (headers) req.headers = headers;
    const res = fakeRes(); await control.handler(req, res); return res;
  };
  const snapshot = await call({}, undefined, "GET");
  check("controls: authenticated status includes current boot", snapshot.status === 200 && JSON.parse(snapshot.body).boot === state.boot);
  const baseline = finishCalls;
  for (const [label, body, headers, expected] of [
    ["missing browser header", { ...signature, action: "shutdown" }, {}, 403],
    ["cross-site", { ...signature, action: "shutdown" }, { "x-dsh-enhanced": "1", "sec-fetch-site": "cross-site" }, 403],
    ["non-JSON", { ...signature, action: "shutdown" }, { "x-dsh-enhanced": "1", "content-type": "text/plain" }, 415],
    ["stale boot", { ...signature, boot: state.boot - 1, action: "shutdown" }, null, 409],
    ["wrong pid", { ...signature, pid: state.pid + 1, action: "shutdown" }, null, 409],
    ["unknown action", { ...signature, action: "reboot-computer" }, null, 400],
    ["invalid JSON", "{", null, 400],
    ["oversized body", " ".repeat(5000), null, 413]
  ]) {
    const res = await call(body, headers);
    check("controls reject " + label, res.status === expected, res.status);
  }
  check("controls: invalid requests do not launch or stop DSH", starts === 0 && finishCalls === baseline && !state.inFlight);
  const stopped = await call({ ...signature, action: "shutdown" });
  check("controls: shutdown acknowledges before graceful exit", stopped.status === 200 && starts === 0 && finishCalls === baseline);
  const duplicate = await call({ ...signature, action: "restart" });
  check("controls: shutdown excludes a concurrent restart", duplicate.status === 409 && starts === 0);
  await new Promise(resolve => setTimeout(resolve, 120));
  check("controls: shutdown runs finisher exactly once without replacement", finishCalls === baseline + 1 && starts === 0);
  state.inFlight = false;
  let accept;
  __testing.setSpawner(() => { starts++; return new Promise(resolve => { accept = resolve; }); });
  const pending = call({ ...signature, action: "restart" });
  await new Promise(resolve => setImmediate(resolve));
  check("controls: restart waits for launch acknowledgement before stopping", finishCalls === baseline + 1);
  const card = fakeRes(); await restartRoute.handler(fakeReqJson("POST", Buffer.from("{}")), card);
  check("controls: chat card cannot bypass settings lock", card.status === 409 && starts === 1);
  accept({ pid: 99999 }); await pending;
  await new Promise(resolve => setTimeout(resolve, 120));
  check("controls: accepted restart exits once", finishCalls === baseline + 2);
  state.inFlight = false;
  __testing.setSpawner(async () => { throw new Error("launch refused"); });
  const refused = await call({ ...signature, action: "restart" });
  check("controls: refused replacement keeps host running and unlocks", refused.status === 500 && !state.inFlight && finishCalls === baseline + 2);
  const legacy = fakeRes(); await restartRoute.handler(fakeReq("POST", [Buffer.from("{}")]), legacy);
  check("legacy card backend also requires browser guard", legacy.status === 403);
}

// Activity between launch acknowledgement and the response flush cancels
// the exit. No permit is written and a pending card remains usable.
{
  const state=__testing.restartState, previous=state.guard, before=finishCalls;
  const permit=join(process.env.DSH_HOME,"late-race");
  state.pending.set("late",{reason:"test",at:0});
  let idle=true;
  state.guard=async()=>()=>idle;
  __testing.setSpawner(async()=>({permit,pid:99999}));
  await restartRoute.handler(fakeReqJson("POST",Buffer.from('{"request":"late"}')),fakeRes());
  idle=false;
  await new Promise(resolve=>setImmediate(resolve));
  check("late work cancels exit and restores restart offer",finishCalls===before && !existsSync(permit) && !state.inFlight && state.pending.has("late"));
  state.guard=previous;
}
// Run the production restart path with a marker-writing replacement.
{
  const tmp = mkdtempSync(join(tmpdir(), "dshe-real-spawn-"));
  const marker = join(tmp, "replacement-ran.txt");
  const prevHome = process.env.DSH_HOME;
  const prevTramp = { min: process.env.DSH_ENHANCED_TRAMP_MIN_MS, max: process.env.DSH_ENHANCED_TRAMP_MAX_MS, step: process.env.DSH_ENHANCED_TRAMP_STEP_MS };
  const prevArgv = process.argv;
  const restoreEnv = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  process.env.DSH_HOME = tmp; // the trampoline log lands in the temp dir
  process.env.DSH_ENHANCED_TRAMP_MIN_MS = "100";
  process.env.DSH_ENHANCED_TRAMP_MAX_MS = "1500";
  process.env.DSH_ENHANCED_TRAMP_STEP_MS = "50";
  // Harmless replacement: the trampoline spawns `node -e <script>`, which
  // only writes a marker file.
  process.argv = [process.execPath, "-e", "require('node:fs').writeFileSync(" + JSON.stringify(marker) + ",'ok')"];
  let spawned = null;
  let spawnError = null;
  try {
    spawned = await __testing.defaultSpawner({ oldPid: 2147483647, preferSystemd: false, execArgv: [] });
  } catch (err) {
    spawnError = err;
  } finally {
    process.argv = prevArgv;
    process.env.DSH_HOME = prevHome;
    restoreEnv("DSH_ENHANCED_TRAMP_MIN_MS", prevTramp.min);
    restoreEnv("DSH_ENHANCED_TRAMP_MAX_MS", prevTramp.max);
    restoreEnv("DSH_ENHANCED_TRAMP_STEP_MS", prevTramp.step);
  }
  check("R8: real spawner did not throw", spawnError === null, spawnError === null ? null : spawnError.message);
  check("R8: returns pid/logPath/command", spawned !== null && typeof spawned.pid === "number" && typeof spawned.logPath === "string" && spawned.command.includes("-e"), JSON.stringify(spawned));
  if (spawned !== null) {
    let sawMarker = false;
    for (let i = 0; i < 40; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
      if (existsSync(marker) && read(marker, "utf8") === "ok") { sawMarker = true; break; }
    }
    check("R8: real trampoline spawned the replacement (marker written)", sawMarker, marker);
    let logText = "";
    try { logText = read(join(tmp, "logs", "dsh-restart.log"), "utf8"); } catch (err) { /* missing */ }
    check("R8: log confirms old PID gone and replacement accepted", logText.includes("[restart] trampoline started: old pid 2147483647") && logText.includes("old process gone") && logText.includes("replacement accepted"), logText.slice(0, 220));
  }
  check("R8: no stuck state (inFlight still false)", __testing.restartState.inFlight === false, null);
  rmSync(tmp, { recursive: true, force: true });
}

// ── read_pdf tool (paged extraction through a mocked ctx.fs) ──
{
  const readPdf = tools.find((t) => t.name === "read_pdf");
  check("read_pdf is registered", readPdf !== undefined);
  const pdf = pagedPdf(19);
  let reads = 0;
  ctx.workingDirectory = { ensure: async () => "/work" };
  ctx.fs = {
    resolve: async (p, opts) => ({ targetKey: (p.startsWith("/") ? p : opts.cwd + "/" + p), displayPath: p }),
    stat: async (t) => t.targetKey.endsWith("missing.pdf") ? undefined : { type: t.targetKey.endsWith("/dir") ? "directory" : "file", size: t.targetKey.endsWith("oversize.pdf") ? 15 * 1024 * 1024 + 1 : pdf.length, version: t.targetKey.endsWith("unstable.pdf") ? undefined : "v1" },
    readBytes: async (t) => { reads++; return t.targetKey.endsWith("fake.pdf") ? Buffer.from("not a pdf at all") : pdf; }
  };
  let mode = "read-only";
  ctx.get = key => key === "sandboxPolicy" ? { resolve: () => ({mode, workspaceRoot: "/work"}) } : undefined;
  const exec = { agent: {session: {id: "reader"}}, signal: undefined };
  let tooLarge = "";
  try { await readPdf.execute({ file_path: "oversize.pdf" }, exec); } catch (error) { tooLarge = error.message; }
  check("read_pdf: reject oversize files before reading", tooLarge.includes("15 MiB") && reads === 0, tooLarge);
  const first = await readPdf.execute({ file_path: "spec.pdf" }, exec);
  check("read_pdf: header names the page range", /^PDF spec\.pdf: pages 1–\d+ of 19\./.test(first), first.slice(0, 80));
  check("read_pdf: page markers present", first.includes("=== Page 1 ===") && first.includes("definition"));
  const range = await readPdf.execute({ file_path: "spec.pdf", first_page: 3, last_page: 4 }, exec);
  check("read_pdf: explicit range", range.includes("pages 3–4 of 19") && range.includes("=== Page 3 ===") && !range.includes("=== Page 5 ==="), range.slice(0, 80));
  check("read_pdf: next_page offered for continuation", range.includes("next_page: 5"));
  check("read_pdf: cached between calls", reads === 1, reads);
  await readPdf.execute({ file_path: "spec.pdf" }, { agent: {session: {id: "second"}} });
  mode = "workspace-write";
  await readPdf.execute({ file_path: "spec.pdf" }, exec);
  check("read_pdf: sessions and permission changes isolate cached pages", reads === 3, reads);
  for (let i = 0; i < 2; i++) await readPdf.execute({ file_path: "unstable.pdf" }, exec);
  check("read_pdf: unversioned files are always read again", reads === 5, reads);
  const clamp = await readPdf.execute({ file_path: "spec.pdf", first_page: 99 }, exec);
  check("read_pdf: out-of-range page clamps to last", clamp.includes("pages 19–19 of 19"), clamp.slice(0, 60));
  for (const [name, path, re] of [["missing", "missing.pdf", /not found/], ["directory", "/dir", /not a regular file/], ["not a pdf", "fake.pdf", /not a PDF/], ["empty path", " ", /non-empty/]]) {
    let message = "";
    try { await readPdf.execute({ file_path: path }, exec); } catch (err) { message = err.message; }
    check("read_pdf: " + name + " rejected", re.test(message), message);
  }
}

console.log(failures === 0 ? "\nALL ROUTE TESTS PASSED" : "\n" + failures + " ROUTE TEST(S) FAILED");
process.exit(failures === 0 ? 0 : 1);
