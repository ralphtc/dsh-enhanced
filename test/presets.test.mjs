import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseEntryYaml } from "@deepseek-ai/cordis-plugin-include";

const require = createRequire(import.meta.url);
const run = (...args) => spawnSync(process.execPath, ["tools/presets.mjs", ...args], { encoding: "utf8" });
const ids = ["standard", "chat", "ptc", "minimal", "cordis"];
test("bundle registers Enhanced exactly once without replacing presets", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(manifest.dsh.bundle.patch, "./cordis.patch.yml");
  assert.deepEqual(parseEntryYaml(readFileSync(manifest.dsh.bundle.patch, "utf8")),
    [{ insert: [{ id: "dsh-enhanced", name: "dsh-enhanced" }] }]);
});
test("opt-in overrides retain all stock plugins and options except the requested engine", () => {
  const result = run(...ids);
  assert.equal(result.status, 0, result.stderr);
  const rows = parseEntryYaml(result.stdout);
  assert.equal(rows.length, ids.length);
  for (const [index, id] of ids.entries()) {
    const source = require.resolve("@deepseek-ai/dsh-web-app/presets/" + id + ".patch.yml");
    const { config } = parseEntryYaml(readFileSync(source, "utf8"))[0].insert[0];
    const plugins = config.plugins;
    plugins.find(p => p.id === "compaction").config.find(p => p.id === "compaction-basic").name = "dsh-enhanced/compaction";
    assert.deepEqual(rows[index], { id: "preset-" + id, config });
  }
});
test("legacy tuning requires an explicit switch", () => {
  const result = run("--legacy", "standard");
  assert.equal(result.status, 0, result.stderr);
  const plugins = parseEntryYaml(result.stdout)[0].config.plugins;
  assert.equal(plugins.find(p => p.id === "tool-web").config.fetchTimeoutMs, 90000);
  assert.equal(plugins.find(p => p.id === "tool-ask-user").config.mode, "timed");
  const config = plugins.find(p => p.id === "compaction").config[0].config;
  assert.equal(config.maxTokens, 16384);
  const modern = !!require("@deepseek-ai/dsh-compaction-basic").BasicCompactionEngine.Config.dict.maxPressureFailures;
  assert.equal(config.smart, modern ? undefined : true);
  assert.equal(config.headroomTokens, modern ? undefined : 4096);
});
test("no output for missing, unsafe or duplicate preset names", () => {
  for (const args of [[], ["standard", "standard"], ["../standard"], ["--all"], ["--legacy"]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
  }
});
test("earlier checkpoints are optional, native and independent of tool tuning", () => {
  const modern = !!require("@deepseek-ai/dsh-compaction-basic").BasicCompactionEngine.Config.dict.maxPressureFailures;
  for (const flags of [[], ["--legacy"]]) {
    const result = run("--early-compaction", ...flags, ...ids);
    if (!modern) {
      assert.equal(result.status, 2);
      assert.equal(result.stdout, "");
      continue;
    }
    assert.equal(result.status, 0, result.stderr);
    const baseline = parseEntryYaml(run(...flags, ...ids).stdout);
    for (const row of baseline) {
      const engine = row.config.plugins.find(p => p.id === "compaction").config.find(p => p.id === "compaction-basic");
      engine.config = { ...engine.config, thresholdRatio: 0.75, retainTail: true };
    }
    assert.deepEqual(parseEntryYaml(result.stdout), baseline);
  }
  assert.equal(run("--early-compaction", "--early-compaction", "standard").status, 2);
});
