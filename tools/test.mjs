import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.DSH_INSTALL_DIR) throw Error("Set DSH_INSTALL_DIR to a test installation of DSH.");
const root = fileURLToPath(new URL("../", import.meta.url));
const host = resolve(process.env.DSH_INSTALL_DIR);
const created = [];
const home = mkdtempSync(join(tmpdir(), "enhanced-home-"));
try {
  for (const name of ["@deepseek-ai", "@earendil-works", "sharp"]) {
    const modules = realpathSync(join(host, "node_modules", name));
    const link = join(root, "node_modules", name);
    try {
      symlinkSync(modules, link, "junction");
      created.push(link);
    } catch (error) {
      if (error.code !== "EEXIST" || realpathSync(link) !== modules) throw error;
    }
  }
  // Each supported host must run the suite against its own compaction contract.
  const { nativePressure } = await import("../lib/compaction.js");
  const legacy = ["compaction", "compaction-checkpoint", "compaction-controls", "compaction-safety"].map(id => id + ".test.mjs");
  const tests = readdirSync(join(root, "test")).filter(f => f.endsWith(".test.mjs") &&
    (nativePressure ? !legacy.includes(f) : f !== "compaction-host.test.mjs")).sort();
  console.log("Testing compaction contract:", nativePressure ? "native pressure" : "legacy scheduler");
  if (!tests.length) throw Error("No tests found");
  const args = process.argv.includes("--guarded")
    ? ["test/edit-checks-native.test.mjs", "--guarded"]
    : ["--test", "--test-concurrency=1", ...tests.map(f => join("test", f))];
  const result = spawnSync(process.execPath, args, {
    cwd: root, stdio: "inherit", env: { ...process.env, DSH_INSTALL_DIR: host, DSH_HOME: home }
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  for (const link of created) unlinkSync(link);
  rmSync(home, { recursive: true, force: true });
}
