import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";

// The ask_user_question card on narrow screens: one stylesheet, owned once,
// targeting the card's stable structure rather than generated class names.
const { document } = parseHTML("<!doctype html><html><head></head><body></body></html>");
let plugin;
vm.runInNewContext(readFileSync(new URL("../lib/client.js", import.meta.url), "utf8"), {
  document, window: { __ModuleLoader__: { load: row => { plugin = row.factory(() => ({})); } } }
});
const { selector, css, install } = plugin.__testing.questionCard;
const cleanups = [];
plugin.apply({
  effect(fn) { const stop = fn(); if (stop) cleanups.push(stop); },
  slots: { inject() {}, register() {} }
});
const style = document.querySelector('style[data-plugin-css="dsh-enhanced/question-card.css"]');
assert.equal(style.textContent, css);
const panel = document.querySelector('style[data-plugin-css="dsh-enhanced/session-panel.css"]');
assert.match(panel.textContent, /width <= 767px/);
assert.match(panel.textContent, /prefers-reduced-motion: reduce/);
assert.match(panel.textContent, /data-session-panel-toggle/);
const settings = document.querySelector('style[data-plugin-css="dsh-enhanced/settings-controls.css"]').textContent;
const wrap = settings.match(/([^{}]+)\{[^{}]*flex-wrap:\s*wrap[^{}]*\}/g);
for (const anchor of ['<button aria-haspopup="menu">After edits</button>', '<span><button aria-haspopup="menu">After edits</button></span>']) {
  const row = document.createElement("div");
  row.className = "dshe-settings-subrow";
  row.innerHTML = "<span>Report errors</span>" + anchor;
  assert(wrap.some(rule => row.matches(rule.split("{")[0].trim())), "dropdown rows must wrap with or without a host menu wrapper");
}
assert.equal(install(), undefined, "duplicate installation does not take ownership of another stylesheet");
assert.equal(selector, "[data-question-key] > section");
assert(!/[A-Za-z0-9]{6}_[a-z]/.test(css), "no generated CSS-module class names");
assert.match(css, /container:\s*dsh-question-card \/ inline-size/);
assert.match(css, /@container dsh-question-card \(max-width: 560px\)/);
assert.match(css, /> header \{ flex-wrap: wrap;/, "the header wraps when narrow");
assert.match(css, /> header > :last-child \{ order: -1;/, "status and buttons move above the question");
assert.match(css, /> span \{ white-space: normal;/, "the status line may wrap");
assert.match(css, /overflow-wrap: anywhere/, "long words and URLs wrap");
assert.match(css, /> header > :first-child \{[^}]*max-height: min\(26vh, 220px\); overflow-y: auto/, "a long question scrolls inside a capped area");
assert.match(css, /> \[data-question-scroll\] \{ min-height: min\(22vh, 150px\); \}/, "the answers keep room");
for (const stop of cleanups) stop();
assert.equal(panel.isConnected, false);
assert.equal(document.querySelector('style[data-plugin-css="dsh-enhanced/question-card.css"]'), null, "removed on dispose");
console.log("PASS question card: narrow-screen header, wrapping, stable selectors, stylesheet lifetime");
