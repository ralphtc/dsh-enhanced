// Build in an isolated staging directory without modifying installed dependencies.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, readdirSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(process.argv[2] ?? "dist");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const stage = mkdtempSync(join(tmpdir(), "enhanced-pack-"));
try {
  const copy = (name, dependency = false) => cpSync(join(root, name), join(stage, name), {
    recursive: true,
    filter(path) {
      const entry = basename(path);
      if (dependency && ["tests", "__tests__", "benchmarks"].includes(entry)) return false;
      const info = lstatSync(path);
      if (entry.startsWith(".") || (!info.isFile() && !info.isDirectory())) throw Error("Unexpected package entry " + path);
      if (!dependency && info.isFile() && !/\.(?:m?js|json|md|yml|sh)$/.test(entry) && entry !== "LICENSE")
        throw Error("Unexpected plugin file " + path);
      return true;
    }
  });
  for (const name of manifest.files) copy(name);
  // The install archive contains the text guide. Demo media stays in the source ZIP.
  const readme = join(stage, "README.md");
  const sections = readFileSync(readme, "utf8").split("\n\n");
  writeFileSync(readme, sections.filter(section => !section.includes("media/")).join("\n\n"));
  for (const dep of manifest.bundleDependencies) {
    const dir = join("node_modules", dep);
    const pkg = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"));
    if (pkg.name !== dep || pkg.version !== manifest.dependencies[dep]) throw Error("Run npm ci first");
    copy(dir, true);
  }
  delete manifest.scripts;
  delete manifest.devDependencies;
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  // npm preserves restrictive file modes from the build machine. Only the
  // installer needs execute permission. Change the disposable copies only.
  for (const entry of readdirSync(stage, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    if (entry.isFile()) chmodSync(path, path === join(stage, "install.sh") ? 0o755 : 0o644);
  }
  mkdirSync(output, { recursive: true });
  const args = ["pack", "--ignore-scripts", "--offline", "--silent", "--pack-destination", output];
  if (process.env.npm_execpath) execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: stage, stdio: "inherit" });
  else execFileSync("npm", args, { cwd: stage, stdio: "inherit" });
} finally {
  rmSync(stage, { recursive: true, force: true });
}
