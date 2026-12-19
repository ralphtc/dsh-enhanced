import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const tour = readFileSync("media/tour.html", "utf8");
const guide = readFileSync("media/README.md", "utf8");

test("the offline tour and static guide share the same complete set of captures", () => {
  const names = readdirSync("media/screens").sort();
  const slides = Array.from(tour.matchAll(/^\s*\["([a-z-]+)", "/gm), m => m[1] + ".png");
  assert.deepEqual(slides.sort(), names);
  assert.doesNotMatch(tour, /(?:src|href)\s*=\s*["']https?:|fetch\s*\(/i);
  for (const name of names) {
    assert.ok(guide.includes("screens/" + name), name);
    const bytes = readFileSync("media/screens/" + name);
    assert.equal(bytes.toString("hex",0,8), "89504e470d0a1a0a");
    assert.ok(bytes.readUInt32BE(16) >= 390 && bytes.readUInt32BE(20) >= 640);
    assert.doesNotMatch(bytes.toString("latin1"), /(?:iTXt|tEXt|zTXt|eXIf)/);
  }
});

test("the README links the animated demonstration and its static alternative", () => {
  const gif = readFileSync("media/verification.gif");
  assert.equal(gif.toString("ascii", 0, 6), "GIF89a");
  assert.ok(gif.length < 5 * 1024 * 1024);
  const readme = readFileSync("README.md", "utf8");
  assert.ok(readme.includes("media/verification.gif") && readme.includes("media/README.md"));
  assert.ok(!JSON.parse(readFileSync("package.json", "utf8")).files.includes("media"));
});
