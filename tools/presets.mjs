// Generate reviewable overrides from a trusted DSH installation. No profile I/O.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const names = ["standard", "chat", "ptc", "minimal", "cordis"];
const args = process.argv.slice(2);
const legacy = args.includes("--legacy");
const early = args.includes("--early-compaction");
const selected = args.filter(arg => arg !== "--legacy" && arg !== "--early-compaction");
if (!process.env.DSH_INSTALL_DIR || !selected.length || new Set(args).size !== args.length ||
    selected.some(id => !names.includes(id))) {
  console.error("Set DSH_INSTALL_DIR and select one or more stock presets.\nUsage: node tools/presets.mjs [--legacy] [--early-compaction] standard chat ptc minimal cordis");
  process.exit(2);
}
const host = createRequire(resolve(process.env.DSH_INSTALL_DIR, "package.json"));
const { parseEntryYaml, stringifyEntryYaml } = await import(pathToFileURL(host.resolve("@deepseek-ai/cordis-plugin-include")).href);

function one(rows, id, name) {
  const matches = Array.isArray(rows) ? rows.filter(row => row.id === id) : [];
  if (matches.length !== 1 || matches[0].name !== name || matches[0].disabled) {
    throw Error("Unexpected stock preset structure at " + id + ". Review the DSH version before migrating.");
  }
  return matches[0];
}
const nativePressure = Boolean((await import(pathToFileURL(host.resolve("@deepseek-ai/dsh-compaction-basic")).href)).BasicCompactionEngine.Config?.dict?.maxPressureFailures);
if (early && !nativePressure) {
  console.error("--early-compaction requires a host with native pressure scheduling.");
  process.exit(2);
}
const result = selected.map(id => {
  const path = host.resolve("@deepseek-ai/dsh-web-app/presets/" + id + ".patch.yml");
  const doc = parseEntryYaml(readFileSync(path, "utf8"));
  if (doc.length !== 1) throw Error("Expected one insertion for " + id);
  const row = one(doc[0].insert, "preset-" + id, "@deepseek-ai/dsh-agent-preset");
  if (row.config?.id !== id) throw Error("Unexpected preset id");
  const plugins = row.config.plugins;
  const group = one(plugins, "compaction", "cordis:group");
  const engine = one(group.config, "compaction-basic", "@deepseek-ai/dsh-compaction-basic");
  engine.name = "dsh-enhanced/compaction";
  if (legacy) {
    engine.config = nativePressure
      ? { ...engine.config, maxTokens: 16384 }
      : { ...engine.config, thresholdRatio: 0.9, headroomTokens: 4096, maxTokens: 16384, smart: true };
    for (const [tool, settings] of [
      ["tool-ask-user", { mode: "timed" }],
      ["tool-web", { fetchTimeoutMs: 90000, fetchMaxOutputChars: 40000 }]
    ]) {
      if (!plugins.some(p => p.id === tool)) continue;
      const item = one(plugins, tool, "@deepseek-ai/dsh-" + tool);
      item.config = { ...item.config, ...settings };
    }
  }
  if (early) {
    // Keep recent turns outside the summary request when a large step crosses the trigger.
    engine.config = { ...engine.config, thresholdRatio: 0.75, retainTail: true };
  }
  return { id: row.id, config: row.config };
});
process.stdout.write("# Stock preset overrides. Merge customizations first and regenerate after DSH updates.\n" + stringifyEntryYaml(result));
