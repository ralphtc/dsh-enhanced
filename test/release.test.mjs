import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { featurePreferences, imagePreferences, qualityPreferences } from "../lib/ui-preferences.js";
import { continuationSettings } from "../lib/continuation.js";
import { SMART_DEFAULTS } from "../lib/compaction.js";
import { residencyOptions } from "../lib/model-residency.js";
const text = file => readFileSync(file, "utf8");
const manifest = JSON.parse(text("package.json"));

test("documentation covers settings, registered commands and tools", () => {
  const settings = text("docs/SETTINGS.md");
  for (const obj of [featurePreferences(), qualityPreferences(), imagePreferences(), SMART_DEFAULTS, residencyOptions(), continuationSettings()]) {
    for (const key of Object.keys(obj)) {
      if (key !== "available") assert.ok(settings.includes(key), "Undocumented preference " + key);
    }
  }
  const features = text("docs/FEATURES.md");
  const sources = readdirSync("lib").map(f => text(join("lib", f))).join("\n");
  const names = sources.matchAll(/(?:defineTool\(|commands\.register\()\{\s*name:\s*"([^"]+)"/g);
  const registered = new Set(Array.from(names, m => m[1]));
  assert.deepEqual([...registered].sort(), ["compact", "read_pdf", "restart_dsh", "review"]);
  for (const name of registered) assert.ok(features.includes(name), "Undocumented registration " + name);
});

test("local documentation links and archive entry points exist", () => {
  for (const file of ["README.md", ...readdirSync("docs").map(f => join("docs", f))]) {
    for (const [, link] of text(file).matchAll(/\]\(([^)#:\s]+)(?:#[^)]*)?\)/g)) {
      assert.ok(existsSync(join(dirname(file),link)), file + " links to " + link);
    }
  }
  assert.ok(text("README.md").includes(manifest.name + "-" + manifest.version + ".tgz"));
  for (const f of [manifest.main, manifest.dsh.bundle.patch, ...manifest.files]) assert.ok(existsSync(f), f);
  assert.equal(JSON.parse(text("package-lock.json")).packages[""].version, manifest.version);
});
