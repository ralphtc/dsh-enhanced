// Diagrams in replies: what the agent is told, the sealed document, and the drawing itself in a real browser.
// The browser part needs Chrome: set CHROME, or have google-chrome or chromium installed.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerVisuals, VISUAL_GUIDANCE, VISUAL_GUIDE, VISUAL_SKILL, VISUAL_WHOLE } from "../lib/visuals.js";
import { bindUiPreferences, featureEnabled, saveUiPreferences } from "../lib/ui-preferences.js";

const any = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => "" : any, apply: () => any, construct: () => any });
let entry;
new Function("window", "document", "navigator", readFileSync(new URL("../lib/client.js", import.meta.url), "utf8"))(
	{ __ModuleLoader__: { load: value => { entry = value; } } }, { documentElement: { lang: "en" } }, { language: "en" });
const { visualDocument, visualEnd, mermaidLines, MermaidFence, isStill, visualColors, visualMark, VISUAL_SERIES } = entry.factory(() => any).__testing.visuals;
const theme = (scheme = "light") => ({ scheme, colors: { text: "#111111", line: "#999999", soft: "#eeeeee", surface: "#ffffff", accent: "#4d6bfe", bad: "#dc3c3d", font: "sans-serif", ...visualColors(scheme) } });
const start = extra => ({ theme: theme(), title: "Test", max: 1600, copy: { play: "Play", pause: "Pause", empty: "it is empty.", script: "its script has an error." }, ...extra });
const [letter, bars, glass] = [...VISUAL_WHOLE.matchAll(/```visual [^\n]+\n([\s\S]*?)\n```/g)].map(match => match[1]);

const SCATTERED = `<svg id="sky" viewBox="0 0 200 160"><rect width="200" height="160" fill="#eeeeee"/></svg><script>for (let i = 0; i < 60; i++) document.getElementById("sky").insertAdjacentHTML("beforeend", '<circle r="4" fill="#111111" cx="' + (10 + 180 * Math.random()) + '" cy="' + (10 + 140 * Math.random()) + '"/>');</script>`;

test("the agent is told how to draw only while the switch is on", async () => {
	const sections = new Set(), skills = new Set(), tools = new Set(["agent"]);
	const keep = set => value => { set.add(value); return () => set.delete(value); };
	const services = { systemPrompt: { getSectionOrder: () => 100, section: keep(sections) }, skills: { register: keep(skills) }, tools: { get: (name, agent) => name === "skill" && tools.has(agent) ? {} : undefined } };
	registerVisuals({ inject: (names, run) => run({ effect: start => { start(); }, get: name => services[name], ...Object.fromEntries(names.map(name => [name, services[name]])) }) });
	assert.deepEqual([sections.size, skills.size], [1, 1]);
	const [section] = sections, [skill] = skills;
	assert.equal(section.interpolate, false, "braces in the example are no prompt variables");
	assert.ok(section.retirement);
	assert.equal(section.text({ agent: "agent" }), VISUAL_GUIDANCE);
	assert.ok(VISUAL_GUIDANCE.includes("`" + skill.name + "`") && skill.name === VISUAL_SKILL, "the short text names the guide");
	assert.equal(skill.content, VISUAL_GUIDE);
	assert.equal(section.text({ scope: "without the skill tool" }), VISUAL_WHOLE, "an agent that cannot load the guide gets it at once");
	assert.ok(VISUAL_WHOLE.includes(VISUAL_GUIDE) && !VISUAL_WHOLE.includes(VISUAL_SKILL), "and is not sent to look for it");
	assert.ok(/^Boxes with arrows, bars and graphs stay plain lines/.test(VISUAL_GUIDE), "an agent that has read the guide does not start to place the boxes of a chart by hand");
	assert.ok(!/<\w/.test(VISUAL_GUIDANCE.replace(/^```visual[\s\S]*?^```$/gm, "")), "markup is only shown inside a block, because a model copies it the way it stands");
	assert.ok(/from that picture: look at it again first with read_image/.test(VISUAL_GUIDE), "a photo the user shared is drawn from the photo, not from memory");
	assert.ok(VISUAL_GUIDE.length < 2200, "the guide holds what a model cannot know, not how a drawing should look");
	assert.ok(VISUAL_GUIDANCE.length + skill.description.length < 1500, "they are part of every conversation");
	let features = {};
	const unbind = bindUiPreferences({ read: () => ({ hideDeepseekLogin: false }), write: async () => {}, readFeatures: () => features, writeFeatures: async value => { features = value; } });
	try {
		await saveUiPreferences({ features: { visuals: false } });
		assert.equal(featureEnabled("visuals"), false);
		assert.deepEqual([sections.size, skills.size], [0, 0]);
		await saveUiPreferences({ features: { visuals: true } });
		assert.deepEqual([sections.size, skills.size], [1, 1]);
	} finally { unbind(); }
});

test("flowcharts and messages written for Mermaid are drawn as well, its other kinds stay code", () => {
	assert.equal(mermaidLines(`---
title: Tests
---
graph TD;
  subgraph Build
  A([Start]) --> B["Run tests (unit)"]
  B --> C{Pass?}
  end
  C -- No --> D[Fix it<br/>push again] --> B
  C -.->|Yes| E((Done)) & F[(Store -> Shelf)]
  classDef red fill:#f00
  class A red`), `Start -> Run tests (unit)
Run tests (unit) -> Pass?
Pass? ->|No| Fix it push again
Fix it push again -> Run tests (unit)
Pass? ->|Yes| Done
Pass? ->|Yes| Store to Shelf`);
	assert.equal(mermaidLines(`sequenceDiagram
  participant C as Client
  C->>+Server: SYN
  Server-->>-C: SYN-ACK
  Note over C,Server: Connected`), `Client -> Server: SYN
Server -> Client: SYN-ACK
Client: Connected`);
	for (const other of ["pie\n  \"Dogs\" : 3", "sequenceDiagram\n  A->>B: Ask\n  loop Daily\n  B->>A: Answer\n  end", "gantt\n  title Plan", "Letter -> Post office", "", "<b>A[0]</b> --> B"]) assert.equal(mermaidLines(other), undefined, other);
	assert.equal(MermaidFence({ code: "pie\n  \"Dogs\" : 3", children: "the code" }), "the code");
});

test("the document is sealed and carries the reply's code unharmed", () => {
	const code = '<p title="a &quot;b&quot;">5 &lt; 6 && "x" -> y</p><script>let a = "</p>" + `"` + 1;\nconst f = x => x + a;\n</script><pre>\nA -> B\n</pre>';
	const outer = visualDocument(code, start({ title: 'A "title" <b>', values: { a: "</script><b>" } }));
	assert.equal(outer.match(/sandbox="allow-scripts"/g).length, 1);
	const attribute = name => new RegExp(name + '="([^"]*)"').exec(outer.slice(outer.indexOf("<iframe")))[1].replaceAll("&quot;", '"').replaceAll("&amp;", "&");
	assert.equal(attribute("title"), 'A "title" <b>');
	const inner = attribute("srcdoc");
	assert.ok(inner.endsWith(code));
	assert.equal(inner.match(/<\/script>/g).length, 2, "stored values cannot close the script");
	for (const page of [outer, inner]) {
		const policy = /Content-Security-Policy" content="([^"]*)"/.exec(page)[1];
		assert.match(policy, /default-src 'none'/);
		assert.match(policy, /frame-src 'none'/);
		assert.doesNotMatch(policy, /https?:|\*|'self'/);
	}
	assert.match(visualDocument('<div style="height:100vh;top:-1.5dvh">', start()), /height:calc\(100 \* 5px\);top:calc\(-1\.5 \* 5px\)/);
	assert.notEqual(visualMark("a"), visualMark("b"));
	assert.deepEqual([letter, SCATTERED].map(isStill), [true, true], "a drawing that never changes opens as a picture");
	assert.equal(isStill(glass), true, "one with inputs opens the way it stands");
	assert.deepEqual(["<button>Go</button>", '<svg onclick="x()"></svg>', "<script>setInterval(step, 50)</script>", '<script>document.createElement("canvas")</script>', "<script>line.onclick = turn</script>"].map(isStill), [false, false, false, false, false], "others stay as they are");
});

const chrome = process.env.CHROME || ["google-chrome", "chromium", "chromium-browser"].map(name => spawnSync("sh", ["-c", "command -v " + name], { encoding: "utf8" }).stdout.trim()).find(Boolean);

/** Runs inside the drawing, as a reply's own code would, and reports to the page outside. */
const probe = body => `<script>addEventListener("DOMContentLoaded", () => setTimeout(async () => {
const q = s => document.querySelector(s), wait = ms => new Promise(done => setTimeout(done, ms)), out = {};
const set = (input, value) => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); };
// The page gives the frame its height first.
for (let i = 0; innerHeight < 5 && i < 60; i++) await wait(25);
try { ${body} } catch (error) { out.error = String(error); }
parent.parent.postMessage({ probe: out }, "*"); }, 200));</script>`;
const boxes = `<input type="range" name="n" title="Number" min="0" max="10" value="4" step="0.5" data-unit="cm" data-play="1">
<select name="kind" title="Kind"><option value="a">First</option><option value="b">Second</option></select>
<svg viewBox="0 0 100 50"><rect id="box" height="10"/><path id="line"/><text id="t" y="40"></text></svg>
<script>const draw = v => { box.setAttribute("width", v.kind === "a" ? v.n : 90); line.setAttribute("d", v.kind === "a" ? "M0 0L10-5" : "M0 0L50-25"); t.textContent = JSON.stringify(v); };</script>`;
/** Whether a chart's boxes keep apart, stay inside and show whole words, and its lines pass beside them, straight or at right angles. */
const LOOK = `const boxes = [...document.querySelectorAll(".dshe-step")], edge = q(".dshe-chart"), named = text => boxes.find(box => box.firstChild.data === text).getBoundingClientRect();
		const square = line => { const points = line.getAttribute("d").split(/(?=[MLQ])/).map(part => [part[0], part.slice(1).split(",").map(Number)]); return points.every(([kind, at], i) => { const from = points[i - 1]?.[1].slice(-2); return kind !== "L" || Math.min(Math.abs(at[0] - from[0]), Math.abs(at[1] - from[1])) < 1; }); };
		const look = () => { const places = boxes.map(box => box.getBoundingClientRect()), origin = edge.getBoundingClientRect(), zoom = origin.width / edge.offsetWidth, lines = [...document.querySelectorAll(".dshe-paths path")];
			return { apart: places.every((a, i) => places.every((b, k) => i === k || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)), inside: places.every(box => box.left >= origin.left && box.right <= origin.right + 0.5), words: boxes.every(box => box.scrollWidth <= box.clientWidth + 1), square: lines.filter((_, i) => i % 2 === 0).every(square),
				free: lines.every(line => { const size = line.getTotalLength(); return Array.from({ length: 60 }, (_, i) => line.getPointAtLength(size * i / 59)).map(({ x, y }) => [x * zoom + origin.left, y * zoom + origin.top]).every(([x, y]) => places.every(box => x < box.left + 1 || x > box.right - 1 || y < box.top + 1 || y > box.bottom - 1)); }) }; };`;
const cases = {
	example: { code: glass + probe(`out.text = q(".dshe-tag").textContent; out.label = q(".dshe-name").innerText.replace(/\\s+/g, " "); set(q("input"), 3); out.moved = q(".dshe-tag").textContent;`) },
	inputs: { code: boxes + probe(`
		out.first = t.textContent; out.shown = q("output").textContent; out.names = [...document.querySelectorAll(".dshe-options button")].map(b => b.textContent + b.getAttribute("aria-pressed"));
		const widths = new Set(), paths = new Set(); document.querySelectorAll(".dshe-options button")[1].click();
		for (let i = 0; i < 40; i++) { widths.add(+box.getAttribute("width")); paths.add(line.getAttribute("d")); await wait(15); }
		out.widths = [...widths]; out.valid = [...paths].every(d => /^M0 0L[\\d.]+ ?-[\\d.]+$/.test(d)); out.last = [box.getAttribute("width"), line.getAttribute("d"), t.textContent];
		document.querySelectorAll(".dshe-options button")[0].click(); await wait(60); set(q("[name=n]"), 6); out.slid = box.getAttribute("width"); await wait(80); out.still = box.getAttribute("width");`) },
	play: { code: boxes + probe(`
		const n = q("[name=n]"), play = q(".dshe-play"); set(n, 0); play.click(); await wait(450); out.mid = +n.value; out.word = play.textContent; set(n, 2); await wait(150); out.held = [n.value, play.textContent];
		play.click(); await wait(1200); out.end = [n.value, play.textContent]; n.setAttribute("data-loop", ""); play.click(); await wait(1350); out.loop = [+n.value < 9, play.textContent]; play.click();`) },
	kept: { code: boxes + probe(`out.first = t.textContent; out.pressed = q("[aria-pressed=true]").textContent; out.shown = q("output").textContent; await wait(250); out.scheme = getComputedStyle(document.documentElement).colorScheme; out.after = t.textContent;`), values: { n: 7, kind: "b" }, retheme: "dark" },
	own: { code: `<label>Mine <input type="range" id="p" min="0" max="1" value="0.25"></label><input type="checkbox" name="on" title="Lid" checked><input type="range" name="price" title="Price" max="5000" step="50" value="1250" data-unit="€"><p id="t"></p><script>function draw(v) { t.textContent = JSON.stringify(v); }</script>`
		+ probe(`out.text = t.textContent; out.label = q("label").textContent.trim(); out.shown = q("output").textContent; q("[name=on]").click(); out.off = JSON.parse(t.textContent).on;`) },
	tall: { code: '<div style="height:100vh">a</div><p>b</p>', stay: 500 },
	still: { code: letter + "\n" + bars + probe(`out.boxes = document.querySelectorAll(".box").length; out.fills = [...document.querySelectorAll(".bar")].map(b => parseInt(/[\\d.]+%/.exec(getComputedStyle(b, "::after").backgroundSize)));`) },
	parts: { code: `<div class="flow"><div class="box">One</div><div class="row"><div class="box" style="--c:var(--c2)">Two</div><div class="box">Three</div></div></div>
		<div id="bars" style="--max:8"><div class="bar" style="--v:2">Short <b>2</b></div><div class="bar" style="--v:8">Long <b>8</b></div></div><div class="bar" id="own" style="width:40%;height:9px"></div>
		<div class="row"><div class="box" id="a"><div class="bar" style="--v:5">A</div></div><div class="box" id="b">B</div></div>` + probe(`
		const at = s => q(s).getBoundingClientRect(), after = s => getComputedStyle(q(s), "::after"), steps = [...q(".flow").children].map(s => s.getBoundingClientRect());
		out.below = steps[1].top - steps[0].bottom > 15; out.arrow = getComputedStyle(q(".row"), "::before").maskImage.startsWith("url("); out.beside = at(".row .box:last-child").left > at(".row .box").right;
		out.fill = after("#bars .bar").backgroundSize; out.full = after("#bars .bar:last-child").backgroundSize; out.own = [at("#own").height, after("#own").content]; out.level = at("#a").top === at("#b").top; out.apart = at("#own").top - at("#bars").bottom;`) },
	wide: { code: `<svg viewBox="0 0 320 60"><text x="160" y="20" text-anchor="middle">${"A line that is wider than the drawing. ".repeat(2)}</text><text x="9" y="4">Top</text><text x="9" y="63">Bottom</text><text x="9" y="400">Out of view</text><rect x="-900" width="20" height="9"/></svg>` + probe(`
		const line = q("text").getBoundingClientRect(), whole = q("svg").getBoundingClientRect(); out.inside = line.left >= whole.left - 1 && line.right <= whole.right + 1; out.kept = q("svg").viewBox.baseVal.width < 640; const box = q("svg").viewBox.baseVal; out.high = box.y < -5 && box.y + box.height > 63 && box.height < 120;`) },
	tags: { code: `<svg viewBox="0 0 320 60"><text x="10" y="20"><b>Bold</b> <small class="s">note</small><br>next</text><rect id="after" width="9" height="9"/></svg><div class="box"><b><big>5</big></b><br>below<small>note</small></div>` + probe(`
		out.whole = q("#after").parentNode.localName; out.text = q("text").textContent; out.bold = getComputedStyle(q("tspan")).fontWeight; out.small = q("tspan.s") !== null; out.gap = q(".box").offsetHeight < 80; out.note = q(".box").innerText.split("\\n").at(-1);`) },
	labels: { code: `<svg viewBox="0 0 320 90"><text id="over" x="20" y="24">Across a line</text><rect x="10" y="50" width="200" height="30" fill="var(--c1)"/><text id="on" x="20" y="70">On a box</text><circle cx="260" cy="65" r="20" fill="white"/><text id="pale" x="250" y="70" fill="#f8f8f8">H</text><path d="M0 30L300 4" stroke="var(--line)" fill="none"/></svg>` + probe(`
		const drawn = id => getComputedStyle(q(id)).strokeWidth; out.top = q("path").nextElementSibling?.localName; out.over = drawn("#over"); out.on = drawn("#on"); out.ground = getComputedStyle(q("#on")).stroke === getComputedStyle(q("rect")).fill; out.pale = getComputedStyle(q("#pale")).fill;`) },
	table: { code: `<table><tr>${"<td>Alongword</td>".repeat(6)}</tr></table><input type="range" name="n" title="Costs" max="5000" value="1000" data-unit="₱/yr"><script>function draw() {}</script>` + probe(`
		const part = q("table").parentElement; out.fits = q("table").getBoundingClientRect().right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth && part.scrollWidth <= part.clientWidth + 1; out.whole = q("td").getClientRects().length === 1 && q("td").offsetHeight < 60; out.shown = q("output").textContent;`) },
	arrows: { code: `<svg viewBox="0 0 320 200"><defs><marker id="m" markerWidth="10" markerHeight="10" refX="7" refY="3" orient="auto"><path d="M0,0 L9,3 L0,6 Z" fill="var(--c1)"/></marker>
		<marker id="dot" markerWidth="8" markerHeight="8" refX="4" refY="4"><circle cx="4" cy="4" r="3"/></marker><marker id="many" markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto"><path d="M0,5 L10,0 M0,5 L10,5 M0,5 L10,10"/></marker></defs>
		<line id="one" x1="40" y1="80" x2="200" y2="80" stroke="var(--c2)" stroke-width="2" marker-start="url(#dot)" marker-end="url(#m)"/><path id="two" d="M40 100H200" stroke="var(--c3)" marker-start="url(#arrow)" marker-end="url(#many)"/></svg>
		<input type="checkbox" name="on" title="On"><script>function draw(v) { one.setAttribute("stroke", v.on ? "var(--c4)" : "var(--c2)"); }</script>` + probe(`
		const head = (id, end) => { const name = /#([^"]+)/.exec(getComputedStyle(q(id))[end])[1]; return document.getElementById(name).firstElementChild; }, same = (id, end) => getComputedStyle(head(id, end)).stroke === getComputedStyle(q(id)).stroke;
		out.colors = [same("#one", "markerEnd"), same("#two", "markerStart")]; out.reach = head("#one", "markerEnd").parentNode.getAttribute("refX"); out.reach = Math.round(out.reach); out.others = [head("#one", "markerStart").localName, head("#two", "markerEnd").getAttribute("d").length];
		q("[name=on]").click(); await wait(50); out.after = same("#one", "markerEnd"); const box = q("svg").viewBox.baseVal; out.room = [box.x, box.y, box.width, box.height].map(Math.round);`) },
	room: { code: `<input type="range" name="n" title="N" value="80"><svg viewBox="0 0 100 100"><path d="M10 90H90" stroke="red"/><circle id="ball" r="5" cx="50"/></svg><script>function draw(v) { ball.setAttribute("cy", 80 - (v.n === 30 ? 60 : v.n === 50 ? 20 : 0)); }</script>` + probe(`
		const box = () => { const at = q("svg").viewBox.baseVal; return [at.y, at.y + at.height].map(Math.round); }; out.first = box(); out.value = q("input").value; out.at = q("input").style.getPropertyValue("--at"); set(q("input"), 30); out.grown = box(); set(q("input"), 80); out.kept = box();`) },
	type: { code: `<svg id="big" viewBox="0 0 640 200"><text id="a" x="10" y="30" font-size="12">Small label</text><text id="b" x="10" y="80" font-size="12">Its neighbor</text><text id="head" x="10" y="150" font-size="60">42</text>
		<rect x="300" y="20" width="90" height="40" fill="#cccccc"/><text id="in" x="345" y="45" text-anchor="middle" font-size="22">A long label</text><text id="over" x="450" y="100" font-size="22">First line</text><text id="under" x="455" y="108" font-size="22">Second line</text></svg>
		<svg id="tight" viewBox="0 0 160 40"><text x="5" y="20" font-size="9">Scaled up</text></svg>` + probe(`
		const px = id => { const text = q(id), at = text.getScreenCTM(); return Math.round(parseFloat(getComputedStyle(text).fontSize) * at.a * 10) / 10; }, box = id => q(id).getBoundingClientRect();
		out.grown = [px("#a"), px("#b")]; out.head = px("#head") > 14; out.inside = box("#in").width <= q("rect").getBoundingClientRect().width; out.apart = box("#under").top >= box("#over").bottom - 1 || box("#over").top >= box("#under").bottom - 1; out.up = px("#tight text");`) },
	scene: { code: `<div class="row"><figure><svg class="scene" viewBox="0 0 60 60"><rect x="10" y="0" width="40" height="60" fill="#b0855a"/></svg><figcaption>Tall</figcaption></figure><figure><svg class="scene" viewBox="0 0 60 60"><rect x="20" y="40" width="20" height="20" fill="#b0855a"/></svg><figcaption>Low</figcaption></figure></div>` + probe(`
		const [tall, low] = document.querySelectorAll("rect"), size = item => item.getBoundingClientRect(), svg = q("svg").getBoundingClientRect(); out.scale = Math.round(size(tall).height / size(low).height * 100) / 100; out.floor = Math.abs(size(tall).bottom - size(low).bottom) < 1;
		out.margin = size(tall).top - svg.top > 3 && svg.bottom - size(tall).bottom > 3; out.beside = document.querySelectorAll("figure")[1].getBoundingClientRect().top === q("figure").getBoundingClientRect().top; out.paper = getComputedStyle(q("svg")).backgroundColor;`) },
	names: { code: `<input type="range" name="n" title="Turn" min="0" max="40" value="10">
		<svg id="thing" class="scene" viewBox="0 0 200 100"><rect x="0" y="40" width="200" height="50" fill="#55708a" data-label="Long body"/><circle id="a" cx="40" cy="90" r="9" fill="#333333" data-label="Front wheel"/><circle cx="60" cy="90" r="9" fill="#333333" data-label="Second wheel"/><g data-label="Lamp"><path d="M192 44V60" stroke="#ddaa33" stroke-width="4"/></g><rect x="90" y="30" width="6" height="10" fill="#aa4433" data-label="Horn"/><g style="display:none" data-label="Trailer"><path d="M10 45H60V70Z"/></g><line x1="0" y1="8" x2="200" y2="8" stroke="#666666" marker-start="url(#arrow)" marker-end="url(#arrow)" data-label="12 m"/></svg>
		<svg id="room" class="scene" viewBox="0 0 300 200"><rect width="300" height="200" fill="#d9d3c8"/><rect x="10" y="10" width="120" height="80" fill="#23364a" data-label="Table"/><rect id="rug" x="150" y="80" width="140" height="110" fill="#eeeeee" data-label="Rug"/></svg>
		<svg id="graph" viewBox="0 0 320 160"><path d="M10 10 200 70" fill="none" stroke="var(--c1)" data-label="Falls"/><g data-label="Rises"><path d="M10 150 200 74" fill="none" stroke="var(--c2)"/></g><line id="force" x1="250" y1="120" x2="250" y2="90" stroke="var(--c3)" marker-end="url(#arrow)" data-label="F"/><line id="gone" x1="40" y1="120" x2="60" y2="120" stroke="var(--bad)" marker-start="url(#arrow)" marker-end="url(#arrow)" data-label="A long name for a measure"/></svg>
		<script>function draw(v) { document.getElementById("a").setAttribute("cx", 20 + v.n); document.getElementById("force").setAttribute("y2", 100 - v.n); document.getElementById("force").dataset.label = "F " + v.n; document.getElementById("gone").style.display = v.n > 30 ? "none" : ""; }</script>` + probe(`
		const tag = name => [...document.querySelectorAll(".dshe-tag")].find(item => item.textContent.replace(/\\u00a0/g, " ") === name), box = item => item.getBoundingClientRect(), apart = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
		const tidy = () => ["#thing", "#room", "#graph"].every(id => { const wrap = q(id).parentNode, all = [...wrap.querySelectorAll(".dshe-tag")].map(box), edge = box(wrap); return all.every((at, i) => at.left >= edge.left - 1 && at.right <= edge.right + 1 && at.top >= edge.top - 1 && at.bottom <= edge.bottom + 1 && all.slice(i + 1).every(other => apart(at, other))); });
		const inside = (name, part) => { const a = box(tag(name)), b = box(q(part)); return a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom; };
		out.tidy = [tidy()]; out.on = [inside("Table", "#room rect:nth-of-type(2)"), inside("Rug", "#rug")]; out.ink = getComputedStyle(tag("Table")).color; out.off = ["Front wheel", "Second wheel", "Lamp", "Horn"].every(name => box(tag(name)).bottom < box(q("#thing rect")).top || box(tag(name)).top > box(q("#a")).bottom || !apart(box(tag(name)), box(q("#thing"))));
		out.lines = [...document.querySelectorAll(".dshe-lines")].map(item => item.querySelectorAll("line").length); const line = q("#thing line"), size = box(tag("12 m")); out.measure = Math.abs((size.top + size.bottom) / 2 - box(line).top) < 2;
		out.ends = box(tag("Falls")).left > box(q("#graph path")).right && box(tag("Falls")).bottom <= box(tag("Rises")).top; const force = box(tag("F 10")).top, wheel = q("#thing + .dshe-lines").innerHTML;
		const long = box(tag("A long name for a measure")), gone = box(q("#gone")), room = q("#graph").viewBox.baseVal.width; out.beside = apart(long, gone) && long.width > 80 && long.width < 100;
		const input = q("input"); input.value = 40; input.dispatchEvent(new Event("input", { bubbles: true })); out.tidy.push(tidy()); out.moved = [box(tag("F 40")).top < force - 10, q("#thing + .dshe-lines").innerHTML !== wheel]; out.count = document.querySelectorAll(".dshe-tag").length; out.hidden = q("#graph").viewBox.baseVal.width < room * 1.1;`) },
	paths: { code: `<div id="room" style="width:340px">
Oil &amp; gas -> Refinery (24 h)
Refinery -> Petrol for cars -> Road -> Filling station
Refinery -> Diesel for heavy vehicles -> Railway -> Filling station
Refinery -> Bitumen
Filling station -> Is the tank empty? -> Refinery

Bitumen for roads -> Road works
</div>` + probe(`
		${LOOK}
		out.steps = boxes.map(box => box.innerText.replace("\\n", "|")).join(", "); out.narrow = look(); q("#room").style.width = "700px"; Object.defineProperty(window, "innerWidth", { value: innerWidth + 1 }); dispatchEvent(new Event("resize")); await wait(200); out.wide = look();
		out.row = named("Petrol for cars").top === named("Diesel for heavy vehicles").top; out.meet = named("Filling station").top > named("Railway").bottom; out.colors = new Set(boxes.map(box => getComputedStyle(box).backgroundColor)).size;`) },
	below: { code: `<div id="room" style="width:332px">
School -> Languages -> French for beginners
Languages -> Spanish literature
Languages -> Latin
School -> Sciences -> Physics laboratory -> Open day
Sciences -> Chemistry laboratory
School -> Sports -> Swimming -> Open day
</div>` + probe(`
		${LOOK}
		out.look = look(); const lessons = ["French for beginners", "Spanish literature", "Latin"].map(named); out.column = lessons.every((box, i) => !i || box.top >= lessons[i - 1].bottom); out.row = named("Languages").top === named("Sports").top;
		out.near = Math.max(...[...document.querySelectorAll(".dshe-paths path")].map(line => line.getTotalLength())) < edge.offsetHeight;`) },
	broad: { code: Array.from({ length: 20 }, (_, i) => `Sun -> Planet${i}\nMoon -> Planet${i}`).join("\n") + "\n" + probe(`${LOOK}
		out.look = look(); out.fits = boxes.every(box => { const at = box.getBoundingClientRect(); return at.left >= 0 && at.right <= innerWidth + 1; }) && document.documentElement.scrollWidth <= innerWidth;`) },
	picture: { code: letter, picture: true },
	scattered: { code: SCATTERED, picture: true },
	measures: { code: `<svg width="0" height="0"><defs><linearGradient id="shine"><stop stop-color="#222222"/><stop offset="1" stop-color="#dddddd"/></linearGradient></defs></svg><div style="display:grid;grid-template-columns:1fr 1fr">` + ["one", "two"].map(id => `<svg id="${id}" class="scene" viewBox="0 0 300 220">
		<g data-label="Street lamp"><line class="pole" x1="60" y1="20" x2="60" y2="180" stroke="url(#shine)" stroke-width="6"/><circle cx="60" cy="18" r="8" fill="#ffcc55"/></g><rect x="100" y="60" width="40" height="70" fill="#111111" data-label="Sign"/><rect x="150" y="100" width="90" height="80" fill="#4466aa" data-label="Letter box"/><path d="M0 180H300" stroke="#777777"/>
		${[["160", 30, 20, 30, 180], ["150", 90, 30, 90, 180], ["60", 0, 192, 60, 192], ["40", 60, 192, 100, 192], ["40 wide", 100, 192, 140, 192], ["10", 140, 192, 150, 192], ["90", 150, 192, 240, 192]].map(([name, ...at]) => `<line ${["x1", "y1", "x2", "y2"].map((key, i) => `${key}="${at[i]}"`).join(" ")} stroke="#555555" marker-start="url(#arrow)" marker-end="url(#arrow)" data-label="${name}"/>`).join("")}</svg>`).join("") + "</div>" + probe(`
		const box = item => item.getBoundingClientRect(), wraps = ["#one", "#two"].map(id => q(id).parentNode), tags = [...wraps[0].querySelectorAll(".dshe-tag")], meets = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
		const pole = q("#one .pole"), colors = q(/#([^")]+)/.exec(getComputedStyle(pole).stroke)[0]); out.pole = [colors.getAttribute("gradientUnits"), colors.gradientTransform.baseVal.consolidate().matrix.a];
		out.below = box(wraps[1]).top >= box(wraps[0]).bottom; out.large = box(q("#one path")).width > 200; out.free = tags.every((a, i) => tags.slice(i + 1).every(b => !meets(box(a), box(b))));
		const tag = name => tags.find(item => item.textContent === name), at = box(tag("160")), line = box(q('#one [data-label="160"]')); out.on = at.left < line.left && at.right > line.right; out.dark = meets(box(tag("150")), box(q("#one rect")));
		const lines = [...wraps[0].querySelectorAll(".dshe-lines line")]; out.close = !lines.length; out.lines = lines.every(line => Array.from({ length: 21 }, (_, i) => { const [x, y] = [["x1", "x2"], ["y1", "y2"]].map(([a, b]) => +line.getAttribute(a) + (line.getAttribute(b) - line.getAttribute(a)) * i / 20); return { left: x + box(wraps[0]).left, right: x + box(wraps[0]).left, top: y + box(wraps[0]).top, bottom: y + box(wraps[0]).top }; }).every(point => tags.every(item => { const at = box(item); return !(point.left > at.left && point.left < at.right && point.top > at.top && point.top < at.bottom); })));`) },
	cycle: { code: "Egg -> Caterpillar -> Chrysalis\nChrysalis -> Butterfly -> Egg\nLeaf -> Egg on a leaf\n" + probe(`out.steps = document.querySelectorAll(".dshe-step").length; out.talk = Boolean(q(".dshe-talk")); out.lines = document.querySelectorAll(".dshe-paths path").length;`) },
	talk: { code: "Browser -> Server: GET /page\nServer -> Store: Which names?\nStore -> Server: Ann & Bo\nServer: Fills in the names\nServer -> 200 OK -> Browser\n" + probe(`
		const say = [...document.querySelectorAll(".dshe-say")]; out.heads = [...document.querySelectorAll(".dshe-talk > .box")].map(box => box.textContent); out.said = say.map(item => (item.matches(".dshe-back") ? "< " : item.matches(".dshe-self") ? "= " : "> ") + item.textContent);
		const at = say.map(item => item.getBoundingClientRect()); out.order = at.every((box, i) => !i || box.top >= at[i - 1].bottom); out.span = at[1].left > at[0].left && Math.abs(at[0].left - at[4].left) < 1;`) },
	stack: { code: `<style>html{width:360px}</style><div class="row" id="long"><div class="box"><b>First</b><br><small>${"one part of a longer sentence ".repeat(4)}</small></div><div class="box">Two</div><div class="box">Three</div></div>
		<div class="row" id="short"><div class="box"><b>First</b><br><small>3 of 4 letters</small></div><div class="box">Two</div><div class="box">Three</div></div>` + probe(`
		const rows = id => new Set([...document.querySelectorAll(id + " .box")].map(box => Math.round(box.getBoundingClientRect().top))).size;
		out.narrow = [rows("#long"), rows("#short")]; document.documentElement.style.width = "590px"; Object.defineProperty(window, "innerWidth", { value: innerWidth + 1 }); dispatchEvent(new Event("resize")); await wait(200); out.wide = [rows("#long"), rows("#short")];`) },
	suit: { code: `<input type="range" name="n" min="0" max="1" value="0"><svg id="plain" class="scene" viewBox="0 0 200 100"><path d="M0 99H200" stroke="#888"/><circle cx="100" cy="50" r="3" fill="#c33" data-label="Ball"/></svg>
		<svg id="night" class="scene" viewBox="0 0 200 100" style="background:#0f1a33"><path d="M0 99H200" stroke="#888"/><circle cx="100" cy="50" r="3" fill="#c33" data-label="Moon"/><path id="low" d="M0 99H200" stroke="var(--muted)"/></svg>
		<svg id="dusk" class="scene" viewBox="0 0 200 100" style="background:linear-gradient(#101a40,#30406a)"><path d="M0 99H200" stroke="#888"/><circle cx="100" cy="50" r="3" fill="#c33" data-label="Star"/></svg>
		<svg id="day" class="scene" viewBox="0 0 200 100" style="background:#0f1a33"><path d="M0 99H200" stroke="#888"/><circle cx="100" cy="50" r="3" fill="#c33" data-label="Cloud"/></svg>
		<div class="box" id="pale" style="background:#bfe3f2">Pale <small>small</small></div><div class="box" id="deep" style="background:#102c4a">Deep</div>
		<script>function draw(v) { document.getElementById("day").style.background = v.n ? "#cfe6f5" : "#0f1a33"; }</script>` + probe(`
		const tone = item => { const [r, g, b] = getComputedStyle(item).color.match(/[\\d.]+/g).map(Number); return r + g + b > 600 ? "white" : r + g + b < 160 ? "dark" : "between"; }, name = text => [...document.querySelectorAll(".dshe-tag")].find(item => item.textContent === text);
		out.names = ["Ball", "Moon", "Star", "Cloud"].map(text => tone(name(text))).join(" "); out.boxes = [tone(q("#pale")), tone(q("#pale small")), tone(q("#deep"))].join(" ");
		const input = q("input"); input.value = 1; input.dispatchEvent(new Event("input", { bubbles: true })); out.day = tone(name("Cloud")); input.value = 0; input.dispatchEvent(new Event("input", { bubbles: true })); out.back = tone(name("Cloud"));`) },
	crowd: { code: `<div style="width:260px"><svg class="scene" viewBox="0 0 120 80">${Array.from({ length: 12 }, (_, i) => `<circle cx="${10 + i % 6 * 20}" cy="${i < 6 ? 20 : 60}" r="7" fill="#446688" data-label="Component number ${"abcdefghijkl"[i]} of the large machine"/>`).join("")}</svg></div>` + probe(`
		out.numbers = [...document.querySelectorAll(".dshe-number")].map(tag => +tag.textContent).sort((a, b) => a - b).join(" "); const list = [...document.querySelectorAll(".dshe-key li")]; out.listed = new Set(list.map(item => item.textContent)).size; out.order = [...document.querySelectorAll(".dshe-number")].map(tag => [tag.getBoundingClientRect(), +tag.textContent]).sort(([a], [b]) => (Math.abs(a.top - b.top) > 40 ? a.top - b.top : a.left - b.left)).map(([, number]) => number).join(" ") === out.numbers; out.below = list[0].getBoundingClientRect().top >= q("svg").getBoundingClientRect().bottom; out.ink = getComputedStyle(list[0]).color;`) },
	bench: { code: `<div style="width:340px"><svg id="bench" class="scene" viewBox="0 0 240 200"><rect width="240" height="180" fill="#dcdcd8" data-label="Workshop wall"/><path d="M0 180H240" stroke="#777777"/>
		<rect x="20" y="100" width="70" height="80" fill="#a87848" data-label="Tool cabinet with drawers"/><rect x="90" y="92" width="90" height="8" fill="#8a5c34" data-label="Worktop made of beech"/><rect x="180" y="20" width="40" height="160" fill="#5a7f9f" data-label="Locker for the machines"/><rect x="90" y="100" width="90" height="80" fill="#c9b38c" data-label="Boxes with screws"/>
		<g data-label="Work lamp on its arm"><path d="M100 92V40H140" fill="none" stroke="#444444" stroke-width="3"/><circle cx="140" cy="46" r="10" fill="#d9d9d9"/></g><circle cx="140" cy="46" r="10" fill="#e8b84a" data-label="Bulb and its shade"/><rect x="20" y="20" width="70" height="80" fill="#7a8f5a" data-label="Shelf for the paint"/>
		${[["70 cm", 20, 188, 90, 188], ["90 cm", 90, 188, 180, 188], ["40 cm", 180, 188, 220, 188], ["200 cm overall", 20, 196, 220, 196], ["160 cm", 230, 20, 230, 180], ["80 cm", 10, 100, 10, 180]].map(([name, ...at]) => `<line ${["x1", "y1", "x2", "y2"].map((key, i) => `${key}="${at[i]}"`).join(" ")} marker-start="url(#arrow)" marker-end="url(#arrow)" data-label="${name}"/>`).join("")}</svg></div>` + probe(`
		const box = item => item.getBoundingClientRect(), list = [...document.querySelectorAll(".dshe-key li")].map(item => item.textContent), numbers = [...document.querySelectorAll(".dshe-number")]; out.listed = list.length; out.lines = document.querySelectorAll(".dshe-lines line").length;
		out.own = numbers.every(tag => { const at = box(tag), hit = document.elementsFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2).find(item => item.closest("[data-label]")); return hit?.closest("[data-label]").dataset.label === list[tag.textContent - 1]; });
		out.size = Math.round(box(numbers[0]).width); out.seen = getComputedStyle(q("#bench line")).stroke !== "none";
		const sizes = [...document.querySelectorAll(".dshe-measure")], tops = sizes.slice(0, 3).map(tag => Math.round(box(tag).top)), overall = box([...document.querySelectorAll("#bench line")][3]).top;
		out.sizes = sizes.map(tag => tag.textContent); out.row = new Set(tops).size === 1; out.clear = overall > box(sizes[0]).bottom;
		out.ticks = /^M0 -[\\d.]+V/.test(document.querySelector(/#[\\w-]+/.exec(getComputedStyle(q("#bench line")).markerEnd)[0] + " path").getAttribute("d"));`) },
	// Words read well at every width: they grow with the drawing while there is room.
	words: { code: `<div style="width:340px"><svg id="app" class="scene" viewBox="0 0 200 400"><rect width="200" height="400" fill="#ffffff"/>${[8, 9, 10, 12, 16, 24, 9, 10].map((size, i) => `<text x="12" y="${40 + i * 40}" font-size="${size}" fill="#999999">Word ${i}</text>`).join("")}</svg></div>` + probe(`
		const texts = [...document.querySelectorAll("#app text")], sizes = texts.map(text => parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM().a); out.small = Math.min(...sizes) >= 9; out.order = Math.round(sizes[5] / sizes[0] * 10) / 10; out.color = getComputedStyle(texts[0]).fill; `) },
	sideways: { code: `<input type="range" name="n" min="0" max="10" value="1"><svg id="board" class="scene" viewBox="0 0 900 200"><rect width="900" height="200" fill="#ffffff"/>${Array.from({ length: 36 }, (_, i) => `<rect x="${i % 12 * 75}" y="${Math.floor(i / 12) * 60}" width="70" height="50" fill="#eeeeee"/><text x="${i % 12 * 75 + 4}" y="${Math.floor(i / 12) * 60 + 30}" font-size="11" fill="#111111">Ticket ${i + 10}</text>`).join("")}</svg>
		<div id="own" style="overflow-x:auto;padding:10px"><div style="white-space:nowrap">${"one long line of code ".repeat(12)}</div></div><div id="short" style="overflow:hidden;white-space:nowrap">${"A long name ".repeat(20)}</div><script>function draw() {}</script>` + probe(`
		const fits = part => { const at = part.getBoundingClientRect(); return at.left >= 0 && at.right <= innerWidth + 1 && (part.scrollWidth <= part.clientWidth + 1 || part.localName === "svg"); };
		out.board = fits(q("#board")); out.own = fits(q("#own")); out.short = getComputedStyle(q("#short")).zoom; out.page = document.documentElement.scrollWidth <= innerWidth; out.input = getComputedStyle(q("input")).zoom;`) },
	// A page for a wide screen is shown whole and smaller, the way it was designed.
	page: { code: `<div style="overflow-x:auto"><div style="min-width:880px;display:flex"><aside id="menu" style="flex:0 0 190px;padding:14px">Menu</aside><main id="main" style="flex:1;padding:20px">
		<div id="cards" style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px">${["Revenue today", "Orders today", "Visitors today", "Average basket"].map(name => `<div style="padding:14px;border:1px solid #777777"><div>${name}</div><b style="font-size:24px">$1,284</b></div>`).join("")}</div></main></div></div>
		<div id="plans" style="display:flex;width:760px"><div style="flex:1">One plan for a small team</div><div style="flex:1">One plan for a company</div></div>
		<table id="prices"><tr><th>Provider</th><th>Monthly</th><th>Storage</th><th>Response</th><th>Contract</th></tr><tr><td>First</td><td>$19.00</td><td>100 GB</td><td>1 hour</td><td>6 months</td></tr></table>` + probe(`
		const at = id => q(id).getBoundingClientRect(); out.inside = [...document.querySelectorAll("div,aside,main,td,th")].every(item => item.getBoundingClientRect().right <= innerWidth + 1);
		out.beside = at("#main").left >= at("#menu").right - 1; out.cards = getComputedStyle(q("#cards")).gridTemplateColumns.split(" ").length;`) },
	// Smaller words are enough here.
	closer: { code: `${[1, 2, 3].flatMap(a => [1, 2, 3, 4, 5].map(b => `Input ${a} -> Hidden ${b}`)).join("\n")}\n<p>And who talks to whom:</p>\nBrowser -> Load balancer: GET\nLoad balancer -> Web server: forwards\nWeb server -> Session store: asks\nSession store -> Web server: user\nWeb server -> Database: query\nWeb server -> Mail service: receipt\nWeb server -> Browser: page\n` + probe(`
		out.charts = document.querySelectorAll(".dshe-chart,.dshe-talk").length; out.fits = document.documentElement.scrollWidth <= innerWidth; out.words = [...document.querySelectorAll(".dshe-step,.dshe-talk>.box")].every(box => parseFloat(getComputedStyle(box).fontSize) >= 11 && box.scrollWidth <= box.clientWidth + 1 && box.getBoundingClientRect().right <= innerWidth);`) },
	// It fits, so it stays as it is.
	fitting: { code: `<div style="display:flex"><aside id="menu" style="flex:0 0 100px;overflow:hidden;white-space:nowrap">A long name that is cut</aside><main id="main" style="flex:1">Main</main></div>` + probe(`out.beside = q("#main").getBoundingClientRect().left >= 100; out.zoom = [...document.querySelectorAll("body *")].some(item => item.style.zoom);`) },
	poster: { code: `<div style="overflow-x:auto"><div style="width:max-content;white-space:nowrap;background:#eeeeee;color:#111111;height:300px">${"one long line of code ".repeat(8)}</div></div>`, picture: true },
	long: { code: Array.from({ length: 12 }, (_, i) => "Step " + (i + 1)).join(" -> ") + " -> Step 1\n" + probe(`${LOOK} out.look = look(); const at = boxes.map(box => box.getBoundingClientRect());
		out.straight = at.slice(1).every((box, i) => box.top > at[i].bottom && Math.abs(box.left + box.width / 2 - at[i].left - at[i].width / 2) < 1); out.lines = document.querySelectorAll(".dshe-paths path").length;`) },
	views: { code: `<input type="range" name="n" title="Turn" min="0" max="40" value="10">${["Top", "Front"].map((name, i) => `<section data-view="${name}"><svg id="view${i}" viewBox="0 0 200 100"><rect class="part" x="20" y="20" width="50" height="50" fill="#777777" data-label="Part ${i}"/></svg></section>`).join("")}
<script>function draw(v) { document.querySelectorAll(".part").forEach(part => part.setAttribute("x", v.n)); }</script>` + probe(`
		const buttons = [...document.querySelectorAll(".dshe-views button")], look = () => ["view0", "view1"].map(id => document.getElementById(id).closest("section").offsetHeight > 50);
		out.names = buttons.map(button => button.textContent); out.first = look();
		set(q("input"), 30); buttons[1].click(); await wait(500); out.second = look(); out.moved = [...document.querySelectorAll(".part")].map(part => part.getAttribute("x")); out.pressed = buttons.map(button => button.getAttribute("aria-pressed"));`) },
	inside: { code: `<svg id="box" viewBox="0 0 300 200"><rect data-view="Closed" x="80" y="100" width="100" height="60" fill="#777777"/><rect id="open" data-view="Open" x="80" y="20" width="160" height="140" fill="#777777"/></svg>` + probe(`
		const box = document.getElementById("box"), look = () => [box.getAttribute("viewBox"), Math.round(box.getBoundingClientRect().height)].join(), hidden = () => getComputedStyle(q("#open")).display === "none";
		const first = look(), away = hidden(); document.querySelectorAll(".dshe-views button")[1].click(); await wait(500); out.same = [first, look()]; out.shown = [away, hidden()];`) },
	values: { code: `<input type="range" name="n" title="Size" min="0" max="10" value="4"><svg class="scene" viewBox="0 0 100 100"><rect id="r" height="90" fill="#777777"/></svg><script>function draw(v) { r.setAttribute("width", v.n * 10); }</script>`, picture: true },
	graph: { code: `<input type="range" name="rate" title="Rate" min="0" max="10" value="5">
x: Years 0 to 30
y: Balance, $
Saved: 1000 * (1 + rate/100)^x
Same: -x^2 + 1000
Half: 500 + 0x + 100log10(1) + 0e^(-x) + 0(x + 1)(x - 1) + 0*2πx + 1.5e3*0 − 0·x
Goal: (20, 2000)
Measured: (0, 900) (10, 1500) (30, 3000)
Note: rounded
Prices stay as they are.
` + probe(`const texts = kind => [...document.querySelectorAll(".dshe-graph " + kind)].map(item => item.textContent), curve = i => document.querySelectorAll(".dshe-curve")[i].getAttribute("d").split(/[ML]/).filter(Boolean).map(part => part.split(" ").map(Number));
		const ends = curve(0), grid = [...document.querySelectorAll(".dshe-graph text")]; out.names = texts(".dshe-legend > *"); out.note = texts("> svg ~ *"); out.point = texts(".dshe-point"); out.dots = document.querySelectorAll(".dshe-graph circle").length;
		out.ticks = texts(".dshe-tick").slice(0, 12); out.rises = ends[0][1] > ends[120][1] && ends[120][1] > ends[240][1]; out.falls = curve(1)[0][1] < curve(1)[60][1]; out.flat = new Set(curve(2).map(at => at[1])).size === 1; out.points = curve(3).length;
		const input = q("input"); input.value = 0; input.dispatchEvent(new Event("input", { bubbles: true })); out.level = curve(0)[0][1] === curve(0)[240][1];
		const edge = q(".dshe-graph svg").getBoundingClientRect(); out.inside = grid.every(item => { const at = item.getBoundingClientRect(); return !item.isConnected || (at.left >= edge.left - 1 && at.right <= edge.right + 6); });`) },
	// What other models write for the same: lists, brackets, "=", LaTeX, thousands and a "<" in a formula.
	spelled: { code: "- y = Price [0, 30]\n- x = Weight, 0 to 20\n- Standard: x < 10 ? 8 : 20\n- y = \\frac{x}{2} + 1^{2}\n- Goal = (10, 6)\n- Seen: [[0, 5], [20, 25]]\n" + probe(`const curves = [...document.querySelectorAll(".dshe-curve")].map(curve => curve.getBoundingClientRect());
		out.curves = curves.length; out.names = [...document.querySelectorAll(".dshe-legend>*")].map(item => item.textContent); out.point = document.querySelectorAll(".dshe-point").length;
		out.ticks = [...document.querySelectorAll(".dshe-tick")].map(item => item.textContent).filter(text => /^(30|20|Price|Weight)$/.test(text)).sort();`) },
	says: { code: "1. Office --stays--> Van\n2. Office -->|goes abroad| Plane\n" + probe(`const at = name => [...document.querySelectorAll(".dshe-step")].find(step => step.textContent === name)?.getBoundingClientRect(), [office, stays, van, abroad, plane] = ["Office", "stays", "Van", "goes abroad", "Plane"].map(at);
		out.between = office.bottom < stays.top && stays.bottom < van.top && abroad.bottom < plane.top; out.over = Math.abs(stays.left + stays.width / 2 - van.left - van.width / 2) < 1; out.boxes = document.querySelectorAll(".box").length; out.lines = document.querySelectorAll(".dshe-paths path").length;`) },
	// A sun that sticks out of the drawing, one far larger than it, a name for nothing and a name on a gradient.
	outside: { code: `<svg class="scene" viewBox="0 0 320 160" style="background:#0b1026"><radialGradient id="g"><stop stop-color="#fff8d2"/><stop offset="1" stop-color="#ffb84d"/></radialGradient>
		<circle id="sun" cx="0" cy="80" r="60" fill="#ffcf4d"/><circle id="earth" cx="70" cy="80" r="16" fill="#3b82d0" data-label="Earth"/><circle id="star" cx="230" cy="80" r="50" fill="url(#g)" data-label="Star"/><g data-label="Nothing"><circle cx="150" cy="80" r="0"/></g></svg>` + probe(`const at = part => part.getBoundingClientRect(), tag = name => [...document.querySelectorAll(".dshe-tag")].find(item => item.textContent === name), svg = at(document.querySelector("svg.scene")), sun = at(document.querySelector("#sun")), earth = at(tag("Earth"));
		out.whole = sun.left >= svg.left; out.beside = earth.right < sun.left || earth.left > sun.right || earth.bottom < sun.top || earth.top > sun.bottom || earth.left > at(document.querySelector("#earth")).left; out.star = getComputedStyle(tag("Star")).color; out.nothing = Boolean(tag("Nothing"));`) },
	unfed: { code: `<p id="left">2:37 left</p><script>function draw(v) { document.getElementById("left").textContent = Math.round(225 - v.at) + " left"; }</script>` + probe(`out.text = document.getElementById("left").textContent;`) },
	unfit: { code: `<p id="left">2:37 left</p><script>function draw(v) { document.getElementById("left").textContent = v.at.toFixed(1); }</script>` + probe(`out.text = document.getElementById("left").textContent;`) },
	floor: { code: "x: Time 0 to 4 s\ny: Height 0 to 8 m\nBall: 15x - 5x^2\nRope: 9\nUnder the floor: (3.5, 52.5 - 61.25)\n" + probe(`const words = [...document.querySelectorAll(".dshe-tick")].map(item => item.textContent); out.ends = [words[0], words.findLast((_, i) => i < words.indexOf("0", 1))]; out.lines = document.querySelectorAll(".dshe-curve").length; out.dots = document.querySelectorAll(".dshe-spot").length;`) },
	early: { code: `<p id="t"></p><input type="range" name="n" title="N" value="3" max="9"><script>function draw(v) { t.textContent = v.n; } draw();</script>` + probe(`out.text = t.textContent;`) },
	throws: { code: "<svg viewBox='0 0 9 9'></svg><script>function draw() { missing(); }</script>" },
	syntax: { code: "<p>x</p><script>function draw( {</script>" },
	empty: { code: "<script>let a = 1;</script>" },
	sealed: { stay: 1000, code: base => `<p>x</p><a id="l" href="${base}/link">go</a><img src="${base}/img"><link rel="stylesheet" href="${base}/css"><script src="${base}/js"></script><meta http-equiv="refresh" content="1;url=${base}/refresh">`
		+ probe(`try { parent.parent.document.body; out.page = "open"; } catch { out.page = "closed"; } try { localStorage.x; out.storage = "open"; } catch { out.storage = "closed"; }
		await fetch("${base}/fetch", { mode: "no-cors" }).then(() => out.fetch = "open", () => out.fetch = "closed"); navigator.sendBeacon?.("${base}/beacon", "x"); try { new WebSocket("${base.replace("http", "ws")}/socket"); } catch {}
		out.window = window.open("${base}/window") ? "open" : "closed"; const frame = document.createElement("iframe"); frame.src = "${base}/frame"; document.body.append(frame);
		try { top.location = "${base}/top"; } catch {} l.click(); setTimeout(() => { location.href = "${base}/self"; }, 200);`) }
};

test("a drawing that ends with a tag gives the text after it back", () => {
	assert.deepEqual(visualEnd("<svg></svg>\n</visual>\n\n### Outside\n- **Fly**\n"), ["<svg></svg>", "### Outside\n- **Fly**"]);
	assert.deepEqual(visualEnd("<svg></svg>\n</visual>"), ["<svg></svg>", ""]);
	assert.deepEqual(visualEnd("<p></visual></p>\n"), ["<p></visual></p>\n"]);
});

test("a white label is readable on every deep color", () => {
	const part = (hex, i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255, light = color => color.reduce((sum, value, i) => sum + [0.2126, 0.7152, 0.0722][i] * (value <= 0.04 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4), 0.05);
	for (const scheme of ["light", "dark"]) for (const [name, value] of Object.entries(visualColors(scheme)).filter(([key]) => /^d\d/.test(key))) {
		const [, color, share, ground] = /(#\w{6}) (\d+)%,(#\w{6})/.exec(value), mixed = [0, 1, 2].map(i => part(color, i) * share / 100 + part(ground, i) * (1 - share / 100));
		assert.ok(1.05 / light(mixed) > 4.3, scheme + " " + name + " " + 1.05 / light(mixed));
	}
});

test("drawings work in a browser and nothing leaves them", { skip: chrome ? false : "no Chrome found", timeout: 60000 }, async () => {
	const profile = mkdtempSync(join(tmpdir(), "enhanced-visuals-")), reached = [];
	let report;
	const done = new Promise(resolve => { report = resolve; });
	const server = http.createServer((req, res) => {
		if (req.url === "/done") { let text = ""; req.on("data", part => { text += part; }).on("end", () => { res.end(); report(JSON.parse(text)); }); return; }
		if (req.url === "/") { res.setHeader("content-type", "text/html"); return res.end(page()); }
		if (req.url !== "/favicon.ico") reached.push(req.url);
		res.end();
	});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	const base = "http://127.0.0.1:" + server.address().port;
	const json = value => JSON.stringify(value).replace(/</g, "\\u003c");
	const page = () => `<!doctype html><meta charset="utf-8"><body><script>
		const cases = ${json(Object.entries(cases).map(([name, item]) => ({ name, stay: item.stay ?? 0, retheme: item.retheme && theme(item.retheme), html: visualDocument(typeof item.code === "function" ? item.code(base) : item.code, start({ values: item.values, open: item.open, picture: item.picture })) })))};
		const inspect = async src => { const image = new Image(); image.src = src; await image.decode(); const { naturalWidth: width, naturalHeight: height } = image, pen = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d"); pen.drawImage(image, 0, 0);
			const points = new Uint32Array(pen.getImageData(0, 0, width, height).data.buffer), has = color => points.includes((255 << 24 | parseInt(color.repeat(3), 16)) >>> 0); return { wide: width > 2600, sharp: width > 700 && height > 600, ground: points[0] === 0xffffffff, text: has("11"), boxes: has("ee"), lower: points.slice(width * Math.round(height * 0.6)).includes((255 << 24 | 0x111111) >>> 0) }; };
		const run = item => new Promise(done => { const frame = document.createElement("iframe"), got = {}; frame.sandbox = "allow-scripts"; frame.style.cssText = "display:block;width:340px;height:1px;border:0";
			addEventListener("message", event => { if (event.source !== frame.contentWindow[0]) return; const message = event.data.dsheVisual; if (event.data.probe) got.probe = event.data.probe; if (message?.error) got.error = message.error; if (message?.values) got.values = message.values; if (message?.picture) inspect(message.picture).then(seen => { got.picture = seen; });
				if (message?.height) { got.height = message.height; frame.style.height = message.height + "px"; } if (message?.ready && item.retheme) setTimeout(() => frame.contentWindow[0].postMessage({ dsheTheme: item.retheme }, "*"), 300); });
			const begin = performance.now(), finish = () => { frame.remove(); done([item.name, got]); };
			const look = () => got.error || got.probe || got.picture || (item.name === "tall" && got.height) ? setTimeout(finish, item.stay) : performance.now() - begin > 6000 ? finish() : setTimeout(look, 50);
			frame.srcdoc = item.html; document.body.prepend(frame); look(); });
		// Chrome slows a frame down while it takes it for invisible, and without a screen it only looks when the page changes.
		const change = () => { document.title = document.body.style.paddingBottom = performance.now() % 50 + "px"; requestAnimationFrame(change); }; change();
		(async () => { const out = {}; for (const item of cases) { const [name, got] = await run(item); out[name] = got; } await fetch("/done", { method: "POST", body: JSON.stringify(out) }); })();</script>`;
	const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-timer-throttling", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--window-size=400,900", "--lang=en-US",
		...(process.env.CI ? ["--no-sandbox"] : []), "--user-data-dir=" + profile, base + "/"], { stdio: "ignore" });
	try {
		const got = await Promise.race([done, new Promise((_, reject) => setTimeout(() => reject(new Error("the browser did not report")), 45000).unref()), new Promise((_, reject) => child.on("exit", code => reject(new Error("the browser stopped: " + code))))]);
		for (const [name, item] of Object.entries(got)) assert.equal(item.probe?.error, undefined, name);

		assert.deepEqual(got.example.probe, { text: "7\u00a0cm", label: "Filled to 7 cm", moved: "3\u00a0cm" }, "the example in the instruction");
		assert.ok(got.example.height > 150);
		assert.deepEqual(got.still.probe, { boxes: 8, fills: [33] }, "the still examples in the instruction");

		const inputs = got.inputs.probe;
		assert.equal(inputs.first, '{"n":4,"kind":"a"}');
		assert.equal(inputs.shown, "4.0 cm");
		assert.deepEqual(inputs.names, ["Firsttrue", "Secondfalse"]);
		assert.ok(inputs.widths.length > 5 && inputs.widths[0] < 30 && inputs.widths.every((width, i) => !i || width >= inputs.widths[i - 1]), "shapes glide to an option: " + inputs.widths);
		assert.ok(inputs.valid, "paths stay valid on the way");
		assert.deepEqual(inputs.last, ["90", "M0 0L50-25", '{"n":4,"kind":"b"}']);
		assert.deepEqual([inputs.slid, inputs.still], ["6", "6"], "a slider acts at once and ends a glide");
		assert.deepEqual(got.inputs.values, { n: 6, kind: "a" }, "the page learns the values");

		const play = got.play.probe;
		assert.ok(play.mid > 1.5 && play.mid < 8, "play moves the slider: " + play.mid);
		assert.equal(play.word, "Pause");
		assert.deepEqual(play.held, ["2", "Play"], "touching the slider pauses it");
		assert.deepEqual(play.end, ["10", "Play"]);
		assert.deepEqual(play.loop, [true, "Pause"]);

		const kept = got.kept.probe;
		assert.deepEqual([kept.first, kept.pressed, kept.shown], ['{"n":7,"kind":"b"}', "Second", "7.0 cm"]);
		assert.deepEqual([kept.scheme, kept.after], ["dark", kept.first], "a new theme keeps the values");

		assert.deepEqual(got.own.probe, { text: '{"p":0.25,"on":true,"price":1250}', label: "Mine", shown: "€1,250", off: false }, "markup without a title stays as written");
		assert.deepEqual(got.parts.probe, { below: true, arrow: true, beside: true, fill: "calc(25% - 5px) 100%, 25% 6px, auto, auto, auto", full: "calc(100% - 5px) 100%, 100% 6px, auto, auto, auto", own: [9, "none"], level: true, apart: 14 }, "the ready-made parts");
		assert.deepEqual(got.wide.probe, { inside: true, kept: true, high: true }, "text in an SVG is not cut off");
		assert.deepEqual(got.tags.probe, { whole: "svg", text: "Bold note next", bold: "600", small: true, gap: true, note: "below note" }, "HTML tags in an SVG's text do not end it");
		assert.deepEqual(got.labels.probe, { top: "text", over: "4px", on: "4px", ground: true, pale: "rgb(0, 0, 0)" }, "labels stay readable across a line");
		assert.deepEqual(got.table.probe, { fits: true, whole: true, shown: "₱1,000/yr" }, "a wide table becomes smaller instead of being cut off");
		assert.deepEqual(got.arrows.probe, { colors: [true, true], reach: -4, others: ["circle", 33], after: true, room: [0, 74, 240, 33] }, "arrowheads take the color of their line, other markers stay");
		assert.deepEqual(got.room.probe, { first: [53, 92], value: "80", at: "0.8", grown: [15, 92], kept: [15, 92] }, "empty bands go, and come back where a value needs them");
		assert.deepEqual(got.type.probe, { grown: [11, 11], head: true, inside: true, apart: true, up: 11.3 }, "labels have a readable size, fit their box and keep apart");
		assert.deepEqual(got.scene.probe, { scale: 3, floor: true, margin: true, beside: true, paper: "rgb(235, 235, 233)" }, "scenes side by side share scale and ground");
		assert.deepEqual(got.names.probe, { tidy: [true, true], on: [true, true], ink: "rgb(255, 255, 255)", off: true, lines: [2, 0, 0], measure: true, ends: true, beside: true, moved: [true, true], count: 11, hidden: true }, "names find a free place and follow their part");
		const drawn = { apart: true, inside: true, words: true, square: true, free: true };
		assert.deepEqual(got.paths.probe, { steps: "Oil & gas, Refinery|24 h, Petrol for cars, Road, Filling station, Diesel for heavy vehicles, Railway, Bitumen for roads, Is the tank empty?, Road works", narrow: drawn, wide: drawn, row: true, meet: true, colors: 4 }, "lines with arrows become paths that split, meet and go back");
		assert.deepEqual(got.below.probe, { look: drawn, column: true, row: true, near: true }, "paths go below each other where a row would be too narrow for them");
		assert.deepEqual(got.broad.probe, { look: drawn, fits: true }, "a chart with many steps in one row fits the width");
		assert.deepEqual(got.picture.picture, { wide: false, sharp: true, ground: true, text: true, boxes: true, lower: true }, "a drawing becomes a PNG of the same look");
		assert.deepEqual([got.scattered.picture.sharp, got.scattered.picture.text], [true, true], "so does one that a script draws");
		assert.deepEqual(got.measures.probe, { pole: ["userSpaceOnUse", 6], below: true, large: true, free: true, on: true, dark: false, close: true, lines: true }, "measured drawings have room, their numbers a clear place, and names stand at their things");
		assert.deepEqual(got.bench.probe, { listed: 8, lines: 0, own: true, size: 18, seen: true, sizes: ["70", "90", "40", "200\u00a0cm overall", "160", "80"], row: true, clear: true, ticks: true },
			"where names would need many lines, every thing carries a number of its own, and measures read like a ruler");
		assert.deepEqual(got.words.probe, { small: true, order: 3, color: "rgb(153, 153, 153)" }, "words that are too small grow together, a soft color stays");
		assert.deepEqual(got.sideways.probe, { board: true, own: true, short: "1", page: true, input: "1" }, "nothing scrolls sideways, and only what does not fit becomes smaller");
		assert.deepEqual(got.page.probe, { inside: true, beside: true, cards: 4 }, "a wide page keeps its columns and becomes smaller");
		assert.deepEqual(got.closer.probe, { charts: 2, fits: true, words: true }, "words become a little smaller where a chart needs the room");
		assert.deepEqual(got.fitting.probe, { beside: true, zoom: false }, "a page that fits stays as it is");
		assert.ok(got.poster.picture.wide, "a picture is as wide as all of it");
		assert.deepEqual(got.long.probe, { look: { apart: true, inside: true, words: true, square: true, free: true }, straight: true, lines: 24 }, "a long line of steps runs straight down, in one direction");
		assert.deepEqual(got.views.probe, { names: ["Top", "Front"], first: [true, false], second: [false, true], moved: ["30", "30"], pressed: ["false", "true"] }, "buttons switch between views, and the slider moves all of them");
		assert.equal(got.views.values.view, "Front", "the chosen view is remembered");
		assert.equal(got.inside.probe.same[1], got.inside.probe.same[0], "views inside one SVG keep one size");
		assert.deepEqual(got.inside.probe.shown, [true, false]);
		assert.equal(got.values.picture.sharp, true, "a drawing with a slider becomes a picture too");
		assert.deepEqual(got.graph.probe, { names: ["Saved", "Same", "Half", "Measured"], note: ["Note: rounded"], point: ["Goal"], dots: 4, ticks: ["0", "5,000", "10,000", "15,000", "20,000", "0", "10", "20", "30", "Balance, $", "Years"], rises: true, falls: true, flat: true, points: 3, level: true, inside: true }, "axes and formulas become a graph");
		assert.deepEqual(got.floor.probe, { ends: ["0", "12"], lines: 2, dots: 0 }, "an axis grows for a curve that needs a little more, but not below a floor");
		assert.deepEqual(got.spelled.probe, { curves: 3, names: ["Standard", "y = \\frac{x}{2} + 1^{2}", "Seen"], point: 1, ticks: ["20", "20", "30", "Price", "Weight"] }, "a graph is the same in the spelling of other models");
		assert.deepEqual(got.says.probe, { between: true, over: true, boxes: 3, lines: 6 }, "what stands on an arrow stays on it, without a box");
		assert.deepEqual(got.outside.probe, { whole: true, beside: true, star: "rgb(27, 26, 24)", nothing: true }, "names stand beside what sticks out of a drawing, and in ink on light gradients");
		assert.deepEqual([got.unfed.probe, got.unfit.probe], [{ text: "2:37 left" }, { text: "2:37 left" }], "a script that waits for inputs which are not there leaves the drawing as it is");
		assert.deepEqual(got.cycle.probe, { steps: 6, talk: false, lines: 10 }, "a cycle stays a cycle");
		assert.deepEqual(got.talk.probe, { heads: ["Browser", "Server", "Store"], said: ["> GET /page", "> Which names?", "< Ann & Bo", "= Fills in the names", "< 200 OK"], order: true, span: true }, "names that answer each other become an exchange");
		assert.deepEqual(got.stack.probe, { narrow: [3, 1], wide: [1, 1] }, "sentences in narrow columns go below each other");
		assert.deepEqual(got.suit.probe, { names: "dark white white white", boxes: "dark dark white", day: "dark", back: "white" }, "text suits a background the drawing brings along");
		assert.deepEqual(got.crowd.probe, { numbers: "1 2 3 4 5 6 7 8 9 10 11 12", listed: 12, order: true, below: true, ink: "rgb(17, 17, 17)" }, "many names on a narrow screen stand below the drawing");
		assert.ok(got.tall.height > 500 && got.tall.height < 600, "a height in parts of the window does not grow without end: " + got.tall.height);
		assert.deepEqual([got.early.probe, got.early.error], [{ text: "3" }, undefined], "a script that also calls draw without values");
		assert.equal(got.throws.error, "missing is not defined");
		assert.match(got.syntax.error, /SyntaxError|script/);
		assert.equal(got.empty.error, "it is empty.");
		assert.deepEqual(got.sealed.probe, { page: "closed", storage: "closed", fetch: "closed", window: "closed" });
		assert.deepEqual(reached, [], "requests that left the frame");
	} finally {
		child.removeAllListeners("exit");
		if (child.exitCode === null) { const gone = new Promise(resolve => child.once("exit", resolve)); child.kill(); await gone; }
		server.closeAllConnections();
		server.close();
		rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
	}
});
