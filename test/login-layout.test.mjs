// The visual rule must match the native login row before a DOM observer runs.
// Verify native icon compatibility and selector scope/order independently of
// the observer's hidden attributes, English labels, and item positions.
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parseHTML } from "linkedom";
let plugin;
vm.runInNewContext(readFileSync(new URL("../lib/client.js", import.meta.url), "utf8"), {
  window: { __ModuleLoader__: { load: row => { plugin = row.factory(() => ({})); } } }
});
const { LOGIN_ROW_SELECTOR, LOGIN_ENTRY_CSS, LOGIN_ICON_PATH } = plugin.__testing;
const require = createRequire(import.meta.url);
const pkg = name => dirname(require.resolve(name + "/package.json"));
const primitives = readFileSync(join(pkg("@deepseek-ai/dsh-client-ui-primitives"), "lib/client.js"), "utf8");
assert(primitives.includes(LOGIN_ICON_PATH), "revalidate the native user-icon selector after DSH upgrades");
// CSS-module class names as DSH builds them (0.2.3: "<hash>_<name>").
const builtClass = (source, name) => new RegExp('"' + name + '":`([^`]+)`').exec(source)?.[1];
const itemWrap = builtClass(primitives, "itemWrap");
assert(itemWrap, "the native menu item wrapper class");
const account = readFileSync(join(dirname(require.resolve("@deepseek-ai/dsh-client-ui-settings-account/package.json")), "lib/client.js"), "utf8");
assert.match(account, /id:\s*[`"]signin[`"],\s*label:\s*t\([`"]signIn[`"]\),\s*icon:[^\]]{0,160}IconUserOutline(?:Regular|Medium)\b/, "the native Sign in row uses the user icon");
const signedOutMenu = builtClass(account, "signedOutMenu");
assert(signedOutMenu, "the native signed-out menu class");
const row = (name, icon = false) => `<div class="${itemWrap}"><button role="menuitem">${icon ? `<svg><path d="${LOGIN_ICON_PATH}"></path></svg>` : ""}${name}</button></div>`;
const { document } = parseHTML(`<html><body><div role="menu" class="${signedOutMenu}">${row("Settings")}${row("Feedback")}${row("Sign in", true)}</div><div role="menu" class="${signedOutMenu}">${row("登录", true)}${row("反馈")}${row("设置")}</div><div role="menu" class="unrelated">${row("Sign in", true)}</div><div role="menu" class="signedInAccount">${row("Signed-in account", true)}</div></body></html>`);
assert.deepEqual([...document.querySelectorAll(LOGIN_ROW_SELECTOR)].map(row => row.textContent), ["Sign in", "登录"]);
assert.equal(document.querySelectorAll("[hidden],[disabled],[data-dshe-hide-deepseek-login]").length, 0, "selection needs no post-render mutation");
assert(LOGIN_ENTRY_CSS.includes('[data-dshe-hide-login-enabled] ' + LOGIN_ROW_SELECTOR + '{display:none!important}'));
assert(!/opacity|visibility|account-menu-ready/.test(LOGIN_ENTRY_CSS), "never hide/reveal the entire native menu");
console.log("PASS native login row is excluded by first-layout CSS, independent of observers, locale, or order; other menus and unknown icons remain untouched");
