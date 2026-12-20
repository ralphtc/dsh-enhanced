// Render the plugin's actual composer component into a DOM using the installed
// DSH primary-button markup/style contract. Inference/host sessions are unused.
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parseHTML } from "linkedom";
const require = createRequire(import.meta.url);
const native = readFileSync(join(dirname(require.resolve("@deepseek-ai/dsh-client-ui-conversation/package.json")), "lib/client.js"), "utf8");
const nativeClass = /"primary":\s*[`"]([^`"]+)[`"]/.exec(native.slice(native.indexOf("InputBar_module_css_default")))[1];
const nativeArrow = /d:\s*[`"](M8\.3125 0\.980183[^`"]+)[`"]/.exec(native)[1];
const { document, window } = parseHTML("<html><head></head><body></body></html>");
let current, plugin, supports = true, requests = [], fail = false, pendingRequest;
const Fragment = Symbol("Fragment");
const React = {
	useSyncExternalStore: (_, read) => read(),
	Fragment, createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
	useState(initial) { const instance = current, index = instance.index++; if (!(index in instance.hooks)) instance.hooks[index] = typeof initial === "function" ? initial() : initial; return [instance.hooks[index], value => { const next = typeof value === "function" ? value(instance.hooks[index]) : value; if (!Object.is(next, instance.hooks[index])) { instance.hooks[index] = next; instance.dirty = true; } }]; },
	useRef(initial) { const instance = current, index = instance.index++; return instance.hooks[index] ??= { current: initial }; },
	useEffect(fn, deps) { effect(fn, deps); }, useLayoutEffect(fn, deps) { effect(fn, deps); }
};
function effect(fn, deps) {
	const instance = current, index = instance.index++, previous = instance.hooks[index];
	if (!previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
		instance.effects.push(() => { previous?.cleanup?.(); instance.hooks[index] = { deps, cleanup: fn() }; });
	}
}
const context = { window: { __ModuleLoader__: { load: row => { plugin = row.factory(name => name === "react" ? React : name === "react-dom" ? { createPortal: (child, target) => ({ type: "portal", child, target }) } : { Button: "button", Switch: "switch", Menu: "menu", Toast: "toast", IconChevronDownOutlineRegular: "chevron" }); } } },
	document, MutationObserver: window.MutationObserver, CSS: { supports: () => supports }, AbortSignal,
	fetch: async (url, options) => { requests.push({ url, options, body: JSON.parse(options.body) }); if (pendingRequest) await pendingRequest; return { ok: !fail, json: async () => fail ? { ok: false, error: "fixture continuation refused" } : { ok: true, accepted: true } }; }
};
vm.runInNewContext(readFileSync(new URL("../lib/client.js", import.meta.url), "utf8"), context);
const rows = [], dictionaries = new Map(), disposers = [];
const scope = { effect(fn) { const cleanup = fn(); if (cleanup) disposers.push(cleanup); }, locale: { register(ns, entries) { dictionaries.set(ns, entries.en); } },
	slots: { inject(_name, fn) { fn(); }, register(spec, view) { rows.push([spec, view]); } }, uiConversation: { events: { register() {} } } };
scope.inject = (_deps, fn) => fn(scope);
plugin.__testing.registerContinuationUi(scope);
const [spec, View] = rows.find(([row]) => row.id === "dsh-enhanced.continue");
assert.equal(spec.name, "conversation.input.overlay"); assert(!rows.some(([row]) => row.name === "conversation.chat.turnTail"));
const { composerContinuation, continuationComposerEmpty, continuationComposerSeat, observeContinuationComposer, CONTINUE_COMPOSER_CSS } = plugin.__testing;
const hideSelector = CONTINUE_COMPOSER_CSS.trim().split("{")[0];
const empty = () => ({ draft: "", phase: "plain", attachmentIds: [], queue: [], occurrences: [] });
const candidate = (id = "partial-1", turn = 3) => ({ eligible: true, hasText: true, messageId: id, turn });
function chat(value = candidate(), latest = value?.turn ?? 3) { return { navigation: { items: () => [{ turn: latest }] }, timeline: { turns: new Map([[value?.turn, { data: new Map([["dsh-enhanced-continuation", value]]) }]]) } }; }
function card() {
	const element = document.createElement("div"); element.setAttribute("data-composer-card", "");
	element.innerHTML = `<div data-composer-overlay></div><div contenteditable="true"></div><div class="native-trailing"><button class="${nativeClass}" aria-label="Send" disabled><svg viewBox="0 0 16 16"><path d="${nativeArrow}"/></svg></button></div>`;
	document.body.appendChild(element); return element;
}
function mount(initialHistory = chat()) {
	const element = card(), nativeButton = element.querySelector("button"), overlay = element.querySelector("[data-composer-overlay]");
	const instance = { hooks: [], effects: [], index: 0, dirty: true, owned: [], marker: null };
	let input = empty(), session = { running: false, removed: false, subagent: null, pendingSubmissions: [] }, history = initialHistory, sessionId = "session-A", active = true;
	const props = () => ({ sessionId, useSession: select => select(session), useInput: select => select(input), useChat: select => select(history), t: key => dictionaries.get("dsh-enhanced-continuation")[key] });
	function paint(tree, parent) {
		if (tree == null || tree === false) return;
		if (Array.isArray(tree)) { for (const child of tree) paint(child, parent); return; }
		if (tree.type === Fragment) { paint(tree.children, parent); return; }
		if (tree.type === "portal") { paint(tree.child, tree.target); return; }
		if (typeof tree !== "object") { const node = document.createTextNode(String(tree)); parent.appendChild(node); return; }
		let node;
		if (tree.props["data-dshe-continue-marker"] !== undefined) node = instance.marker ??= document.createElement("span");
		else { node = document.createElement(tree.type); instance.owned.push(node); }
		for (const [key, value] of Object.entries(tree.props)) {
			if (key === "ref") { if (typeof value === "function") value(node); else value.current = node; }
			else if (key === "className") node.className = value;
			else if (key.startsWith("on")) node[key] = value;
			else if (key === "disabled" || key === "hidden") { if (value) node.setAttribute(key, ""); }
			else if (key !== "anchor" && value !== undefined) node.setAttribute(key, String(value));
		}
		if (tree.type === "toast") { node.setAttribute("role", "alert"); node.textContent = tree.props.text; }
		parent.appendChild(node); paint(tree.children, node);
	}
	const render = () => {
		if (!active) return; instance.dirty = false; instance.index = 0; instance.effects = []; current = instance; const tree = View(props()); current = null;
		for (const node of instance.owned.splice(0)) node.remove(); paint(tree, overlay);
		for (const fn of instance.effects) fn();
	};
	const flush = async () => { for (let i = 0; i < 20; i++) { if (instance.dirty) render(); await Promise.resolve(); } assert(!instance.dirty, "composer observer must settle without a render loop"); };
	return { element, nativeButton, input, session, async flush() { await flush(); },
		async update(value) { if (value.input) input = value.input; if (value.session) session = { ...session, ...value.session }; if ("history" in value) history = value.history; if (value.sessionId) sessionId = value.sessionId; instance.dirty = true; await flush(); },
		play: () => element.querySelector("[data-dshe-continue-play]"),
		unmount() { active = false; for (const hook of instance.hooks) hook?.cleanup?.(); for (const node of instance.owned) node.remove(); instance.marker?.remove(); }
	};
}
try {
	// Native Chat starts empty before history arrives (and can reset on a
	// reconnect). An exception here permanently trips DSH's slot boundary.
	const loading = { navigation: { items: () => [] }, timeline: { turns: new Map() } };
	assert.equal(composerContinuation(loading), null);
	assert.equal(composerContinuation({ ...loading, navigation: { items: () => [{ turn: 3 }] } }), null);
	const opening = mount(loading); await opening.flush(); assert(!opening.play());
	await opening.update({ history: chat() }); assert(opening.play());
	await opening.update({ history: loading }); assert(!opening.play());
	await opening.update({ history: chat(candidate("reconnected", 4)) }); assert(opening.play());
	opening.unmount(); opening.element.remove();
	console.log("PASS initial empty history, missing turn data, chat hydration and reconnect resets do not crash or latch the native composer slot");

	assert(continuationComposerEmpty(empty())); assert(continuationComposerEmpty({ ...empty(), draft: " \n " }));
	for (const patch of [{ draft: "new request" }, { attachmentIds: ["file"] }, { occurrences: ["mention"] }, { queue: ["queued prompt"] }, { phase: "adjudicating" }, { phase: "submitting" }, { phase: "claimed", claim: {} }]) assert(!continuationComposerEmpty({ ...empty(), ...patch }));
	assert.equal(composerContinuation(chat(null)), null); assert.equal(composerContinuation(chat(candidate(), 4)), null);
	console.log("PASS empty composer admission excludes drafts, attachments, chips, commands, pending submissions and queued input; older replies are never candidates");

	const page = mount(); await page.flush();
	assert(page.play()); assert.equal(page.play().parentElement, page.nativeButton.parentElement); assert.equal(page.play().className, nativeClass);
	assert.equal(page.play().getAttribute("aria-label"), "Continue"); assert.equal(page.play().getAttribute("title"), "Continue"); assert.equal(page.play().textContent, ""); assert(page.play().querySelector('svg[aria-hidden="true"]'));
	assert(page.nativeButton.matches(hideSelector)); assert(page.nativeButton.disabled); assert.equal(page.nativeButton.querySelector("path").getAttribute("d"), nativeArrow); assert.equal(requests.length, 0);
	let prevented = false; page.play().onMouseDown({ preventDefault() { prevented = true; } }); assert(prevented);
	const staleClick = page.play().onClick;
	page.element.querySelector("[contenteditable]").textContent = "Typed before the input snapshot publishes"; await staleClick(); assert.equal(requests.length, 0);
	page.element.querySelector("[contenteditable]").textContent = "";
	await page.update({ input: { ...empty(), draft: "New user message" } }); assert(!page.play()); assert(!page.nativeButton.matches(hideSelector)); await staleClick(); assert.equal(requests.length, 0);
	await page.update({ input: empty() }); assert(page.play());
	for (const patch of [{ attachmentIds: ["file"] }, { queue: ["queued"] }, { occurrences: ["chip"] }, { phase: "claimed", claim: { token: "/compact " } }]) { await page.update({ input: { ...empty(), ...patch } }); assert(!page.play()); await page.update({ input: empty() }); assert(page.play()); }
	console.log("PASS Play occupies the native primary position/style with an accessible icon; typing restores Send without clearing the draft, and an old click cannot continue after typing");

	for (const session of [{ running: true }, { removed: true }, { subagent: {} }, { pendingSubmissions: [{}] }]) { await page.update({ session }); assert(!page.play()); await page.update({ session: { running: false, removed: false, subagent: null, pendingSubmissions: [] } }); assert(page.play()); }
	const editor = page.element.querySelector("[contenteditable]"); editor.setAttribute("contenteditable", "false"); await page.flush(); assert(!page.play()); editor.setAttribute("contenteditable", "true"); await page.flush(); assert(page.play());
	const original = page.nativeButton.getAttribute("aria-label");
	const other = card(); assert.equal(continuationComposerSeat(page.element.querySelector("[data-dshe-continue-marker]")).button, page.nativeButton); assert(!other.querySelector("button").matches(hideSelector));
	other.remove(); assert.equal(page.nativeButton.getAttribute("aria-label"), original);
	console.log("PASS active work retains Stop; removed/subagent/queued/blocked composers cannot play, and unrelated composers are unaffected");

	// DSH turns its own primary into Continue (enabled, triangle icon)
	// after a transient request failure. Play then steps aside: one Continue.
	const continueIcon = /"continueIcon":\s*[`"]([^`"]+)[`"]/.exec(native.slice(native.indexOf("InputBar_module_css_default")))[1];
	const sendMarkup = page.nativeButton.innerHTML;
	page.nativeButton.disabled = false; page.nativeButton.innerHTML = `<svg class="${continueIcon}" viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z"/></svg>`; await page.flush();
	assert(!page.play(), "no second Continue beside DSH's own"); assert(!page.nativeButton.matches(hideSelector));
	page.nativeButton.disabled = true; page.nativeButton.innerHTML = sendMarkup; await page.flush(); assert(page.play());
	console.log("PASS DSH's own Continue after a transient failure takes the primary position; Play returns when it is Send again");

	const start = requests.length, click = page.play().onClick; await Promise.all([click(), click()]); await page.flush();
	assert.equal(requests.length - start, 1); assert(!page.play()); assert.equal(requests.at(-1).options.headers["X-Dsh-Enhanced"], "1"); assert.equal(requests.at(-1).options.credentials, "same-origin");
	assert.equal(requests.at(-1).body.action, "continue"); assert.equal(requests.at(-1).body.messageId, "partial-1"); assert.equal(requests.at(-1).body.sessionId, "session-A");
	await page.update({ history: chat(candidate("partial-2", 4)) }); assert(page.play());
	fail = true; await page.play().onClick(); await page.flush(); assert(page.play()); assert(!page.play().disabled); assert(page.element.querySelector('[role="alert"]').textContent.includes("fixture continuation refused")); fail = false;
	console.log("PASS Play sends one fenced native continuation on double-click; new stopped replies re-enable it, and errors preserve an available retry");

	let resolve; pendingRequest = new Promise(r => { resolve = r; }); const pending = page.play().onClick(); await page.flush(); assert(page.play().disabled);
	await page.update({ sessionId: "session-B", history: chat(candidate("other-reply", 5)) }); assert(page.play()); assert(!page.play().disabled);
	pendingRequest = null; resolve(); await pending; await page.flush(); assert(page.play());
	await page.play().onClick(); await page.flush(); assert.equal(requests.at(-1).body.sessionId, "session-B"); assert.equal(requests.at(-1).body.messageId, "other-reply"); assert(!page.play());
	await page.update({ sessionId: "session-A", history: chat(candidate("partial-3", 6)) }); assert(page.play());
	const saved = page.nativeButton.outerHTML; page.unmount(); assert.equal(page.nativeButton.outerHTML, saved); assert(!page.play()); assert(!page.nativeButton.matches(hideSelector)); page.element.remove();
	console.log("PASS changing chats during a request cannot hide, disable or resume another chat; unmount restores the untouched native primary control");

	const dom = card(), marker = dom.querySelector("[data-composer-overlay]"); let latest, updates = 0;
	const close = observeContinuationComposer(marker, value => { latest = value; updates++; }); assert(latest);
	const old = latest.button; const replacement = old.cloneNode(true); old.replaceWith(replacement); await Promise.resolve(); await Promise.resolve(); assert.equal(latest.button, replacement);
	replacement.querySelector("path").setAttribute("d", "unknown"); replacement.className += " changed"; await Promise.resolve(); await Promise.resolve(); assert.equal(latest, null);
	const count = updates; close(); dom.querySelector("[contenteditable]").setAttribute("contenteditable", "false"); await Promise.resolve(); assert.equal(updates, count); dom.remove();
	supports = false; const unsupported = mount(); await unsupported.flush(); assert(!unsupported.play()); unsupported.unmount(); unsupported.element.remove();
	console.log("PASS the scoped observer handles native remounts and declines unfamiliar controls; cleanup disconnects it and unsupported CSS keeps native Send");

	// Continue notices: hidden with the native [hidden] attribute unless the setting shows them; unload restores them.
	const ticks = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); };
	const flow = document.createElement("div"), row = (key, label) => `<div data-chat-flow-key="${key}" data-chat-flow-kind="context"><div class="row"><span data-context-source>${label}</span><span data-context-summary>Continue unfinished reply</span></div></div>`;
	flow.innerHTML = row("n1", "dsh-enhanced-continuation") + row("n2", "skill-invocation"); document.body.appendChild(flow); await ticks();
	const [notice, skill] = flow.children;
	assert(notice.hidden && notice.hasAttribute("data-dshe-continue-notice"), notice.outerHTML); assert(!skill.hidden && !skill.hasAttribute("data-dshe-continue-notice"));
	plugin.__testing.setContinueNoticesShown(true); assert(!notice.hidden);
	flow.insertAdjacentHTML("beforeend", row("n3", "dsh-enhanced-continuation")); await ticks(); const added = flow.lastElementChild;
	assert(added.hasAttribute("data-dshe-continue-notice") && !added.hidden, "new notices follow the shown setting");
	plugin.__testing.setContinueNoticesShown(false); assert(notice.hidden && added.hidden && !skill.hidden);
	// DSH renders a notice that starts a Turn as a Turn-trigger row whose collapsed
	// header names no source (ChatNodeSeat > TurnTriggerNodeView). The row is found by
	// the message id the conversation definition saw; it may mount before or after the event.
	const trigger = (id, kind = "turn-trigger") => `<div data-chat-anchor-key="13:input-message${id}" data-chat-flow-key="13:input-message${id}" data-chat-node-key="13:input-message${id}" data-chat-flow-kind="${kind}" data-chat-turn="4"><div data-slot="conversation.chat.node"><section data-turn-trigger><button type="button" aria-expanded="false"><span aria-hidden="true"></span><span>Execution requested</span><time>12:00</time></button></section></div></div>`;
	const noticeEvent = id => ({ type: "user/message", seq: 40, surfaceOp: "append", data: { id, source: { kind: "dsh-enhanced-continuation", form: "notice", summary: "Continue unfinished reply" }, content: [{ type: "text", text: "continue" }] } });
	flow.insertAdjacentHTML("beforeend", trigger("m-early") + trigger("m-subagent")); await ticks();
	const [early, subagent] = [...flow.children].slice(-2);
	assert(!early.hidden && !early.hasAttribute("data-dshe-continue-notice"), "a Turn-trigger row is left alone until its message is known to be a notice");
	assert.equal(plugin.__testing.continuationDefinition.match(noticeEvent("m-early"))?.id, "latest", "recording the id leaves the definition's match unchanged");
	plugin.__testing.continuationDefinition.match({ type: "user/message", seq: 41, surfaceOp: "append", data: { id: "m-subagent", source: { kind: "subagent-settled" }, content: [] } });
	await ticks(); assert(early.hidden && early.hasAttribute("data-dshe-continue-notice"), early.outerHTML);
	assert(!subagent.hidden && !subagent.hasAttribute("data-dshe-continue-notice"), "other Turn triggers stay visible");
	plugin.__testing.continuationDefinition.match(noticeEvent("m-late"));
	flow.insertAdjacentHTML("beforeend", trigger("m-late") + trigger("m-late", "assistant-step").replace(/13:input-message/g, "14:assistant-step")); await ticks();
	const [late, step] = [...flow.children].slice(-2);
	assert(late.hidden, "a notice row mounted after its event is hidden"); assert(!step.hidden, "only Turn-trigger and context rows are matched");
	plugin.__testing.setContinueNoticesShown(true); assert(!early.hidden && !late.hidden); plugin.__testing.setContinueNoticesShown(false); assert(early.hidden && late.hidden);
	for (const dispose of disposers.splice(0).reverse()) dispose();
	assert(!notice.hidden && !notice.hasAttribute("data-dshe-continue-notice") && !added.hidden && !early.hidden && !late.hidden); flow.remove();
	console.log("PASS Continue notice rows (context rows and DSH Turn-trigger rows) are hidden by default, follow the setting (including rows added later), leave other rows alone and are restored on unload");

	// A tap on Stop must not focus the draft (which opens the phone keyboard); a mouse press keeps DSH's focus.
	const guarded = card(), stopIcon = '<svg viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="3"/></svg>';
	guarded.querySelector(".native-trailing").insertAdjacentHTML("beforeend", `<button class="${nativeClass}" aria-label="Stop generating">${stopIcon}</button>`);
	const stopButton = guarded.querySelectorAll("button")[1], draft = guarded.querySelector("[contenteditable]");
	const press = (guard, pointerType, target) => {
		const event = { target, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
		guard.pointerdown({ pointerType }); return { blocked: guard.mousedown(event), event };
	};
	let guard = plugin.__testing.createTouchStopGuard({ activeElement: document.body });
	const tapped = press(guard, "touch", stopButton.querySelector("rect"));
	assert(tapped.blocked && tapped.event.prevented && tapped.event.stopped, "a tap on Stop never reaches DSH's focus handler");
	assert(!press(guard, "mouse", stopButton).blocked, "a mouse press keeps the native focus");
	assert(!press(guard, "touch", guarded.querySelector("button")).blocked, "Send is untouched");
	const loose = document.createElement("div"); loose.innerHTML = `<button class="${nativeClass}">${stopIcon}</button>`; document.body.appendChild(loose);
	assert(!press(guard, "touch", loose.querySelector("button")).blocked, "buttons outside the composer are untouched");
	guard = plugin.__testing.createTouchStopGuard({ activeElement: draft });
	assert(!press(guard, "touch", stopButton).blocked, "with the keyboard already open, the native handler keeps it open");
	guarded.remove(); loose.remove();
	console.log("PASS a tap on Stop leaves the draft unfocused (no keyboard); mouse presses, an open keyboard, Send and other buttons keep native behaviour");
} finally { for (const dispose of disposers.reverse()) dispose(); }
