import { readFileSync } from "node:fs";

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("ok    " + name);
  else { failures++; console.log("FAIL  " + name + (detail !== undefined ? " — " + JSON.stringify(detail) : "")); }
}

/* ── stub globals the component may touch ─────────────────────────────── */

const WORK = "/tmp/fake-workspace";
const fetchCalls = [];
let attachMode = "ok";
/* restart-card knobs */
let restartStatusMode = { state: "pending", pid: 4242, boot: 1700000000000 }; // {state,...} | "network"
let restartPostMode = "ok"; // "ok" | "409" | "500" | "network"
let reloads = 0;
const lsData = new Map();
const memData = new Map();
globalThis.fetch = async (url, opts) => {
  fetchCalls.push({ url: String(url), opts });
  const u = String(url);
  if (u === "/dsh-enhanced/restart-status" || u.startsWith("/dsh-enhanced/restart-status?")) {
    if (restartStatusMode === "network") throw new Error("network down");
    return { ok: true, status: 200, json: async () => restartStatusMode };
  }
  if (u === "/dsh-enhanced/restart") {
    if (restartPostMode === "network") throw new Error("connection destroyed");
    if (restartPostMode === "ok") {
      return { ok: true, status: 200, json: async () => ({ ok: true, pid: 4242, replacementPid: 555, logPath: "/x.log", command: "node dsh web" }) };
    }
    if (restartPostMode === "409") {
      return { ok: false, status: 409, json: async () => ({ ok: false, error: "a restart is already in progress" }) };
    }
    return { ok: false, status: 500, json: async () => ({ ok: false, error: "could not start the replacement process: boom-spawn" }) };
  }
  if (u === "/") {
    return { ok: true, status: 200, json: async () => ({}) };
  }
  if (u.startsWith("/dsh-enhanced/attach")) {
    if (attachMode === "404") return { ok: false, status: 404, json: async () => { throw new Error("not found"); } };
    const h = (opts !== null && typeof opts === "object" && opts.headers !== undefined) ? opts.headers : {};
    const name = decodeURIComponent(String(h["X-Dsh-Attach-Name"] || "file"));
    const isPdf = /\.pdf$/i.test(name);
    const path = WORK + "/.dsh-chat/attachments/" + name;
    const body = opts !== null && typeof opts === "object" ? opts.body : undefined;
    return {
      ok: true,
      status: 200,
      json: async () => {
        const out = { ok: true, name, path, size: body !== null && body !== undefined && typeof body.size === "number" ? body.size : 0, pdf: isPdf };
        if (isPdf) { out.sidecar = path + ".txt"; out.pages = 2; }
        return out;
      }
    };
  }
  return { ok: false, status: 404, json: async () => ({ ok: false, error: "unexpected fetch: " + url }) };
};

/* document stub: a MINI-DOM (the client adopts the chip DOM into the
   composer card / stock rail) + the capture-phase drop/paste listener map */
const docListeners = new Map(); // type -> [fn, ...]

class FakeTextNode {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
    this.children = [];
    this.attrs = {};
    this.style = {};
    this._listeners = new Map();
  }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  get nodeValue() { return this.data; }
  addEventListener() {}
  removeEventListener() {}
}
class FakeNode {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toLowerCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.attrs = {};
    this._text = "";
    this._listeners = new Map();
  }
  get parentElement() { return this.parentNode; }
  get firstChild() { return this.children.length > 0 ? this.children[0] : null; }
  get nextSibling() {
    if (this.parentNode === null || this.parentNode === undefined) return null;
    const sibs = this.parentNode.children;
    const i = sibs.indexOf(this);
    return i !== -1 && i + 1 < sibs.length ? sibs[i + 1] : null;
  }
  get childNodes() { return this.children; }
  /* faithful to the real DOM: an element's textContent is the
     concatenation of its descendant text; a childless element with text
     set directly keeps that text (the harness's leaf shorthand) */
  get textContent() {
    if (this.children.length > 0) {
      let s = "";
      for (const c of this.children) s += (c.textContent !== undefined && c.textContent !== null) ? c.textContent : "";
      return s;
    }
    return this._text;
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(n) {
    if (n.parentNode) n.parentNode.removeChild(n);
    n.parentNode = this;
    this.children.push(n);
    moNotify(this, n);
    return n;
  }
  insertBefore(n, ref) {
    if (n.parentNode) n.parentNode.removeChild(n);
    if (ref !== null && this.children.indexOf(ref) === -1) {
      throw new Error("DOMException NotFoundError: insertBefore — the reference node is not a child of this node");
    }
    n.parentNode = this;
    const i = ref === null ? this.children.length : this.children.indexOf(ref);
    this.children.splice(i, 0, n);
    moNotify(this, n);
    return n;
  }
  replaceChild(newN, oldN) {
    const i = this.children.indexOf(oldN);
    if (i === -1) throw new Error("replaceChild: node not found");
    if (newN.parentNode) newN.parentNode.removeChild(newN);
    this.children[i] = newN;
    newN.parentNode = this;
    if (oldN.parentNode === this) oldN.parentNode = null;
    moNotify(this, newN);
    return oldN;
  }
  removeChild(n) {
    const i = this.children.indexOf(n);
    if (i === -1) throw new Error("DOMException NotFoundError: removeChild — the node is not a child of this node");
    this.children.splice(i, 1);
    if (n.parentNode === this) n.parentNode = null;
    moNotify(this);
    return n;
  }
  contains(n) {
    let c = n;
    while (c !== null && c !== undefined) {
      if (c === this) return true;
      c = c.parentNode;
    }
    return false;
  }
  querySelector(sel) {
    const all = queryAllFrom(this, sel);
    return all.length > 0 ? all[0] : null;
  }
  addEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    list.push(fn);
    this._listeners.set(type, list);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type);
    if (!Array.isArray(list)) return;
    const i = list.indexOf(fn);
    if (i !== -1) list.splice(i, 1);
  }
  click() {
    const list = (this._listeners.get("click") || []).slice();
    for (const fn of list) fn({ preventDefault() {}, stopPropagation() {} });
  }
}
function queryAllFrom(root, sel) {
  const out = [];
  let cls = null, tag = null;
  if (sel.startsWith(".")) cls = sel.slice(1);
  else tag = sel;
  (function walk(n) {
    for (const c of n.children) {
      const classes = (c.attrs["class"] || "").split(/\s+/).filter(Boolean);
      const hit = cls !== null ? classes.indexOf(cls) !== -1 : c.tagName === tag;
      if (hit) out.push(c);
      walk(c);
    }
  })(root);
  return out;
}
globalThis.document = {
  body: new FakeNode("body"),
  createElement: (tag) => new FakeNode(tag),
  createElementNS: (ns, tag) => new FakeNode(tag),
  createTextNode: (data) => new FakeTextNode(data),
  dispatchEvent: (ev) => {
    const t = (ev !== null && ev !== undefined && ev.type !== undefined) ? String(ev.type) : "";
    const list = (docListeners.get(t) || []).slice();
    for (const fn of list) fn(ev);
    return true;
  },
  addEventListener: (type, fn) => {
    const list = docListeners.get(type) || [];
    list.push(fn);
    docListeners.set(type, list);
  },
  removeEventListener: (type, fn) => {
    const list = docListeners.get(type);
    if (!Array.isArray(list)) return;
    const i = list.indexOf(fn);
    if (i !== -1) list.splice(i, 1);
  }
};
// Dispatch child-list records asynchronously.
const moList = [];
let moFireCount = 0;
const MO_FIRE_CAP = 4000;
function moNotify(mutatedRoot, added) {
  queueMicrotask(() => {
    const records = (added !== null && added !== undefined) ? [{ type: "childList", addedNodes: [added] }] : [];
    for (const mo of moList) {
      if (mo.dead === true || mo.target === null || mo.target === undefined) continue;
      if (mo.target === mutatedRoot || mo.target.contains(mutatedRoot) === true) {
        moFireCount += 1;
        if (moFireCount > MO_FIRE_CAP) {
          throw new Error("MOBSTER: observer feedback loop suspected (" + moFireCount + " callbacks)");
        }
        mo.cb(records, mo);
      }
    }
  });
}
globalThis.MutationObserver = class {
  constructor(cb) { this.cb = cb; this.dead = false; this.target = null; moList.push(this); }
  observe(target) { this.target = target; }
  disconnect() { this.dead = true; }
};
function resetMoFires() { moFireCount = 0; }
/* ── minimal React: createElement + persistent hook state ─────────────── */

function depsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

function createReactLike() {
  const instances = new Map();
  let cur = null;
  const React = {
    createElement: (type, props, ...kids) => {
      const el = { __el: true, type, props: props !== undefined && props !== null ? props : {}, kids: kids.flat() };
      if (typeof type === "function" && cur !== null) {
        try { return type(props); } catch (err) { return el; }
      }
      return el;
    },
    useState: (init) => {
      const inst = cur;
      const i = inst.idx++;
      // useState and useRef share one hook index, so the arrays can be sparse: store by index.
      if (!(i in inst.states)) inst.states[i] = typeof init === "function" ? init() : init;
      const state = inst.states[i];
      const set = (nv) => { inst.states[i] = typeof nv === "function" ? nv(inst.states[i]) : nv; };
      return [state, set];
    },
    // Stores are read synchronously; subscribing starts their loading.
    useSyncExternalStore: (subscribe, getSnapshot) => { subscribe(() => {}); return getSnapshot(); },
    useCallback: callback => callback,
    useMemo: compute => compute(),
    useRef: (init) => {
      const inst = cur;
      const i = inst.idx++;
      if (i >= inst.refs.length) inst.refs[i] = { current: init };
      return inst.refs[i];
    },
    /* Mirrors React's effect semantics: an effect with NO deps array runs
       once per instance (on first render); one WITH a deps array re-runs
       whenever a dep VALUE changes between renders, running the previous
       cleanup first. dispose() runs every live cleanup on unmount. */
    useEffect: (fn, deps) => {
      const inst = cur;
      if (inst === null) return;
      const i = inst.effectSeen++;
      const prev = inst.fx[i];
      const hasDeps = Array.isArray(deps);
      const changed = prev === undefined
        ? true
        : (hasDeps && Array.isArray(prev.deps)) ? !depsEqual(prev.deps, deps) : false;
      if (changed === false) return;
      if (prev !== undefined && typeof prev.cleanup === "function") {
        try { prev.cleanup(); } catch (err) { console.error(err); }
      }
      if (typeof fn === "function") {
        try {
          const c = fn();
          inst.fx[i] = { deps: hasDeps ? deps.slice() : null, cleanup: typeof c === "function" ? c : undefined };
        } catch (err) { console.error(err); }
      }
    }
  };
  let seq = 0;
  function mount(type, props) {
    const key = "inst-" + (seq++);
    const inst = { states: [], refs: [], idx: 0, effectSeen: 0, fx: [] };
    instances.set(key, inst);
    let liveProps = props;
    let lastTree = null;
    const render = () => {
      inst.idx = 0;
      inst.effectSeen = 0;
      cur = inst;
      lastTree = type(liveProps);
      cur = null;
      return lastTree;
    };
    render();
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      for (const slot of inst.fx) {
        if (slot !== undefined && typeof slot.cleanup === "function") {
          try { slot.cleanup(); } catch (err) { console.error(err); }
        }
      }
      inst.fx.length = 0;
    };
    return {
      render,
      dispose,
      /* Re-render with new props (mirrors the slot skeleton re-rendering
         the owner with a fresh InputState snapshot after a draft change). */
      setProps: (p) => { liveProps = p; },
      get tree() { return lastTree; }
    };
  }
  return { React, mount };
}

/* ── element-tree walking helpers ─────────────────────────────────────── */

function* walk(el) {
  if (el === null || el === undefined || el.__el !== true) return;
  yield el;
  for (const k of el.kids) yield* walk(k);
}
function findEl(tree, pred) {
  for (const el of walk(tree)) {
    if (pred(el) === true) return el;
  }
  return null;
}
function textOf(el) {
  let out = "";
  for (const k of el.kids) {
    if (typeof k === "string") out += k;
    else if (k !== null && k !== undefined && k.__el === true) out += textOf(k);
  }
  return out;
}

/* ── load the bundle ──────────────────────────────────────────────────── */

const specs = [];
globalThis.window = {
  __ModuleLoader__: { load: (s) => specs.push(s) },
  location: { reload: () => { reloads++; } },
  localStorage: {
    getItem: (k) => (lsData.has(k) ? lsData.get(k) : null),
    setItem: (k, v) => { lsData.set(k, String(v)); },
    removeItem: (k) => { lsData.delete(k); },
    key: (i) => Array.from(lsData.keys())[i] ?? null,
    get length() { return lsData.size; }
  },
  sessionStorage: {
    getItem: (k) => (memData.has(k) ? memData.get(k) : null),
    setItem: (k, v) => { memData.set(k, String(v)); },
    removeItem: (k) => { memData.delete(k); },
    key: (i) => Array.from(memData.keys())[i] ?? null,
    get length() { return memData.size; }
  }
};
const { React, mount } = createReactLike();
let resolvePresentedImage = path => "/api/file?path=" + encodeURIComponent(path);
const src = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
new Function("window", src)(globalThis.window);
check("bundle loaded one spec", specs.length === 1, specs.length);
check("module id", specs[0].id === "dsh-enhanced", specs[0].id);

const mod = specs[0].factory((name) => {
  if (name === "react") return React;
  if (name === "react-dom") return { createPortal: element => element };
  if (name === "@deepseek-ai/dsh-client-ui-primitives/client") return {
    Tooltip: "tooltip", IconDownloadOutlineRegular: "download-icon",
    MarkdownText: "markdown", FileTypeIcon: "file-type-icon",
    useMarkdownDelegate: () => ({ fileImages: { resolve: resolvePresentedImage } }),
    Menu: "menu", MenuItemButton: "menuitem", Modal: "modal", Button: "button", Switch: "switch", IconChevronDownOutlineRegular: "chevron-icon", IconFolderCloseRegular: "folder-icon", IconTrashOutlineRegular: "trash-icon", IconTrashOutlineMedium: "trash-icon-medium", Toast: "toast", IconWarningOutlineRegular: "warning-icon", IconRefreshOutlineMedium: "refresh-icon", IconStopFillMedium: "stop-icon"
  };
  throw new Error("unexpected require: " + name);
});
check("factory exports apply + inject", typeof mod.apply === "function" && Array.isArray(mod.inject), Object.keys(mod));


const injections = [];
const registrations = [];
let sessionReads = 0;
const mockCtx = {
  get: () => { sessionReads++; return undefined; },
  slots: {
    inject: (name, fn) => injections.push([name, fn]),
    register: (spec, component) => registrations.push([spec, component])
  }
};
mod.apply(mockCtx);
for (const [, fn] of injections) fn();
check("file preview uses the completed-turn slot", injections.some(([name]) => name === "conversation.chat.turnTail"));
check("no composer or upload slots are installed", !registrations.some(([spec]) => spec.name.startsWith("conversation.input")));
check("no session prompt interception", sessionReads === 0);
check("historical image renderer remains", registrations.some(([spec]) => spec.key === "show_image"));
check("restart renderer remains", registrations.some(([spec]) => spec.key === "restart_dsh"));
{
  const previews = registrations.find(([spec]) => spec.id === "dsh-enhanced.presented-images")[1];
  const first = "/workspace/A result.png", second = "/workspace/B [50%].webp";
  const render = (files, reply) => previews({ sessionId: "images", turn: { data: new Map([
    ["deliverables", { presented: files.map((path, index) => ({ path, seq: 8, index, description: "Panel " + (index + 1) })) }],
    ["turn-tail", { closing: { blocks: [{ kind: "text", text: reply }] } }]
  ]) } });
  const preview = render([first, second, first, "/workspace/notes.pdf"], "[Result](<" + first + ">)");
  check("file-only reply gets one preview per presented image and takes the latest description", preview.kids.length === 2 && preview.kids[0].props.file.description === "Panel 3");
  const image = mount(preview.kids[1].type, preview.kids[1].props);
  const markup = findEl(image.tree, el => el.type === "markdown");
  check("preview escapes the label and encodes the file destination", markup.props.text.includes("B \\[50%\\].webp") && markup.props.text.includes(encodeURIComponent(second)));
  check("the styled image caption preserves the name and description", textOf(findEl(image.tree, el => el.type === "figcaption")) === "B [50%].webpPanel 2");
  const marker = registrations.find(([spec]) => spec.id === "dsh-enhanced.media-replacement")[1];
  const imageCard = { actionUrl: "api/present.open?sessionId=images&seq=8&index=1" };
  check("the image file card stays visible until its preview loads", marker(imageCard) === null);
  const content = findEl(image.tree, el => el.props.className === "dshe-presented-image-content");
  content.props.onLoadCapture({ target: { tagName: "IMG" } });
  image.render();
  check("a loaded image replaces the file card and adds no action outlet for other plugins", marker(imageCard) !== null &&
    findEl(image.tree, el => el.props["data-presented-file-actions"] !== undefined) === null);
  content.props.onErrorCapture({ target: { tagName: "IMG" } });
  check("a failed image leaves the file card as its fallback", image.render() === null && marker(imageCard) === null);
  image.dispose();
  check("already embedded images do not get a second preview", render([first], "![Result](</workspace/A%20result.png>)") === null);
  check("an example in a code fence does not suppress the preview", render([first], "~~~md\n![Result](<" + first + ">)\n~~~") !== null);
  check("non-image or absent deliveries emit no preview", render(["/workspace/final.pdf"], "") === null && render([], "") === null);
  const nativeResolve = resolvePresentedImage;
  resolvePresentedImage = () => undefined;
  check("unavailable native file destinations emit no preview", render([first], "") === null);
  resolvePresentedImage = nativeResolve;
}
{
  // Download on every delivered file: DSH's cards, enhanced's own media cards and the side panel's header.
  const [onCard, inPanel] = ["deliverables.file.actions", "sidebar.right.tab.document.actions"].map(name =>
    registrations.find(([spec]) => spec.name === name && spec.id === "dsh-enhanced.download"));
  check("Download stands before DSH's open-with button on cards and in the side panel", onCard?.[0].order < 0 && inPanel?.[0].order < 0);
  const card = onCard[1]({ actionUrl: "api/present.open?sessionId=s-1&seq=8&index=2", useProjection: () => undefined });
  check("a card's download names the delivery", card.props.url === "api/dsh-enhanced.presented-media?sessionId=s-1&seq=8&index=2&view=download", card.props.url);
  check("a file on another host offers no download", onCard[1]({ actionUrl: "api/present.open?sessionId=s-1&seq=8&index=2", useProjection: () => ({ id: "box" }) }) === null &&
    inPanel[1]({ sessionId: "s-1", absolutePath: "/w/a.txt", hostId: "box" }) === null);
  const panel = inPanel[1]({ sessionId: "s-1", absolutePath: "/w/my notes.txt" });
  check("the side panel's download names the open file", panel.props.url === "api/dsh-enhanced.presented-media?sessionId=s-1&path=%2Fw%2Fmy+notes.txt&view=download" && panel.props.name === "my notes.txt");

  const nativeFetch = globalThis.fetch, nativeDocument = globalThis.document, clicks = [], notices = [];
  const contextMenus = { notify: (text, success) => notices.push([text, success]) };
  const slots = { inject: () => {}, register: () => {} };
  mod.apply({ get: () => undefined, slots, inject: (deps, run) => { if (deps.join() === "contextMenus") run({ contextMenus, slots }); } });
  globalThis.document = { ...nativeDocument, documentElement: { lang: "en" }, body: { append: () => {} },
    createElement: () => { const link = { style: {}, click: () => clicks.push([link.href, link.download]), remove: () => {} }; return link; } };
  let answer = { ok: true };
  globalThis.fetch = async (url, options) => { if (options.method !== "HEAD") throw new Error("the page must not read the file"); if (answer instanceof Error) throw answer; return answer; };
  const button = mount(panel.type, panel.props);
  const press = async () => { findEl(button.tree, el => el.type === "button").props.onClick(); await new Promise(resolve => setTimeout(resolve, 5)); button.render(); };
  check("the button says what it downloads", findEl(button.tree, el => el.type === "button").props["aria-label"] === "Download my notes.txt");
  await press();
  check("the browser saves the file itself", clicks.length === 1 && clicks[0][0] === panel.props.url && clicks[0][1] === "" && notices.at(-1)[0] === "Download started" && notices.at(-1)[1] === true, { clicks, notices });
  for (const failure of [{ ok: false }, new Error("offline")]) {
    answer = failure;
    await press();
    check("a missing file or a lost connection says so and saves nothing", clicks.length === 1 && /could not be downloaded/.test(notices.at(-1)[0]) && notices.at(-1)[1] === false, notices);
  }
  check("the button works again after a failure", findEl(button.tree, el => el.type === "button").props.disabled === false);
  button.dispose();
  globalThis.fetch = nativeFetch;
  if (nativeDocument === undefined) delete globalThis.document; else globalThis.document = nativeDocument;
}
{
  const previews = registrations.find(([spec]) => spec.id === "dsh-enhanced.presented-media")[1];
  const marker = registrations.find(([spec]) => spec.id === "dsh-enhanced.media-replacement")[1];
  const final = "/workspace/final/finished.mp4";
  const render = files => previews({ sessionId: "session-video", turn: { data: new Map([
    ["deliverables", { presented: files }]
  ]) } });
  const players = render([
    { path: final, seq: 9, index: 0 },
    { path: "/workspace/captions.txt", seq: 9, index: 1 },
    { path: final, seq: 14, index: 1, description: "Final cut" },
    { path: "/workspace/clip.WEBM", seq: 14, index: 2 },
    { path: "/workspace/sound.wav", seq: 14, index: 3, description: "Original take" }
  ]).kids;
  check("presented media deduplicates earlier deliveries and leaves text files alone",
    players.map(player => player.props.file.index).join() === "1,2,3");
  const originalFetch = globalThis.fetch;
  let video;
  try {
    globalThis.fetch = async () => new Response(null, { headers: { "content-type": "video/mp4" } });
    video = mount(players[0].type, players[0].props);
    const native = "api/present.open?sessionId=session-video&seq=14&index=1";
    check("the video card is drawn while admission is checked, in place of the native card",
      findEl(video.render(), el => el.props.className === "dshe-video-frame") !== null &&
      marker({ actionUrl: native })?.props["data-dshe-media-replaced"] === "");
    await Promise.resolve();
    const figure = video.render();
    const player = findEl(figure, el => el.type === "video");
    const thumb = findEl(figure, el => el.type === "img");
    const caption = findEl(figure, el => el.type === "figcaption");
    check("the video has a first-frame preview and no action outlet for other plugins", player?.props.preload === "none" &&
      thumb?.props.src === player?.props.src + "&view=poster" &&
      findEl(caption, el => el.props["data-presented-file-actions"] !== undefined) === null &&
      findEl(figure, el => el.type === "a") === null);
    check("video uses the shared filename and recorded description", textOf(caption) === "finished.mp4Final cut");
    check("the preview replaces only its matching native card", marker({ actionUrl: native })?.props["data-dshe-media-replaced"] === "" &&
      marker({ actionUrl: native.replace("index=1", "index=0") }) === null);
    const changing = { paused: true, getAttribute: () => player.props.src, play: async () => {} };
    player.props.ref.current = changing;
    findEl(figure, el => el.props["aria-label"] === "Play finished.mp4").props.onClick();
    player.props.onEmptied({ currentTarget: changing });
    player.props.onLoadStart();
    const restored = video.render();
    check("a paused source replacement restores Play without a loading overlay",
      findEl(restored, el => el.props["aria-label"] === "Play original finished.mp4") && !findEl(restored, el => el.props.role === "status"));
    thumb?.props.onError();
    check("a missing poster still leaves usable video controls", findEl(video.render(), el => el.type === "video")?.props.controls === true);
    const playerNode = { error: { code: 2 }, load() {}, play: async () => {} };
    player.props.ref.current = playerNode;
    player.props.onError({ currentTarget: playerNode });
    const failed = video.render();
    const failedNotice = findEl(failed, el => el.props.role === "status");
    const failedRetry = failedNotice && findEl(failedNotice, el => el.type === "button" && textOf(el) === "Retry");
    check("a playback failure describes the error and offers a retry", textOf(failedNotice).startsWith("The video connection dropped.") && failedRetry !== null);
    check("a playback failure keeps the card and its name", findEl(video.tree, el => el.props.className === "dshe-media-caption") !== null);
    failedRetry.props.onClick();
    check("retry clears the playback failure and shows DSH's loading dot", findEl(video.render(), el => el.props.role === "status")?.props["aria-label"] === "Loading video");
    video.dispose();
    check("closing the preview restores the native fallback", marker({ actionUrl: native }) === null);

    globalThis.fetch = async () => new Response(null, { headers: { "content-type": "video/mp4", "x-media-width": "1080", "x-media-height": "1920" } });
    const shaped = mount(players[0].type, players[0].props);
    await Promise.resolve(); await Promise.resolve();
    const frame = findEl(shaped.render(), el => el.props.className === "dshe-video-frame");
    check("a reported display size reserves the frame before the poster loads",
      frame?.props["data-shaped"] === "" && Math.abs(frame.props.style["--dshe-video-ratio"] - 1080 / 1920) < 1e-9);
    shaped.dispose();
    globalThis.fetch = async () => new Response(null, { status: 404 });
    const gone = mount(players[0].type, players[0].props);
    await Promise.resolve(); await Promise.resolve();
    check("a missing video gives its place back to the native card", gone.render() === null && marker({ actionUrl: native }) === null);
    gone.dispose();

    globalThis.fetch = async () => new Response(null, { headers: { "content-type": "audio/wav" } });
    const sound = mount(players[2].type, players[2].props);
    const nativeAudio = native.replace("index=1", "index=3");
    check("the native audio file stays visible while the player checks availability", sound.tree === null && marker({ actionUrl: nativeAudio }) === null);
    await Promise.resolve();
    const audio = findEl(sound.render(), el => el.type === "audio");
    check("audio uses the shared filename and recorded description", textOf(findEl(sound.tree, el => el.type === "figcaption")) === "sound.wavOriginal take");
    check("presented audio gets DSH-styled controls with no autoplay or preloading", !audio?.props.controls && audio?.props.preload === "none" &&
      !audio?.props.autoPlay && audio?.props["aria-label"] === "sound.wav" && audio?.props.src.endsWith("&seq=14&index=3") &&
      findEl(sound.tree, el => el.props.className === "dshe-audio-player") !== null);
    check("the audio preview replaces only its own file card", marker({ actionUrl: nativeAudio })?.props["data-dshe-media-replaced"] === "" &&
      marker({ actionUrl: native }) === null);
    check("audio plays the file itself, with no remote-specific sources", audio?.kids.filter(Boolean).length === 0 && audio?.props.src.endsWith("&seq=14&index=3"));
    let retried = false;
    const audioNode = { error: { code: 3 }, load() {}, play: async () => { retried = true; } };
    audio.props.ref.current = audioNode;
    audio.props.onError({ currentTarget: audioNode });
    const audioFailure = sound.render();
    const audioNotice = findEl(audioFailure, el => el.props.role === "status");
    const audioRetry = audioNotice && findEl(audioNotice, el => el.type === "button" && textOf(el) === "Retry");
    check("failed audio keeps its card and offers a retry", marker({ actionUrl: nativeAudio }) !== null &&
      textOf(audioNotice).startsWith("This browser could not decode the audio.") && audioRetry !== null);
    audioRetry.props.onClick();
    audio.props.onCanPlay(); sound.render();
    check("audio retry restores inline playback and the file actions", retried && marker({ actionUrl: nativeAudio }) !== null);
    sound.dispose();

    // The file's name opens the side panel, as DSH's own file cards do.
    const opened = [];
    const linked = mount(players[2].type, { ...players[2].props, openFile: path => opened.push(path) });
    await Promise.resolve();
    const openButton = findEl(linked.render(), el => el.props["data-dshe-media-open"] === "");
    openButton?.props.onClick();
    check("a media card's name opens its file in the side panel", openButton?.type === "button" &&
      openButton.props["aria-label"] === "Preview sound.wav in the sidebar" && opened.join() === "/workspace/sound.wav");
    linked.dispose();

    // Links and file cards to audio or video open a player in the side panel instead of "Preview is not available".
    const body = registrations.find(([spec]) => spec.name === "sidebar.right.tab.document" && spec.key === "dsh-enhanced/media-preview")?.[1];
    const reports = [];
    const content = { kind: "renderer", revision: 3, loaded: version => reports.push("loaded:" + version), failed: () => reports.push("failed") };
    const panelVideo = mount(body, { resourceAddress: "dsh-resource://file/session/s-1/clips/cut%201.mp4", content, sessionId: "s-1" });
    const panelPlayer = findEl(panelVideo.render(), el => el.type === "video");
    check("the side panel streams a session video through the seekable workspace route",
      panelPlayer?.props.src === "api/dsh-enhanced.presented-media?sessionId=s-1&path=clips%2Fcut+1.mp4" && panelPlayer.props.controls === true);
    panelPlayer.props.onLoadedMetadata();
    check("the side panel reports the loaded revision", reports.join() === "loaded:3");
    panelPlayer.props.onError();
    check("a relative path with no other source ends in DSH's failure line", reports.at(-1) === "failed" &&
      textOf(findEl(panelVideo.render(), el => el.props.role === "status")).startsWith("This file cannot be played here."));
    panelVideo.dispose();
    const panelAudio = mount(body, { resourceAddress: "dsh-resource://file/absolute/home/user/take.mp3", content, sessionId: "s-2" });
    const firstAudio = findEl(panelAudio.render(), el => el.type === "audio");
    firstAudio.props.onError();
    const fallbackAudio = findEl(panelAudio.render(), el => el.type === "audio");
    check("an absolute file falls back to DSH's own file route", firstAudio.props.src.startsWith("api/dsh-enhanced.presented-media?sessionId=s-2&path=%2Fhome") &&
      fallbackAudio?.props.src === "api/file?path=%2Fhome%2Fuser%2Ftake.mp3" &&
      findEl(panelAudio.tree, el => el.props.className === "dshe-audio-player") !== null);
    panelAudio.dispose();
    globalThis.fetch = async () => new Response(null, { status: 404 });
    const missing = mount(players[2].type, players[2].props);
    await Promise.resolve();
    check("an unavailable audio file keeps the native card", missing.render() === null && marker({ actionUrl: nativeAudio }) === null);
    missing.dispose();
  } finally { globalThis.fetch = originalFetch; }
  check("turns without delivered media omit the preview", render([{ path: "/workspace/result.png" }]) === null);
}
{
  const historicalImage = registrations.find(([spec]) => spec.key === "show_image")[1];
  let gallery;
  historicalImage({ cwd: "/workspace/old chat", block: {
    kind: "tool-result", call: { argsRaw: JSON.stringify({ path: "old image.png", caption: "saved image" }) }, content: []
  }, renderFactorySlot: (name, input) => {
    gallery = { name, input };
    return React.createElement("div", { "data-native-gallery": true });
  } });
  check("historical image uses the native gallery and lightbox", gallery?.name === "conversation.images.content");
  check("historical relative image retains its workspace and encoded path", gallery?.input.images[0].preview.url === "/show-image?path=" + encodeURIComponent("/workspace/old chat/old image.png"));
}
function resetRecorders() { fetchCalls.length = 0; memData.clear(); resetMoFires(); }
const drain = () => new Promise(resolve => setTimeout(resolve, 5));
function findByAttr(root, name) {
  if (root.attrs && root.attrs[name] !== undefined) return root;
  for (const c of root.children) {
    const hit = findByAttr(c, name);
    if (hit !== null) return hit;
  }
  return null;
}
// Restart offers
const LS_PREFIX = "dsh-enhanced.restart.";
const REQ = (n) => "00000000-0000-4000-8000-" + String(1000000000000 + n).slice(1);
const BOOT_A = 1700000000000;
const restartCard = registrations.filter(([s]) => s.key === "restart_dsh").pop()[1];
function restartBlock(request, boot, reason) {
  return {
    kind: "tool-result",
    isError: false,
    call: { argsRaw: JSON.stringify({ reason }) },
    content: [{
      type: "text",
      text: "Restart request " + request + " (host 4242/" + boot + ") offered in the chatlog: the user can click 'Restart DSH' or dismiss the card. The process keeps running its current code until the user clicks Restart — do not assume the restart has happened."
    }]
  };
}
function mountRestart(block) {
  return mount(restartCard, { block, cwd: "/tmp/x" });
}
function btnOf(tree, re) {
  return findEl(tree, (el) => el.type === "button" && re.test(textOf(el)));
}
const restartPosts = () => fetchCalls.filter((c) => c.url === "/dsh-enhanced/restart");

/* T1: live offer -> dismiss: greyed out + persisted marker, no restart */
{
  resetRecorders();
  lsData.clear();
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  restartPostMode = "ok";
  const inst = mountRestart(restartBlock(REQ(1), BOOT_A, "plugin updated"));
  await drain();
  let tree = inst.render();
  check("T1 live: title", textOf(tree).includes("Restart DSH to apply changes"), textOf(tree).slice(0, 140));
  check("T1 live: reason shown", textOf(tree).includes("plugin updated"), null);
  check("T1 live: ignore hint", textOf(tree).includes("ignore this"), null);
  const rb = btnOf(tree, /Restart/);
  const db = btnOf(tree, /Dismiss/);
  check("T1 live: both buttons enabled", rb !== null && db !== null && rb.props.disabled !== true && db.props.disabled !== true, null);
  await db.props.onClick();
  tree = inst.render();
  check("T1 dismissed: buttons greyed out", btnOf(tree, /Restart/).props.disabled === true && btnOf(tree, /Dismiss/).props.disabled === true, null);
  check("T1 dismissed: text", textOf(tree).includes("Dismissed"), null);
  check("T1 dismissed: marker persisted", lsData.get(LS_PREFIX + REQ(1)) === "dismissed", lsData.size);
  check("T1 dismissed: no restart POST", restartPosts().length === 0, restartPosts().length);
  inst.dispose();
}

/* T2: live offer -> restart click: greyed immediately, POSTed with the
      request id, page reloads once the server answers */
{
  resetRecorders();
  lsData.clear();
  reloads = 0;
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  restartPostMode = "ok";
  const inst = mountRestart(restartBlock(REQ(2), BOOT_A, "boot the new routes"));
  await drain();
  const rb = btnOf(inst.render(), /Restart DSH/);
  check("T2: enabled before click", rb !== null && rb.props.disabled !== true, null);
  await rb.props.onClick();
  await drain();
  const tree = inst.render();
  check("T2 restarting: buttons greyed immediately", btnOf(tree, /Restart/).props.disabled === true && btnOf(tree, /Dismiss/).props.disabled === true, null);
  check("T2 restarting: text", textOf(tree).includes("Restarting"), textOf(tree).slice(0, 160));
  check("T2 restarting: marker persisted", lsData.get(LS_PREFIX + REQ(2)) === "restarted", null);
  check("T2 restarting: one POST carrying the request id", restartPosts().length === 1 && String(restartPosts()[0].opts.body).includes(REQ(2)), restartPosts().length);
  await new Promise((r) => setTimeout(r, 1100));
  check("T2: old host answering does not reload", reloads === 0, reloads);
  restartStatusMode = { state: "stale", pid: 4243, boot: BOOT_A + 1000 };
  await new Promise((r) => setTimeout(r, 900));
  check("T2: reloads exactly once after a new host answers", reloads === 1, reloads);
  inst.dispose();
}

/* T3: stale (the offering process is gone) -> handled, greyed out */
{
  resetRecorders();
  lsData.clear();
  restartStatusMode = { state: "stale", pid: 4243, boot: 999 };
  const inst = mountRestart(restartBlock(REQ(3), BOOT_A, "an old offer"));
  await drain();
  const tree = inst.render();
  check("T3 handled: text", textOf(tree).includes("already been handled"), textOf(tree).slice(0, 140));
  check("T3 handled: buttons greyed out", btnOf(tree, /Handled/) !== null && btnOf(tree, /Handled/).props.disabled === true && btnOf(tree, /Dismiss/).props.disabled === true, textOf(tree).slice(0, 140));
  check("T3 handled: no restart POST", restartPosts().length === 0, null);
  inst.dispose();
}

/* T4: consumed (clicked in this process, which is dying) -> handled */
{
  resetRecorders();
  lsData.clear();
  restartStatusMode = { state: "consumed", pid: 4242, boot: BOOT_A };
  const inst = mountRestart(restartBlock(REQ(4), BOOT_A, "just clicked"));
  await drain();
  const tree = inst.render();
  check("T4 consumed: handled + greyed", textOf(tree).includes("already been handled") && btnOf(tree, /Handled/) !== null && btnOf(tree, /Handled/).props.disabled === true, textOf(tree).slice(0, 140));
  inst.dispose();
}

/* T5: a page reload after a DISMISS keeps the card greyed (localStorage) */
{
  resetRecorders();
  lsData.set(LS_PREFIX + REQ(5), "dismissed");
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  const inst = mountRestart(restartBlock(REQ(5), BOOT_A, "stays dismissed"));
  await drain();
  const tree = inst.render();
  check("T5 preset dismissed: greyed without a live offer", textOf(tree).includes("Dismissed") && btnOf(tree, /Restart/).props.disabled === true, textOf(tree).slice(0, 140));
  inst.dispose();
}

/* T6: restart refused by the host (500) -> readable error, retry enabled,
       marker cleared so a later load can try again */
{
  resetRecorders();
  lsData.clear();
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  restartPostMode = "500";
  const inst = mountRestart(restartBlock(REQ(6), BOOT_A, "will fail"));
  await drain();
  const rb = btnOf(inst.render(), /Restart DSH/);
  await rb.props.onClick();
  await drain();
  const tree = inst.render();
  check("T6 refused: error text shown", textOf(tree).includes("boom-spawn"), textOf(tree).slice(0, 220));
  check("T6 refused: marker cleared (retryable)", lsData.has(LS_PREFIX + REQ(6)) === false, null);
  check("T6 refused: retry enabled", btnOf(tree, /Try again/) !== null && btnOf(tree, /Try again/).props.disabled !== true, null);
  check("T6 refused: dismiss still enabled", btnOf(tree, /Dismiss/).props.disabled !== true, null);
  inst.dispose();
}

/* T7: the POST connection drops (process shutting down) -> treated as a
       successful restart in progress: greyed + reload poll */
{
  resetRecorders();
  lsData.clear();
  reloads = 0;
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  restartPostMode = "network";
  const inst = mountRestart(restartBlock(REQ(7), BOOT_A, "connection will drop"));
  await drain();
  const rb = btnOf(inst.render(), /Restart DSH/);
  await rb.props.onClick();
  await drain();
  const tree = inst.render();
  check("T7 net-drop: restarting, greyed, not an error", textOf(tree).includes("Restarting") && btnOf(tree, /Restart/).props.disabled === true && textOf(tree).indexOf("error") === -1, textOf(tree).slice(0, 180));
  check("T7 net-drop: marker persisted", lsData.get(LS_PREFIX + REQ(7)) === "restarted", null);
  restartStatusMode = { state: "stale", pid: 4243, boot: BOOT_A + 1000 };
  await new Promise((r) => setTimeout(r, 1400));
  check("T7 net-drop: new host confirmed before reload", reloads === 1, reloads);
  inst.dispose();
}

/* T8: the status route is unreachable -> degraded live with a warning */
{
  resetRecorders();
  lsData.clear();
  restartStatusMode = "network";
  const inst = mountRestart(restartBlock(REQ(8), BOOT_A, "host route down"));
  await drain();
  const tree = inst.render();
  check("T8 status down: degraded live + warning", textOf(tree).includes("unreachable") && btnOf(tree, /Restart DSH/) !== null && btnOf(tree, /Restart DSH/).props.disabled !== true, textOf(tree).slice(0, 220));
  inst.dispose();
}

/* T9: unsettled call (the tool is still running) -> waiting placeholder */
{
  resetRecorders();
  lsData.clear();
  const inst = mountRestart({ kind: "tool-call", isError: false });
  await drain();
  const tree = inst.render();
  check("T9 unsettled: waiting placeholder", textOf(tree).includes("offering the restart request"), textOf(tree).slice(0, 140));
  check("T9 unsettled: buttons disabled", btnOf(tree, /Restart/).props.disabled === true, null);
  inst.dispose();
}

/* History cards must never cause navigation on mount. This includes a
   "restarted" marker left by another tab or an interrupted previous load. */
for (const marker of ["restarted", "handled", "dismissed"]) {
  resetRecorders(); lsData.clear(); reloads = 0;
  lsData.set(LS_PREFIX + REQ(10), marker);
  restartStatusMode = { state: "stale", pid: 4243, boot: BOOT_A + 1000 };
  const inst = mountRestart(restartBlock(REQ(10), BOOT_A, "history must not reload"));
  await drain();
  await new Promise(r => setTimeout(r, 1100));
  check("history marker " + marker + ": never reloads", reloads === 0, reloads);
  check("history marker " + marker + ": buttons disabled", btnOf(inst.render(), /Dismiss/).props.disabled === true);
  inst.dispose();
}
/* Unmount while a restart status probe is pending: a late answer may not
   reload the user's newly opened conversation. */
{
  resetRecorders(); lsData.clear(); reloads = 0;
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  restartPostMode = "ok";
  const inst = mountRestart(restartBlock(REQ(12), BOOT_A, "navigate away"));
  await drain();
  await btnOf(inst.render(), /Restart DSH/).props.onClick();
  await drain(); inst.dispose();
  restartStatusMode = { state: "stale", pid: 4243, boot: BOOT_A + 1000 };
  await new Promise(r => setTimeout(r, 1100));
  check("unmounted restart card never reloads another conversation", reloads === 0);
}

// A restart offer can settle in place after the card mounts.
{
  resetRecorders();
  lsData.clear();
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  // a RUNNING tool call: no `kind`, just the call identity + raw args
  const running = { callId: "call-restart-14", name: "restart_dsh", argsRaw: JSON.stringify({ reason: "settles in place" }), subCalls: [] };
  const inst = mount(restartCard, { block: running, cwd: "/tmp/x" });
  await drain();
  let tree = inst.render();
  check("T14 running: waiting placeholder, both buttons greyed", textOf(tree).includes("offering the restart request") && btnOf(tree, /Restart/).props.disabled === true && btnOf(tree, /Dismiss/).props.disabled === true, textOf(tree).slice(0, 140));
  check("T14 running: DSH's own Button shows the disabled state", btnOf(tree, /Restart/).props.variant === "primary" && btnOf(tree, /Restart/).props.style === undefined, btnOf(tree, /Restart/).props.variant);
  // the tool call settles IN PLACE: same mounted component, settled block
  inst.setProps({ block: restartBlock(REQ(14), BOOT_A, "settles in place"), cwd: "/tmp/x" });
  inst.render();        // re-render with the settled block -> effect re-runs (deps changed)
  await drain();        // status fetch resolves -> setUi(live)
  tree = inst.render(); // reflect the state update
  check("T14 settled: live title WITHOUT a page refresh", textOf(tree).includes("Restart DSH to apply changes"), textOf(tree).slice(0, 140));
  const rb = btnOf(tree, /Restart DSH/);
  const db = btnOf(tree, /Dismiss/);
  check("T14 settled: both buttons now enabled", rb !== null && db !== null && rb.props.disabled !== true && db.props.disabled !== true, null);
  check("T14 settled: status fetch carried the request id", fetchCalls.some((c) => c.url === "/dsh-enhanced/restart-status?request=" + REQ(14)), null);
  inst.dispose();
}

/* T15: the enabled primary (Restart) button wears the stock accent fill
        (the same --dsw-alias-button-info-fill the app's Send button uses),
        so a live offer is visibly "press me" vs the muted disabled look */
{
  resetRecorders();
  lsData.clear();
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  const inst = mountRestart(restartBlock(REQ(15), BOOT_A, "accent check"));
  await drain();
  const tree = inst.render();
  const rb = btnOf(tree, /Restart DSH/);
  check("T15 buttons: Restart is DSH's primary Button", rb !== null && rb.props.variant === "primary" && rb.props.disabled === false, rb !== null ? rb.props.variant : null);
  check("T15 buttons: Dismiss is DSH's outline Button", btnOf(tree, /Dismiss/).props.variant === "outline" && btnOf(tree, /Dismiss/).props.disabled === false, null);
  inst.dispose();
}

// Restart controls must have their own top-level Chat seat, independent of
// a collapsed run_code toolview and of completed-turn process folding.
{
  const rows = [];
  const definitions = [];
  const scope = {
    uiConversation: { events: { register: definition => definitions.push(definition) } },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) }
  };
  mod.apply({ ...scope, get: () => undefined,
    inject: (dependencies, fn) => {
      if (["contextMenus", "sessions,locale", "locale", "uiSession,uiSession.sessionStatus", "uiSession,uiSession.sessionStatus,sessions,workspaces", "locale,modelDirectories", "locale,sessions,workspaces,uiWorkspace,conversation,modelDirectories,layout", "documentPreviews"].includes(dependencies.join())) return;
      check("restart row: optional native dependency", dependencies.join() === "uiConversation");
      fn(scope);
    }
  });
  const definition = definitions.find(item => item.kind === "dsh-enhanced-restart");
  check("restart row: registers one restart definition", definitions.filter(item => item.kind === definition?.kind).length === 1);
  const registration = rows.find(([spec]) => spec.name === "conversation.chat.node" && spec.key === definition.kind);
  check("restart row: has a keyed conversation renderer", !!registration);
  const toolViews = rows.filter(([spec]) => spec.name === "tool.call.toolview" && spec.key === "restart_dsh");
  const trace = toolViews.sort(([a], [b]) => a.priority - b.priority)[0][1];
  const traceView = mount(trace, {});
  check("restart row: nested tool shows a trace without duplicate buttons", btnOf(traceView.tree, /Restart DSH/) === null);
  traceView.dispose();

  const location = { kind: "step", turn: { turn: 7 }, step: { step: 2 } };
  // Exercise the documented assembler contract: the earliest start initializes
  // a context, later starts update it, orphan updates have no state.
  const contexts = new Map();
  const applyEvent = event => {
    const handler = definition.match[event.type];
    const result = handler?.(event);
    if (!result) return null;
    const match = { ...result, event, location };
    let context = contexts.get(result.id);
    if (!context) {
      context = { key: definition.kind + ":" + result.id, id: result.id, matches: [], current: new Map() };
      contexts.set(result.id, context);
    }
    context.matches.push(match);
    if (context.state === undefined && result.role === "start") {
      context.start = match;
      context.state = definition.start(context, match);
    } else if (context.state !== undefined) context.state = definition.update(context, match);
    return definition.buildViewNode(context);
  };
  const nested = (type, seq, id, reason, content) => ({ type, seq, time: seq, data: {
    rootCallId: "code-parent", parentCallId: "code-parent", subCallId: id,
    name: "restart_dsh", arguments: { reason }, content
  } });
  const signature = restartBlock(REQ(99), BOOT_A, "new UI").content;
  const pending = applyEvent(nested("tool/ptc-dispatch-start", 21, "nested-restart", "new UI"));
  const ready = applyEvent(nested("tool/ptc-dispatch", 22, "nested-restart", "new UI", signature));
  check("restart row: nested lifecycle preserves one stable node", pending.key === ready.key && contexts.size === 1);
  check("restart row: stands outside process and code folding", ready.groupTree === "turn" && ready.visibility === "visible" && ready.kind !== "tool-call");
  check("restart row: preserves event location and order", ready.location === location && ready.anchorSeq > 21 && ready.anchorSeq < 22);
  const independent = registration[1]({ node: ready });
  resetRecorders();
  lsData.clear();
  restartStatusMode = { state: "pending", pid: 4242, boot: BOOT_A };
  const cardView = mount(independent.type, independent.props);
  await drain(); cardView.render();
  check("restart row: renders actionable controls without mounting run_code", btnOf(cardView.tree, /Restart DSH/)?.props.disabled === false);
  check("restart row: preserves the request reason", textOf(cardView.tree).includes("new UI"));
  cardView.dispose();

  const replay = applyEvent(nested("tool/ptc-dispatch", 23, "nested-restart", "new UI", signature));
  check("restart row: repeated result does not duplicate a card", replay.key === ready.key && contexts.size === 1);
  const lone = applyEvent(nested("tool/ptc-dispatch", 24, "result-only", "history reason", signature));
  check("restart row: nested history works without a dispatch-start", lone.data.block.kind === "tool-result" && lone.id === "result-only");
  check("restart row: ignores other nested tool names", applyEvent({ ...nested("tool/ptc-dispatch", 25, "other", "x", signature), data: { name: "bash", subCallId: "other", content: signature } }) === null);
  const result = (id, seq, content, isError = false) => ({ type: "tool/result", surfaceOp: "append", seq, time: seq,
    data: { message: { source: { callId: id }, content, isError } } });
  check("restart row: orphan result text cannot fabricate an offer", applyEvent(result("unrelated", 26, signature)) === null);
  applyEvent({ type: "tool/call", seq: 27, time: 27, data: { callId: "direct", name: "restart_dsh", arguments: JSON.stringify({ reason: "direct reason" }) } });
  const direct = applyEvent(result("direct", 28, signature));
  check("restart row: native calls retain their reason", direct.data.block.call.argsRaw === JSON.stringify({ reason: "direct reason" }));
  const failed = applyEvent(result("direct", 29, [{ type: "text", text: "offer failed" }], true));
  check("restart row: failed results update the same row", failed.key === direct.key && failed.data.block.isError === true);
  check("restart row: ignores rewritten model request results", applyEvent({ ...result("direct", 30, signature), surfaceOp: { kind: "replace" } }) === null);
  check("restart row: does not consume assistant Markdown or printed JSON", applyEvent({ type: "assistant/message", seq: 31, data: { text: signature[0].text } }) === null);
}
// Recycle Bin uses supported native menu/overlay/settings slots. Mutations
// refresh the catalog without reloading the page or starting a new chat.
// Delete follows DSH's archive: a quiet chat moves at once with an undo
// toast; a chat with work in progress asks first and lists that work.
{
  const rows = [];
  let locale;
  let refreshed = 0;
  const translate = (key, params) => String(locale[key]).replace(/\{(\w+)\}/g, (match, name) => params && name in params ? String(params[name]) : match);
  const scope = {
    effect: fn => fn(), locale: { register: (ns, strings) => { locale = strings.en; }, bind: () => translate },
    sessions: { refresh: async () => { refreshed++; } },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) },
    inject: (dependencies, fn) => { if (dependencies.join() === "contextMenus") fn({ effect: f => f(), contextMenus: { register: spec => { menus.push(spec); return () => {}; } } }); }
  };
  const menus = [];
  mod.apply({ ...mockCtx, inject: (dependencies, fn) => { if (dependencies.join() === "sessions,locale") fn(scope); } });
  const t = translate;
  const menu = menus.find(spec => spec.id === "dsh-enhanced.delete");
  const icon = rows.find(([spec]) => spec.name === "contextMenu.icon" && spec.key === "dsh-enhanced.delete");
  const overlay = rows.find(([spec]) => spec.name === "shell.overlay");
  const section = rows.find(([spec]) => spec.name === "settings.section");
  check("recycle bin: registers a session context-menu entry, its icon, the confirmation overlay and settings", !!menu && menu.target === "session" && !!icon && !!overlay && !!section);
  const modal = mount(overlay[1], { t });
  const [item] = menu.resolve({ sessionId: "delete-me", displayTitle: "Example chat" });
  check("recycle bin: the entry is a labelled, dangerous Delete in the footer below Archive", item.label === "Delete session" && item.danger === true && item.icon.key === "dsh-enhanced.delete" && item.afterContent === true && item.separatorBefore !== true && menu.order > 600);
  const originalFetch = globalThis.fetch;
  const requests = [];
  let answer = () => ({ ok: true, items: [{ sessionId: "recover-me", title: "Recover this chat", deletedAt: 1, expiresAt: 2, recoverable: true }] });
  globalThis.fetch = async (url, options) => {
    requests.push([url, options]);
    const body = answer(options?.body ? JSON.parse(options.body) : undefined);
    return { ok: body.ok !== false, status: body.ok === false ? body.status ?? 409 : 200, json: async () => body };
  };
  const bodyOf = index => JSON.parse(requests[index][1].body);
  const toastOf = () => findEl(modal.tree, el => el.type === "toast");
  const dialogOf = () => findEl(modal.tree, el => el.type === "modal");
  try {
    await item.run(); modal.render();
    check("recycle bin: a quiet chat is deleted without a dialog", dialogOf() === null && requests.length === 1);
    check("recycle bin: delete uses validated host route without stopping work", requests[0][0] === "/dsh-enhanced/recycle-bin" && bodyOf(0).action === "delete" && bodyOf(0).sessionId === "delete-me" && !("stopActivity" in bodyOf(0)) && requests[0][1].headers["X-Dsh-Enhanced"] === "1");
    let toast = toastOf();
    check("recycle bin: a success toast names the Recycle Bin and offers undo", toast?.props.text === "Chat moved to the Recycle Bin in Settings. You can " && toast.props.tone === "success" && toast.props.holdMs === 6000 && toast.props.actions?.length === 1 && toast.props.actions[0].label === "undo");
    check("recycle bin: a quiet delete refreshes the list", refreshed === 1);
    toast.props.actions[0].onClick(); await drain(); modal.render();
    check("recycle bin: undo recovers the chat and closes the toast", toastOf() === null && bodyOf(1).action === "restore" && bodyOf(1).sessionId === "delete-me" && refreshed === 2);

    answer = body => body.stopActivity ? { ok: true } : { ok: false, status: 409, error: "This chat has work in progress", code: "session-active", retentionDays: 30,
      activity: [{ kind: "turn" }, { kind: "job", items: [{ id: "job-1", label: "npm run dev" }, { id: "job-2" }] }, { kind: "subagent", items: [{ id: "a1", label: "Explorer" }] }, { kind: "custom" }] };
    await item.run(); modal.render();
    const dialog = dialogOf();
    check("recycle bin: work in progress opens the stop dialog", dialog?.props.title === "Stop and move this chat to the Recycle Bin?" && dialog.props.description.includes("“Example chat”") && dialog.props.description.includes("for 30 days") && dialog.props.description.includes("After 30 days") && toastOf() === null);
    const lines = [];
    for (const el of walk(dialog)) if (el.type === "li") lines.push(textOf(el));
    check("recycle bin: the dialog lists the work that will be stopped, as DSH's archive does", JSON.stringify(lines) === JSON.stringify(["The turn in progress", "2 background jobs: npm run dev, job-2", "1 running subagent: Explorer", "0 other items of work (custom)"]) && findEl(dialog, el => el.type === "ul")?.props["aria-label"] === "Work that will be stopped", lines);
    const cancel = findEl(dialog.props.footer, el => el.type === "button" && textOf(el) === "Cancel");
    cancel.props.onClick(); modal.render();
    check("recycle bin: cancelling leaves the chat alone", dialogOf() === null && requests.length === 3 && toastOf() === null);
    await item.run(); modal.render();
    const confirm = findEl(dialogOf().props.footer, el => el.type === "button" && textOf(el) === "Stop and move to Recycle Bin");
    await confirm.props.onClick(); modal.render();
    check("recycle bin: confirming asks the host to stop the work", bodyOf(4).action === "delete" && bodyOf(4).stopActivity === true && bodyOf(4).sessionId === "delete-me");
    toast = toastOf();
    check("recycle bin: stopping closes the dialog and shows the stopped toast with undo", dialogOf() === null && toast?.props.text === "Chat stopped and moved to the Recycle Bin in Settings. You can " && toast.props.actions?.[0]?.label === "undo" && refreshed === 3);
    toast.props.onDone(); modal.render();
    check("recycle bin: the toast unmounts when it fades", toastOf() === null);

    answer = () => ({ ok: false, status: 500, error: "disk full" });
    await item.run(); modal.render();
    toast = toastOf();
    check("recycle bin: a failed delete shows a warning toast and no dialog", dialogOf() === null && toast?.props.text === "Could not delete the chat: disk full" && toast.props.tone === undefined && toast.props.icon?.type === "warning-icon" && !toast.props.actions);
    answer = body => body?.action === "restore" ? { ok: false, status: 410, error: "expired" } : { ok: true };
    await item.run(); modal.render();
    toastOf().props.actions[0].onClick(); await drain(); modal.render();
    check("recycle bin: a failed undo says so", toastOf()?.props.text === "Could not recover the chat: expired");

    let keep = 14;
    answer = body => { if (body?.action === "retention") { if (body.days === 90) return { ok: false, status: 500, error: "disk full" }; keep = body.days; } return { ok: true, retentionDays: keep, retentionChoices: [7, 14, 30, 90], items: [{ sessionId: "recover-me", title: "Recover this chat", deletedAt: 1, expiresAt: 2, recoverable: true }] }; };
    const before = refreshed;
    const page = mount(section[1], { t }); await drain(); page.render();
    check("recycle bin: renders recoverable chats and deadline", textOf(page.tree).includes("Recover this chat") && textOf(page.tree).includes("Recovery deadline"));
    await btnOf(page.tree, /^Recover$/).props.onClick(); page.render();
    check("recycle bin: recovers one selected chat and refreshes list", requests.some(([, options]) => options.body && JSON.parse(options.body).action === "restore" && JSON.parse(options.body).sessionId === "recover-me") && refreshed === before + 1);
    const menuOf = () => findEl(page.tree, el => Array.isArray(el.props?.items) && el.props.items.some(row => row.label === "90 days"));
    check("recycle bin: shows how long deleted chats are kept", menuOf()?.props.selectedId === "14" && menuOf().props.items.map(row => row.label).join() === "7 days,14 days,30 days,90 days" && textOf(page.tree).includes("Chats already here keep their deadline"));
    menuOf().props.onSelect("30"); await drain(); page.render();
    check("recycle bin: choosing a retention saves it", JSON.stringify(bodyOf(requests.length - 1)) === JSON.stringify({ action: "retention", days: 30 }) && menuOf().props.selectedId === "30");
    menuOf().props.onSelect("90"); await drain(); page.render();
    check("recycle bin: a failed save keeps the old choice and says why", menuOf().props.selectedId === "30" && textOf(page.tree).includes("disk full"));
    page.dispose();
  } finally { globalThis.fetch = originalFetch; modal.dispose(); }
}
// Settings process controls require explicit confirmation, never replay a
// mutation, and only reload after a different host boot answers.
{
  const rows = [];
  let strings;
  const scope = {
    effect: fn => fn(), locale: { register: (ns, values) => { if (ns === "dsh-enhanced-controls") strings = values.en; }, bind: () => key => strings[key] },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) }
  };
  mod.apply({ ...mockCtx, inject: (dependencies, fn) => { if (dependencies.join() === "locale") fn(scope); } });
  const section = rows.find(([spec]) => spec.id === "dsh-enhanced-controls");
  check("controls: settings registration has a localized label", section?.[0].label() === "DSH controls");
  const t = key => strings[key];
  const originalFetch = globalThis.fetch;
  const requests = [];
  let responseMode = "ok";
  let boot = 100;
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (responseMode === "offline") throw new Error("network down");
    if (options.method === "POST" && responseMode === "dropped") throw new Error("connection closed");
    if (options.method === "POST" && responseMode === "rejected") return { ok: false, json: async () => ({ ok: false, error: "launch refused" }) };
    return { ok: true, json: async () => ({ ok: true, pid: 10, boot, inFlight: false }) };
  };
  const posts = () => requests.filter(({ options }) => options.method === "POST");
  const open = async () => { const page = mount(section[1], { t }); await drain(); page.render(); return page; };
  const ask = (page, label) => { btnOf(page.tree, label).props.onClick(); page.render(); return findEl(page.tree, el => el.type === "modal"); };
  const confirm = (modal, label) => btnOf(modal.props.footer, label).props.onClick;
  try {
    let page = await open();
    let modal = ask(page, /^Shut down DSH$/);
    check("controls: shutdown confirms effect on all devices and manual start", modal.props.description.includes("every chat") && modal.props.description.includes("host computer"));
    check("controls: opening confirmation never stops DSH", posts().length === 0);
    modal.props.onClose(); page.render();
    check("controls: cancel has no process side effect", posts().length === 0 && !findEl(page.tree, el => el.type === "modal"));
    modal = ask(page, /^Shut down DSH$/);
    const submit = confirm(modal, /^Shut down DSH$/);
    await Promise.all([submit(), submit()]); page.render();
    const payload = JSON.parse(posts()[0].options.body);
    check("controls: double click sends one authenticated boot-bound shutdown", posts().length === 1 && payload.action === "shutdown" && payload.pid === 10 && payload.boot === 100 && posts()[0].options.headers["X-Dsh-Enhanced"] === "1" && posts()[0].options.credentials === "same-origin");
    check("controls: shutdown explains manual start and disables both actions", textOf(page.tree).includes("DSH is shutting down") && btnOf(page.tree, /^Restart DSH$/).props.disabled && btnOf(page.tree, /^Shut down DSH$/).props.disabled);
    page.dispose();
    requests.length = 0; responseMode = "rejected";
    page = await open(); modal = ask(page, /^Restart DSH$/);
    await confirm(modal, /^Restart DSH$/)(); page.render();
    check("controls: launch rejection is visible and leaves controls available", textOf(page.tree).includes("launch refused") && !btnOf(page.tree, /^Restart DSH$/).props.disabled);
    page.dispose();
    requests.length = 0; responseMode = "dropped";
    page = await open(); modal = ask(page, /^Shut down DSH$/);
    await confirm(modal, /^Shut down DSH$/)(); page.render();
    check("controls: dropped shutdown response is uncertain and never replayed", posts().length === 1 && textOf(page.tree).includes("before DSH confirmed") && btnOf(page.tree, /^Shut down DSH$/).props.disabled);
    page.dispose();
    responseMode = "ok"; requests.length = 0;
    const before = reloads;
    page = await open(); modal = ask(page, /^Restart DSH$/);
    await confirm(modal, /^Restart DSH$/)();
    await new Promise(resolve => setTimeout(resolve, 1000));
    check("controls: old host answering does not reload", reloads === before);
    boot = 101;
    await new Promise(resolve => setTimeout(resolve, 800));
    check("controls: replacement boot reloads exactly once without another POST", reloads === before + 1 && posts().length === 1 && JSON.parse(posts()[0].options.body).action === "restart");
    page.dispose();
    page = await open(); modal = ask(page, /^Restart DSH$/);
    await confirm(modal, /^Restart DSH$/)(); page.dispose(); boot = 102;
    await new Promise(resolve => setTimeout(resolve, 1000));
    check("controls: leaving settings cancels pending navigation", reloads === before + 1);
    responseMode = "offline";
    page = await open();
    check("controls: unavailable host offers read-only connection retry", !!btnOf(page.tree, /^Check connection$/) && btnOf(page.tree, /^Restart DSH$/).props.disabled);
    responseMode = "ok"; await btnOf(page.tree, /^Check connection$/).props.onClick(); page.render();
    check("controls: connection retry restores controls", !btnOf(page.tree, /^Restart DSH$/).props.disabled);
    page.dispose();
  } finally { globalThis.fetch = originalFetch; }
}
// General toggles save quietly, while a rejected save remains visible and
// keeps the previously accepted value.
{
  const rows = [], dictionaries = new Map(), cleanup = [], requests = [];
  const scope = {
    effect: fn => { const dispose = fn(); if (typeof dispose === "function") cleanup.push(dispose); },
    locale: { register: (ns, values) => dictionaries.set(ns, values.en), bind: ns => key => dictionaries.get(ns)?.[key] ?? key },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) }
  };
  const originalFetch = globalThis.fetch;
  const originalQueryAll = document.querySelectorAll;
  document.querySelectorAll = () => []; // No native account menu is open in this fixture.
  let features = { chatSidebar:true, workspaceRecency:true, inlineAudio:true, inlineVideo:true, visuals:true, read_pdf:true, answeredNote:"profile" };
  let agentWorkDefaults, hidden = false, reject = false, available = true, quality = { tasks:true, evidence:true, reminders:true, restore:true };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (options.method === "POST" && reject) return { ok: false, json: async () => ({ ok: false, error: "fixture preference refused" }) };
    if (options.method === "POST") {
      const patch = JSON.parse(options.body);
      hidden = patch.hideDeepseekLogin ?? hidden;
      features = { ...features, ...patch.features };
      quality = JSON.parse(options.body).quality ?? quality;
    }
    return { ok: true, json: async () => ({ ok: true, settings: { available, hideDeepseekLogin: hidden, quality, features, agentWorkDefaults } }) };
  };
  try {
    mod.apply({ ...mockCtx, inject: (deps, fn) => { if (deps.join() === "locale") fn(scope); } });
    const [, View] = rows.find(([spec]) => spec.id === "dsh-enhanced.hide-deepseek-login");
    const page = mount(View, { t: key => dictionaries.get("dsh-enhanced-ui")[key] });
    const toggle = () => findEl(page.tree, el => el.type === "switch");
    await drain(); page.render();
    const [, Quality] = rows.find(([spec]) => spec.id === "dsh-enhanced.task-quality");
    const panel = mount(Quality, { t: key => dictionaries.get("dsh-enhanced-ui")[key] });
    const header = findEl(panel.tree, el => el.props?.onToggle || el.props?.className === "dshe-settings-disclosure");
    (header.props.onToggle || header.props.onClick)();
    panel.render();
    const enabled = findEl(panel.tree, el => el.type === "switch");
    check("Task quality: defaults on", enabled.props.checked);
    const control = key => findEl(panel.tree, el => el.type === "switch" && el.props.label === dictionaries.get("dsh-enhanced-ui")[key]);
    const advancedHeader = () => findEl(panel.tree, el => el.props?.className === "dshe-settings-disclosure" && el.props["data-compact"]);
    check("Task quality: primary controls are visible while tuning is collapsed", control("tasks") && control("protectActivity") && !control("retryReads") && advancedHeader().props["aria-expanded"] === false);
    advancedHeader().props.onClick(); panel.render();
    check("Task quality: new controls available for old preferences", control("verificationView").props.checked && control("retryReads").props.checked);
    check("Reliability: guards default on with legacy preferences", control("progressGuard").props.checked && control("protectActivity").props.checked && !control("deferRestart").props.disabled);
    await control("progressGuard").props.onChange(false); panel.render();
    check("Reliability: cycle controls respect master switch",control("repeatFailures").props.disabled && control("excludePolling").props.disabled && !control("recoveryHints").props.disabled);
    await control("protectActivity").props.onChange(false); panel.render();
    check("Reliability: wait setting follows protection",control("deferRestart").props.disabled && !quality.progressGuard && quality.tasks);
    await control("retryReads").props.onChange(false); panel.render();
    check("Task quality: metadata retry can be disabled independently", !quality.retryReads && quality.tasks && quality.evidence);
    await control("tasks").props.onChange(false); panel.render();
    check("Task quality: the Verification tab does not depend on task tracking", !control("verificationView").props.disabled && !quality.retryReads);
    check("Task quality: switch saved without altering sibling settings", !quality.tasks && quality.restore && quality.evidence && quality.reminders);
    advancedHeader().props.onClick(); panel.render();
    check("Task quality: hiding tuning keeps edits", !control("retryReads") && !control("tasks").props.checked && !quality.retryReads);
    advancedHeader().props.onClick(); panel.render();
    check("Task quality: tuning reopens with saved edits", !control("retryReads").props.checked);
    panel.dispose();
    const [, Features] = rows.find(([spec]) => spec.id === "dsh-enhanced.features");
    const options = mount(Features, { t: key => dictionaries.get("dsh-enhanced-ui")[key] });
    const disclosure = findEl(options.tree, el => el.props?.onToggle || el.props?.className === "dshe-settings-disclosure");
    (disclosure.props.onToggle || disclosure.props.onClick)();
    options.render();
    const feature = key => findEl(options.tree, el => el.type === "switch" && el.props.label === dictionaries.get("dsh-enhanced-ui")[key]);
    const beforeSave = requests.length;
    const savingSidebar = feature("chatSidebar").props.onChange(false);
    options.render();
    check("Features: saving keeps the initiating switch focusable and locks siblings",
      !feature("chatSidebar").props.disabled && feature("inlineAudio").props.disabled);
    await feature("chatSidebar").props.onChange(true);
    await savingSidebar; options.render();
    check("Features: repeat activation while saving cannot send another request",
      requests.length === beforeSave + 1 && !feature("inlineAudio").props.disabled);
    check("Features: only the selected preference is sent", requests.at(-1).options.body === '{"features":{"chatSidebar":false}}');
    check("Features: native sidebar disables recency without losing it", feature("workspaceRecency").props.disabled && features.workspaceRecency);
    await feature("inlineVideo").props.onChange(false); options.render();
    const media = registrations.find(([spec]) => spec.id === "dsh-enhanced.presented-media")[1];
    const renderMedia = path => media({sessionId:"s-1",turn:{data:new Map([["deliverables",{presented:[{path,seq:1,index:0}]}]])}});
    check("Features: disabled video leaves file presentation to DSH", !feature("inlineVideo").props.checked && feature("inlineAudio").props.checked && !renderMedia("demo.mp4") && renderMedia("demo.wav")?.kids.length === 1);
    const [fence, Fence] = registrations.find(([spec]) => spec.id === "dsh-enhanced.visual");
    const drawn = "<svg viewBox='0 0 9 9'></svg>", block = props => mount(Fence, { lang: "visual", code: drawn, streaming: false, children: "the code", ...props });
    const box = page => findEl(page.tree, el => !!el.props?.["data-dshe-visual"]);
    const writing = block({ streaming: true }), finished = block({}), cut = block({ code: drawn + "<script>function draw(v) {" });
    check("Diagrams: only blocks named visual are drawn", fence.name === "conversation.chat.markdown.fence" && fence.key === "visual");
    check("Diagrams: a block still being written waits without showing code", box(writing)?.props["data-dshe-visual"] === "writing" && !textOf(writing.tree).includes("the code"));
    check("Diagrams: a finished block is drawn", box(finished)?.props["data-dshe-visual"] === "drawing" && !textOf(finished.tree).includes("the code"));
    check("Diagrams: a block that was cut off shows why and its code", textOf(cut.tree).includes("cut off") && textOf(cut.tree).includes("the code"));
    const cardOf = (key, t) => mount(rows.find(([spec]) => spec.id === "dsh-enhanced." + key)[1], { t }), onlySwitch = page => findEl(page.tree, el => el.type === "switch");
    const drawings = cardOf("visuals", key => dictionaries.get("dsh-enhanced-ui")[key]);
    await onlySwitch(drawings).props.onChange(false); drawings.render(); finished.render();
    check("Diagrams: switched off on its own row, the code stays", !onlySwitch(drawings).props.checked && !feature("visuals") && finished.tree === "the code"); drawings.dispose();
    for (const page of [writing, finished, cut]) page.dispose();
    reject = true;
    await feature("read_pdf").props.onChange(false); options.render();
    check("Features: rejected update keeps the preceding switch and reports the issue", feature("read_pdf").props.checked && textOf(options.tree).includes("fixture preference refused"));
    reject = false;
    const [, Work] = rows.find(([spec]) => spec.id === "dsh-enhanced.agent-work");
    const older = mount(Work, { t: key => dictionaries.get("dsh-enhanced-ui")[key] });
    check("Agent work: the card stays away until the host knows its settings", !older.tree); older.dispose();
    agentWorkDefaults = { completionSound:true, completionTone:"chime", completionVolume:"normal", completionWhen:"background", completionAfter:0, completionErrors:true, turnUndo:true, undoDays:7, undoStorage:2, undoFileSize:32, undoNotice:true, projectChecks:true, checkTypes:true, checkLint:true, checkWhen:"both", checkSeconds:90, checkShown:10, reviewCommand:true, reviewTarget:"auto", reviewSeverity:"low", reviewAfter:"ask", reviewDiff:"normal", reviewShell:true, reviewInstructions:"", editHints:true };
    features = { ...features, ...agentWorkDefaults, tabCount: true };
    await feature("inlineAudio").props.onChange(true); options.render();
    const missing = []; const words = dictionaries.get("dsh-enhanced-ui");
    const card = mount(Work, { t: (key, values) => { if (!(key in words)) missing.push(key); return words[key]; } });
    const title = findEl(card.tree, el => el.props?.onToggle || el.props?.className === "dshe-settings-disclosure"); (title.props.onToggle || title.props.onClick)(); card.render();
    const work = key => findEl(card.tree, el => el.type === "switch" && el.props.label === words[key]);
    check("Agent work: each feature has a switch, and its options show while it is on", ["turnUndo", "projectChecks", "editHints", "reviewCommand"].every(key => work(key)?.props.checked) && work("checkLint") && textOf(card.tree).includes(words.undoDays));
    await work("projectChecks").props.onChange(false); card.render();
    check("Agent work: turning a feature off sends that choice alone and hides its options", requests.at(-1).options.body === '{"features":{"projectChecks":false}}' && !work("checkLint") && work("editHints"));
    await btnOf(card.tree, new RegExp("^" + words.workReset + "$")).props.onClick(); card.render();
    check("Agent work: reset restores every option", features.projectChecks && !!work("checkLint") && btnOf(card.tree, new RegExp("^" + words.workReset + "$")).props.disabled);
    const sound = cardOf("completionSound", key => { if (!(key in words)) missing.push(key); return words[key]; });
    const soundOptions = () => findEl(sound.tree, el => el.props?.className === "dshe-settings-disclosure");
    check("Sound: its switch is in view and its options wait", onlySwitch(sound).props.checked && !textOf(sound.tree).includes(words.completionWhen) && !work("completionSound"));
    soundOptions().props.onClick(); sound.render();
    check("Sound: quiet while DSH is in front unless chosen otherwise", !!findEl(sound.tree, el => el.type === "menu" && el.props.selectedId === "background"));
    await onlySwitch(sound).props.onChange(false); sound.render();
    check("Sound: switched off alone, without its options", requests.at(-1).options.body === '{"features":{"completionSound":false}}' && !soundOptions());
    check("Agent work: its reset leaves the sound alone", btnOf(card.tree, new RegExp("^" + words.workReset + "$")).props.disabled); sound.dispose();
    const tab = cardOf("tabCount", key => { if (!(key in words)) missing.push(key); return words[key]; });
    await onlySwitch(tab).props.onChange(false); tab.render();
    check("Tab name: one switch of its own", requests.at(-1).options.body === '{"features":{"tabCount":false}}' && !onlySwitch(tab).props.checked && !findEl(tab.tree, el => el.props?.className === "dshe-settings-disclosure")); tab.dispose();
    check("Agent work: every label has its text", missing.length === 0); if (missing.length) console.log(missing);
    card.dispose();
    options.dispose();
    await toggle().props.onChange(true); page.render();
    check("UI preference: successful save updates the toggle without Saved confirmation", hidden && toggle().props.checked && !textOf(page.tree).includes("Saved.") && !findEl(page.tree, el => el.props?.role === "status"), { hidden, checked: toggle().props.checked, text: textOf(page.tree) });
    check("UI preference: only an accepted save updates the cosmetic visibility cache", window.localStorage.getItem("dsh-enhanced.hide-deepseek-login") === "1");
    reject = true; await toggle().props.onChange(false); page.render();
    check("UI preference: failed quiet save keeps the accepted value and displays the error", toggle().props.checked && textOf(page.tree).includes("fixture preference refused"));
    check("UI preference: failed save preserves the cached choice", window.localStorage.getItem("dsh-enhanced.hide-deepseek-login") === "1");
    reject = false; available = false; hidden = false;
    document.dispatchEvent({ type: "visibilitychange" }); await drain(); page.render();
    check("UI preference: an unavailable store cannot briefly reveal the login entry", toggle().props.checked && toggle().props.disabled && window.localStorage.getItem("dsh-enhanced.hide-deepseek-login") === "1");
    page.dispose();
  } finally { for (const dispose of cleanup.reverse()) dispose(); globalThis.fetch = originalFetch; document.querySelectorAll = originalQueryAll; }
}
// Subagent limits sit on DSH's Models page, one row per model, and read nothing until opened.
{
  const rows = [], dictionaries = new Map(), requests = [], originalFetch = globalThis.fetch;
  const scope = {
    effect: fn => fn(), locale: { register: (ns, values) => dictionaries.set(ns, values), bind: ns => key => dictionaries.get(ns).en[key] },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) }
  };
  mod.apply({ ...mockCtx, inject: (dependencies, fn) => { if (dependencies.join() === "locale") fn(scope); } });
  const [spec, View] = rows.find(([spec]) => spec.id === "dsh-enhanced.subagent-limits"), words = dictionaries.get("dsh-enhanced-subagent-limits"), missing = [];
  let saved = [{ provider: "gone", model: "old-model", enabled: true, max: 12 }], reject = true;
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (reject) { reject = false; return { ok: false, json: async () => ({ ok: false, error: "fixture limits refused" }) }; }
    if (options.method === "POST") { const entry = JSON.parse(options.body); saved = [...saved.filter(item => item.model !== entry.model), entry]; }
    return { ok: true, json: async () => ({ ok: true, hostLimit: 9, saved, providers: [{ id: "local", name: "Local", models: [{ id: "one", name: "One" }, { id: "two", name: "Two" }] }] }) };
  };
  try {
    const t = (key, values = {}) => { if (!(key in words.en)) missing.push(key); return String(words.en[key]).replace(/\{(\w+)\}/g, (_, name) => values[name]); };
    const card = mount(View, { t });
    check("agent limits: a closed card on the Models page asks the host nothing", spec.name === "settings.models.footer" && requests.length === 0);
    const header = findEl(card.tree, el => el.props?.onToggle || el.props?.className === "dshe-settings-disclosure"); (header.props.onToggle || header.props.onClick)();
    await drain(); card.render();
    check("agent limits: a failed load says so and can be retried", textOf(card.tree).includes(words.en.loadFailed));
    await btnOf(card.tree, new RegExp("^" + words.en.retry + "$")).props.onClick(); card.render();
    const allow = name => findEl(card.tree, el => el.type === "switch" && el.props.label === t("allow", { model: name }));
    const amount = name => findEl(card.tree, el => el.props?.label === t("max", { model: name }) || el.props?.["aria-label"] === t("max", { model: name }));
    const shown = name => textOf(findEl(card.tree, el => el.props?.items && el.props.anchor?.props?.["aria-label"] === t("max", { model: name }))?.props.anchor);
    check("agent limits: unset models are on with DSH's limit", allow("One").props.checked && allow("Two").props.checked && shown("One").includes("DSH limit (9)"), shown("One"));
    check("agent limits: a saved model that is unavailable keeps its setting, with DSH's limit named", !!allow("old-model") && shown("old-model").includes("12 (DSH allows 9)"), shown("old-model"));
    const choices = findEl(card.tree, el => el.props?.items && el.props.anchor?.props?.["aria-label"] === t("max", { model: "One" })).props.items.map(item => item.label);
    check("agent limits: the choices count the main agent, so 1 means it works alone", choices.join() === "DSH limit (9),1 (main agent only),2,3,4,5,6,7,8,9", choices);
    const menu = findEl(card.tree, el => el.props?.items && el.props.anchor?.props?.["aria-label"] === t("max", { model: "One" })) ?? null, pick = amount("One");
    if (menu) menu.props.onSelect("3"); else pick.props.onChange(3);
    await drain(); card.render();
    check("agent limits: a maximum saves for its own model alone", requests.at(-1).options.body === '{"provider":"local","model":"one","enabled":true,"max":3}', requests.at(-1).options.body);
    await allow("One").props.onChange(false); card.render();
    check("agent limits: off hides the maximum but remembers it", !amount("One") && requests.at(-1).options.body.endsWith('"enabled":false,"max":3}'));
    await allow("One").props.onChange(true); card.render();
    const again = findEl(card.tree, el => el.props?.items && el.props.anchor?.props?.["aria-label"] === t("max", { model: "One" })), back = amount("One");
    if (again) again.props.onSelect("0"); else back.props.onChange(0);
    await drain(); card.render();
    check("agent limits: DSH's limit clears the maximum", requests.at(-1).options.body.endsWith('"enabled":true,"max":null}'), requests.at(-1).options.body);
    reject = true; await allow("Two").props.onChange(false); card.render();
    check("agent limits: a refused save keeps the switch and shows why", allow("Two").props.checked && textOf(card.tree).includes("fixture limits refused"));
    check("agent limits: every label exists in both languages", missing.length === 0 && Object.keys(words.en).join() === Object.keys(words.zh).join(), missing);
    card.dispose();
  } finally { globalThis.fetch = originalFetch; }
}
// The scheduler settings use the native General row and switch. Saving and
// resetting are host writes; typing, opening settings and errors never reload.
{
  const rows = [], dictionaries = new Map(), requests = [];
  const scope = {
    effect: fn => fn(), locale: { register: (ns, values) => dictionaries.set(ns, values.en), bind: ns => key => dictionaries.get(ns)[key] },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) }
  };
  mod.apply({ ...mockCtx, inject: (dependencies, fn) => { if (dependencies.join() === "locale") fn(scope); } });
  const [spec, View] = rows.find(([spec]) => spec.id === "dsh-enhanced.compaction-ceiling");
  check("compaction: uses the native General settings row", spec.name === "settings.general.item");
  const originalFetch = globalThis.fetch;
  let accepted = { available: true, enabled: true, ceilingPercent: null, profileCeilings: [90], min: 90, max: 95 }, reject = false;
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (options.method === "POST" && reject) return { ok: false, json: async () => ({ ok: false, error: "fixture write refused" }) };
    if (options.method === "POST") accepted = { ...accepted, ...JSON.parse(options.body) };
    return { ok: true, json: async () => ({ ok: true, settings: accepted, metrics: { evaluations: 4, deferrals: 1 } }) };
  };
  const t = key => dictionaries.get("dsh-enhanced-compaction")[key];
  const input = page => findEl(page.tree, el => el.type === "input" && el.props.type === "number");
  const toggle = page => findEl(page.tree, el => el.type === "switch");
  const feedback = page => findEl(page.tree, el => el.props?.["data-dshe-compaction-feedback"] !== undefined);
  const notice = page => findEl(feedback(page), el => el.props?.role === "status");
  const posts = () => requests.filter(row => row.options.method === "POST");
  try {
    const page = mount(View, { t }); await drain(); page.render();
    check("compaction: loads profile ceiling and enabled toggle without a mutation", input(page).props.value === "90" && toggle(page).props.checked && posts().length === 0);
    check("compaction: feedback live region exists before the first save and starts empty", !!feedback(page) && textOf(notice(page)) === "");
    check("compaction: the range starts at the profile threshold", input(page).props.min === 90 && input(page).props.max === 95 && textOf(page.tree).includes("Choose a whole number from 90% (the profile threshold) to 95%."));
    check("compaction: no separate summary-model picker", !findEl(page.tree, el => el.type === "menu") && !textOf(page.tree).includes("Compaction model"));
    input(page).props.onChange({ target: { value: "96" } }); page.render();
    check("compaction: rejects an out-of-range ceiling before saving", btnOf(page.tree, /^Save$/).props.disabled);
    input(page).props.onChange({ target: { value: "88" } }); page.render();
    check("compaction: rejects a ceiling below the profile threshold before saving", btnOf(page.tree, /^Save$/).props.disabled);
    input(page).props.onChange({ target: { value: "92" } }); page.render();
    const save = btnOf(page.tree, /^Save$/).props.onClick;
    await Promise.all([save(), save()]); page.render();
    check("compaction: rapid save submits one authenticated ceiling write", posts().length === 1 && JSON.parse(posts()[0].options.body).ceilingPercent === 92 && posts()[0].options.credentials === "same-origin" && posts()[0].options.headers["X-Dsh-Enhanced"] === "1");
    check("compaction: successful save updates controls without a confirmation or hidden placeholder", textOf(notice(page)) === "" && !textOf(page.tree).includes("Saved.") && !findEl(feedback(page), el => el.props?.["aria-hidden"] === "true"));
    input(page).props.onChange({ target: { value: "93" } }); page.render();
    const toggling = toggle(page).props.onChange(false); page.render();
    check("compaction: feedback remains mounted while a toggle is saving", !!feedback(page) && textOf(notice(page)) === "");
    await toggling; page.render();
    check("compaction: successful toggle keeps feedback empty", textOf(notice(page)) === "");
    check("compaction: toggle uses a host preference and preserves an unsaved ceiling draft", accepted.enabled === false && accepted.ceilingPercent === 92 && !toggle(page).props.checked && !input(page).props.disabled && input(page).props.value === "93");
    await btnOf(page.tree, /^Use profile setting$/).props.onClick(); page.render();
    check("compaction: reset restores profile ceiling without re-enabling smart mode", accepted.ceilingPercent === null && !accepted.enabled && input(page).props.value === "90");
    reject = true;
    await toggle(page).props.onChange(true); page.render();
    check("compaction: rejected toggle remains at its accepted value with a visible error", !toggle(page).props.checked && textOf(page.tree).includes("fixture write refused"));
    check("compaction: metadata counters are accessible without continuous polling", textOf(page.tree).includes("Compaction activity") && requests.filter(row => row.options.method === "GET").length === 1);
    page.dispose();
    // A ceiling saved by 3.4 below the profile threshold is reported as not applied.
    reject = false; accepted = { ...accepted, ceilingPercent: 85 };
    const legacy = mount(View, { t }); await drain(); legacy.render();
    check("compaction: an older ceiling below the threshold says the profile setting applies", textOf(legacy.tree).includes("The saved ceiling (85%) is below the profile threshold, so the profile setting applies."));
    legacy.dispose();
    accepted = { ...accepted, profileCeilings: [], min: 50, ceilingPercent: null };
    const stock = mount(View, { t }); await drain(); stock.render();
    check("compaction: no invented threshold for a stock profile", input(stock).props.value === "" &&
      textOf(stock.tree).includes("No Enhanced compaction preset is currently loaded.") &&
      !textOf(stock.tree).includes("Using the profile ceiling:"));
    stock.dispose();
    // A host that schedules compaction itself has nothing to set here.
    accepted = { ...accepted, nativePressure: true };
    const native = mount(View, { t });
    check("compaction: nothing shows before the host has answered", native.tree === null);
    await drain(); native.render();
    check("compaction: the section stays hidden where DSH schedules compaction", native.tree === null);
    native.dispose();
    globalThis.fetch = async () => { throw new Error("fixture offline"); };
    const offline = mount(View, { t }); await drain(); offline.render();
    check("compaction: a failed load is reported instead of hidden", !!findEl(offline.tree, el => el.props?.role === "alert"));
    offline.dispose();
  } finally { globalThis.fetch = originalFetch; }
}
// Continuation settings and composer registration. The native DOM adapter
// and play/send/stop transitions have a separate rendered-composer suite.
{
  const rows = [], dictionaries = new Map(), requests = [], definitions = [];
  const scope = { effect: fn => fn(), locale: { register: (ns, value) => dictionaries.set(ns, value.en) },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) },
    uiConversation: { events: { register: definition => definitions.push(definition) } } };
  scope.inject = (_deps, fn) => fn(scope);
  mod.__testing.registerContinuationUi(scope);
  const [, Settings] = rows.find(([spec]) => spec.id === "dsh-enhanced.continuation");
  const [continueSpec] = rows.find(([spec]) => spec.id === "dsh-enhanced.continue");
  check("continuation: uses the resident composer overlay without adding a reply-footer action", continueSpec.name === "conversation.input.overlay" && !rows.some(([spec]) => spec.name === "conversation.chat.turnTail"));
  const t = key => dictionaries.get("dsh-enhanced-continuation")[key];
  const originalFetch = globalThis.fetch;
  let settings = { available: true, autoContinue: false, maxContinuations: 2 }, fail = false;
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (fail) return { ok: false, json: async () => ({ ok: false, error: "fixture unavailable" }) };
    if (options.method === "POST" && JSON.parse(options.body).action === "settings") settings = { available: true, ...JSON.parse(options.body).settings };
    return { ok: true, json: async () => ({ ok: true, settings, accepted: true }) };
  };
  try {
    const page = mount(Settings, { t }); await drain(); page.render();
    const toggle = () => findEl(page.tree, el => el.type === "switch"), menu = () => findEl(page.tree, el => el.type === "menu");
    check("continuation: General setting starts off with two follow-ups and a stable disabled limit row", !toggle().props.checked && menu().props.anchor.props.disabled && menu().props.selectedId === "2");
    await toggle().props.onChange(true); page.render();
    check("continuation: opt-in saves quietly and enables the native right-aligned limit picker", toggle().props.checked && !menu().props.anchor.props.disabled && menu().props.align === "end" && !textOf(page.tree).includes("Saved."));
    menu().props.anchor.props.onClick(); page.render();
    check("continuation: limit picker opens five native menu items", menu().props.open && menu().props.items.length === 5 && menu().props.items.every(item => typeof item.id === "string"));
    await menu().props.onSelect("3"); page.render(); check("continuation: selecting a limit closes the menu and persists the choice", !menu().props.open && menu().props.selectedId === "3" && settings.maxContinuations === 3);
    fail = true; await toggle().props.onChange(false); page.render(); check("continuation: failed saves retain the accepted state with a visible error", toggle().props.checked && textOf(page.tree).includes("fixture unavailable")); fail = false;
    const notices = () => findEl(page.tree, el => el.type === "switch" && el.props.label === t("notices"));
    check("continuation: Continue notices are hidden by default, with their own switch", notices() && !notices().props.checked && !notices().props.disabled);
    await notices().props.onChange(true); page.render();
    const sent = JSON.parse(requests.at(-1).options.body).settings;
    check("continuation: showing notices saves alongside the other settings", notices().props.checked && sent.showNotices === true && sent.autoContinue === true && sent.maxContinuations === 3);
    await toggle().props.onChange(false); page.render();
    check("continuation: other saves keep the notice choice", JSON.parse(requests.at(-1).options.body).settings.showNotices === true && notices().props.checked); page.dispose();
  } finally { globalThis.fetch = originalFetch; }
}

// Chat vs Work: the switch, the composer badge and the New chat entry follow the
// host's Chat folder; the switch starts sessions in the right workspace.
{
  const originalFetch = globalThis.fetch, hadStorage = typeof globalThis.localStorage !== "undefined";
  if (!hadStorage) { const saved = new Map(); globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, String(value)), removeItem: key => saved.delete(key) }; }
  const requests = [];
  globalThis.fetch = async (url, options) => { requests.push([url, options]); return { ok: true, json: async () => ({ ok: true, path: "/home/u/.dsh/chat", workspaceId: "chat" }) }; };
  // Like DSH's own stores: class instances whose methods need their `this`.
  class Store { constructor(value) { this.value = value; this.listeners = new Set(); }
    subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
    getSnapshot() { return this.value; } }
  const store = value => new Store(value);
  const started = [], rows = [];
  let workspaceGate;
  const scope = {
    effect: fn => fn(), locale: { register: () => () => {}, bind: () => key => key },
    slots: { inject: (_name, fn) => fn(), register: (spec, view) => rows.push([spec, view]) },
    sessions: { list: store({ phase: "ready", byId: { chatSession: { blank: true, cwd: "/home/u/.dsh/chat", updatedAt: Date.parse("2026-11-02T00:00:00Z") }, older: { blank: true, cwd: "/w/old", updatedAt: Date.parse("2026-10-05T00:00:00Z") }, recent: { blank: true, cwd: "/w/new", updatedAt: Date.parse("2026-10-20T00:00:00Z") } } }) },
    workspaces: { list: store({ phase: "ready", items: [
      { workspaceId: "chat", path: "/home/u/.dsh/chat", sessionIds: ["chatSession"], createdAt: "2026-11-01T00:00:00Z" },
      { workspaceId: "old", path: "/w/old", sessionIds: ["older"], createdAt: "2026-10-01T00:00:00Z" },
      { workspaceId: "new", path: "/w/new", sessionIds: ["recent"], createdAt: "2026-10-01T00:00:00Z" }] }) },
    uiWorkspace: { startSession: id => started.push(id), selection: store({ sessionId: "recent" }),
      connectWorkspace: async id => { started.push(id); await workspaceGate?.promise; return ({ chat: "chatSession", old: "older", new: "recent" })[id]; },
      openSession: id => { scope.uiWorkspace.selection.value = { sessionId: id }; } },
    layout: { beginNavigation: () => new AbortController().signal },
    modelDirectories: { directoryFor: () => ({ store: store({ current: null }), select: async () => ({ ok: true }) }) },
    conversation: { input: { for: () => ({ state: store({ phase: "plain", draft: "", attachmentIds: [] }), draftSnapshot: { text: "", references: [] }, addAttachments: () => true, setDraft() {}, removeAttachment() {}, notify(_level, message) { throw new Error(message); } }) }, rebindDraftFiles() {} },
    shortcuts: { catalog: { subscribe: () => () => {}, getSnapshot: () => [] } }
  };
  scope.sessions.binding = id => ({ ctx: { id }, session: { getSnapshot: () => scope.sessions.list.value.byId[id], projections: { faceOf: () => store(undefined) } } });
  scope.sessions.using = async (id, _options, fn) => fn({ binding: scope.sessions.binding(id) });
  try {
    mod.apply({ slots: scope.slots, get: () => undefined, inject: (dependencies, fn) => { if (dependencies.join() === "locale,sessions,workspaces,uiWorkspace,conversation,modelDirectories,layout") fn(scope); } });
    const view = (name, key) => rows.find(([spec]) => spec.name === name && (key === undefined || spec.key === key || spec.id === key))?.[1];
    const Switch = view("conversation.hero.options"), Badge = view("conversation.input.left");
    const Section = view("sidebar.footer.action", "dsh-enhanced.chat-section");
    check("chat: the sidebar section is titled Chats", mod.__testing.chatWork.CHAT_CSS !== undefined && readFileSync(new URL("../lib/client.js", import.meta.url), "utf8").includes('chats: "Chats"'));
    check("chat: registers the new-conversation switch, the composer badge and the sidebar Chat section", !!Switch && !!Badge && !!Section && !rows.some(([spec]) => spec.name === "sidebar.panellist" || spec.name === "main"));
    const t = key => key;
    let hero = mount(Switch, { sessionId: "recent", t });
    check("chat: nothing renders before the host names the Chat folder", hero.tree === null);
    await new Promise(resolve => setTimeout(resolve, 0)); hero.render();
    check("chat: the host route is read once with the control header", requests.length === 1 && requests[0][0] === "/dsh-enhanced/chat" && requests[0][1].headers["X-Dsh-Enhanced"] === "1");
    const buttons = () => [...walk(hero.tree)].filter(el => el.type === "button");
    check("chat: a Work session shows Work pressed", buttons().length === 2 && buttons()[0].props["aria-pressed"] === false && buttons()[1].props["aria-pressed"] === true && hero.tree.props["data-mode"] === "work" && hero.tree.props["data-thumb"] === "work");
    await buttons()[1].props.onClick();
    workspaceGate = Promise.withResolvers();
    const moving = buttons()[0].props.onClick();
    hero.render();
    check("chat: the thumb slides immediately while the current composer stays in Work", hero.tree.props["data-thumb"] === "chat" && hero.tree.props["data-mode"] === "work" && hero.tree.props["aria-busy"] === true && buttons()[1].props["aria-pressed"] === true);
    await buttons()[0].props.onClick();
    workspaceGate.resolve(); await moving;
    workspaceGate = undefined;
    check("chat: Chat starts a session in the Chat workspace; pressing Work again does nothing", started.join() === "chat");
    hero.dispose(); started.length = 0;
    hero = mount(Switch, { sessionId: "chatSession", t });
    check("chat: a Chat session shows Chat pressed and marks the switch for hiding the folder chip", buttons()[0].props["aria-pressed"] === true && hero.tree.props["data-mode"] === "chat" && hero.tree.props["data-thumb"] === "chat" && mod.__testing.chatWork.CHAT_CSS.includes('[data-mode="chat"])>button:first-child{display:none'));
    await buttons()[1].props.onClick();
    check("chat: Work returns to the last Work workspace used in this browser", started.join() === "new");
    hero.dispose(); started.length = 0;
    localStorage.setItem("dsh-enhanced.last-work-workspace", "old");
    scope.uiWorkspace.selection.value = { sessionId: "chatSession" };
    hero = mount(Switch, { sessionId: "chatSession", t }); await buttons()[1].props.onClick();
    check("chat: a remembered Work workspace wins over the most recent", started.join() === "old");
    hero.dispose(); started.length = 0;
    { const selection = scope.uiWorkspace.selection, list = scope.workspaces.list, all = list.value;
      const tell = (store, value) => { store.value = value; for (const listener of [...store.listeners]) listener(); };
      const close = async (id, before = () => {}) => { tell(selection, { sessionId: id }); started.length = 0; before(); tell(selection, {}); await Promise.resolve(); return started.join(); };
      check("chat: after the open conversation is deleted a new one starts in the same place", await close("chatSession") === "chat" && await close("older") === "old");
      tell(selection, {}); await Promise.resolve();
      check("chat: one new conversation follows, not several", started.join() === "old");
      check("chat: a folder that is gone too leaves the most recent one", await close("older", () => tell(list, { ...all, items: all.items.filter(item => item.workspaceId !== "old") })) === "new");
      check("chat: without any folder DSH's own question stays", await close("chatSession", () => tell(list, { ...all, items: [] })) === "");
      tell(list, all); tell(selection, { sessionId: "older" }); started.length = 0; tell(selection, {}); tell(selection, { sessionId: "recent" }); await Promise.resolve();
      check("chat: a conversation opened at the same moment stays open", started.length === 0);
      const Picker = view("conversation.hero.workspace"), opening = () => { const picker = mount(Picker, { open: false, anchorRef: {}, renderFactorySlot: () => null, onClose() {} }), found = !!findEl(picker.tree, el => el.props?.["data-dshe-opening"] === ""); picker.dispose(); return found; };
      const states = [opening()]; tell(list, { ...all, phase: "loading", items: [] }); states.push(opening()); tell(list, { ...all, items: [] }); states.push(opening()); tell(list, all);
      check("chat: the page asks for a folder only when there is none", states.join() === "true,true,false"); started.length = 0; }
    const badge = mount(Badge, { sessionId: "chatSession", t }), none = mount(Badge, { sessionId: "older", t });
    const badgeProps = view => findEl(view.tree, el => el.props["data-dshe-chat-badge"] === "")?.props;
    check("chat: the badge shows only in Chat composers", badgeProps(badge)?.["data-mode"] === "chat" && textOf(badge.tree).includes("badge") && badgeProps(none)?.["data-mode"] === "work" && badgeProps(none).inert);
    { const css = mod.__testing.chatWork.CHAT_CSS;
      check("chat: the Chats header uses the Workspaces header's padding, height, chevron seat, label line and icon colour",
        css.includes("padding-left:var(--dsh-sidebar-row-padding,12px)") && css.includes("height:var(--workspace-toolbar-height,36px)") && css.includes("[data-dshe-chat-toggle] svg{flex:none;box-sizing:content-box;padding:0 2px;margin-right:2px}")
        && css.includes("[data-dshe-chat-toggle]>span{position:relative;left:-1px;line-height:20px}") && css.includes("[data-dshe-chat-head] [data-dshe-chat-icon]{color:var(--dsw-alias-label-secondary"));
      const viewport = '[data-sidebar-scrollport]:has([data-dshe-chat-section])';
      const workspace = viewport + ' :has(>[data-dshe-chat-section])';
      check("chat: expanded Chats and Workspaces use the native outer scrollport and size to their rows",
        css.includes(viewport + "{scrollbar-width:auto!important;scrollbar-gutter:stable") &&
        css.includes(workspace + ':not([class*="_rail"]){max-height:none;height:auto}') &&
        // overflow-y:clip makes no scroll container (the outer scrollport still scrolls); it clips the list while it animates.
        css.includes(workspace + '>[data-sidebar-list-area]{flex:none;margin:0;padding:0;overflow-x:visible;overflow-y:clip;scrollbar-gutter:auto}') &&
        css.includes('[data-dshe-chat-list]{display:flex;flex-direction:column;gap:2px;flex:none}') &&
        !css.includes("max-height:min(max(40cqh,240px)")); }
    { const css = mod.__testing.chatWork.CHAT_CSS;
      check("chat: Chats and Workspaces open and close with a block-size transition, none under reduced motion",
        css.includes("transition:block-size 180ms") && css.includes("interpolate-size:allow-keywords") &&
        /prefers-reduced-motion:reduce\)\{[^@]*\[data-dshe-chat-list\],\[data-dshe-ws-collapsed\][^{]*\{transition:none\}/.test(css));
      check("chat: the touch-size Workspaces chevron keeps its glyph in line with Chats",
        css.includes("[data-dshe-ws-toggle]{width:32px;height:32px;margin-inline:-8px -6px}") &&
        !css.includes('button[aria-haspopup="menu"],[data-dshe-ws-toggle]{width:32px;height:32px}')); }
    check("chat: a crowded row shortens the model name, never the badge", /\[class\*="_tools"\]:has\(\[data-dshe-chat-badge\]\[data-mode="chat"\]\),[^{}]*\{min-width:min-content\}/.test(mod.__testing.chatWork.CHAT_CSS));
    check("chat: Chat composers show the badge instead of the permission picker", mod.__testing.chatWork.CHAT_CSS.includes('[class*="_tools"]:has([data-dshe-chat-badge][data-mode="chat"]) [data-slot="conversation.input.permission"]'));
    badge.dispose(); none.dispose();
    const Picker = view("conversation.hero.workspace");
    let picker;
    const pick = mount(Picker, { open: true, selectedId: "old", anchorRef: { current: {} }, onClose() {},
      renderFactorySlot: (name, input) => { picker = { name, input }; return null; } });
    const nativeOwned = ["useWorkspaces", "useDirectoryFlow", "createWorkspace", "renderSlot", "t"];
    check("chat: the native workspace picker gets none of the props DSH's factory supplies itself (a duplicate blanks the page)", picker.name === "workspace.picker" && nativeOwned.every(name => !Object.hasOwn(picker.input, name)) && picker.input.open);
    check("chat: the picker retains the native anchor, selection and pick handler", picker.input.selectedId === "old" && picker.input.anchorRef.current && typeof picker.input.onPick === "function");
    pick.dispose();
    const mod2 = mod.__testing.chatWork;
    const cw = mod.__testing.chatWork, home = "/home/u/.dsh/chat";
    const sidebarRows = cw.chatRows({
      a: { cwd: home, title: "Older", updatedAt: 1 }, b: { cwd: home, title: "Newer", updatedAt: 5 }, blank: { cwd: home, blank: true, updatedAt: 9 },
      current: { cwd: home, blank: true, updatedAt: 2 }, child: { cwd: home, origin: "subagent", updatedAt: 7 }, gone: { cwd: home, updatedAt: 8 }, work: { cwd: "/w/new", updatedAt: 6 } }, home, "current", ["gone"]);
    check("chat: the sidebar lists Chat conversations newest first, the current new chat on top, without subagents, archived or other blanks", sidebarRows.map(row => row.id).join() === "current,b,a", sidebarRows.map(row => row.id));
    const many = { a: { cwd: home, title: "banana bread", updatedAt: 3 }, b: { cwd: home, title: "Apple pie", updatedAt: 1 }, c: { cwd: home, title: "", updatedAt: 9 },
      d: { cwd: home, title: "apple crumble", updatedAt: 5 }, old: { cwd: home, title: "Archived apple", updatedAt: 7 }, current: { cwd: home, blank: true, updatedAt: 0 } };
    const ids = options => cw.chatRows(many, home, "current", ["old"], options).map(row => row.id).join();
    check("chat: name order is case-insensitive with untitled chats last; the current new chat stays on top", ids({ orderBy: "name" }) === "current,d,b,a,c", ids({ orderBy: "name" }));
    check("chat: search matches titles, ignores case and leaves out the new chat", ids({ query: "APPLE" }) === "d,b", ids({ query: "APPLE" }));
    check("chat: archived filters show, hide or isolate archived chats", ids({}) === "current,c,d,a,b" && ids({ archivedFilter: "show" }) === "current,c,old,d,a,b" && ids({ archivedFilter: "only" }) === "old");
    const items = [{ workspaceId: "w1", path: "/w/one", sessionIds: ["s1"], createdAt: "2026-01-01T00:00:00Z" }, { workspaceId: "w2", path: "/w/two", sessionIds: ["s2"], createdAt: "2026-01-02T00:00:00Z" },
      { workspaceId: "chat", path: home, sessionIds: [], createdAt: "2026-12-01T00:00:00Z" }];
    const byId = { s1: { updatedAt: Date.parse("2026-06-01T00:00:00Z") }, s2: { updatedAt: Date.parse("2026-03-01T00:00:00Z") } };
    const orderCss = cw.workspaceOrderCss(items, byId, home, { orderBy: "updated", groupBy: "workspace" });
    check("chat: in Last updated, workspaces follow their latest conversation (view-only CSS order, Chat left out)", /workspace:w1"\]\){order:0}/.test(orderCss) && /workspace:w2"\]\){order:1}/.test(orderCss) && !orderCss.includes("workspace:chat"), orderCss.slice(-200));
    // Registered recently (bootstrap), but its last conversation is old: the newer conversation elsewhere wins.
    const bootstrapped = [{ workspaceId: "old", path: "/w/old", sessionIds: ["o1", "blank"], createdAt: "2026-11-01T00:00:00Z" }, { workspaceId: "busy", path: "/w/busy", sessionIds: ["b1", "gone"], createdAt: "2026-01-01T00:00:00Z" },
      { workspaceId: "empty", path: "/w/empty", sessionIds: [], createdAt: "2026-02-01T00:00:00Z" }];
    const times = { o1: { updatedAt: Date.parse("2026-03-01T00:00:00Z") }, blank: { blank: true, updatedAt: Date.parse("2026-12-01T00:00:00Z") }, b1: { updatedAt: Date.parse("2026-10-01T00:00:00Z") },
      gone: { updatedAt: Date.parse("2026-12-24T00:00:00Z") } };
    const ranks = cw.workspaceOrderCss(bootstrapped, times, home, { orderBy: "updated", groupBy: "workspace" }, ["gone"]);
    const rankOf = id => Number(new RegExp('workspace:' + id + '"\\]\\){order:(\\d+)}').exec(ranks)?.[1]);
    check("chat: a workspace ranks by its newest real conversation, not when it was added, an opened blank or an archived chat", rankOf("busy") === 0 && rankOf("old") === 1 && rankOf("empty") === 2, ranks.slice(-260));
    check("chat: only a workspace without conversations falls back to when it was added", cw.workspaceRecency(bootstrapped[2], times, new Set()) === Date.parse("2026-02-01T00:00:00Z"));
    check("chat: Manual order and the flat list keep DSH's own order", cw.workspaceOrderCss(items, byId, home, { orderBy: "manual", groupBy: "workspace" }) === "" && cw.workspaceOrderCss(items, byId, home, { orderBy: "updated", groupBy: "flat" }) === "");
    const hiddenCss = cw.chatHiddenCss("ws-chat", ["s1", "s2"]);
    check("chat: the Chat workspace, its overflow row and its conversations are hidden from Workspaces", ['[data-row-key="workspace:ws-chat"]', '[data-row-key="overflow:ws-chat"]', '[data-row-key="session:s1"]', '[data-row-key="session:s2"]'].every(part => hiddenCss.includes(part)) && hiddenCss.endsWith("{display:none!important}") && cw.chatHiddenCss(undefined, []) === "");
    const minute = 60000;
    check("chat: row ages read now, minutes, hours and days", cw.shortAge(10 * minute, 10 * minute + 5000, k => k) === "now" && cw.shortAge(0 + 1, 5 * minute + 1, k => k) === "5m" && cw.shortAge(1, 3 * 60 * minute + 1, k => k) === "3h" && cw.shortAge(1, 2 * 1440 * minute + 1, k => k) === "2d");
    const tt = (key, vars) => key + (vars?.n !== undefined ? ":" + vars.n : "");
    const st = (session, status, n) => cw.chatStatuses(session, status, n, tt).map(x => x.state + "/" + x.label + (x.trailing ? "/" + x.trailing : "")).join();
    check("chat: a working chat shows the running dot; subagents running alone still show it", st({}, { running: true }, 0) === "ongoing/running" && st({}, { running: false }, 3) === "ongoing/subagentsOther:3" && st({ running: true }, undefined, 1) === "ongoing/running,ongoing/subagentsOne:1");
    check("chat: waiting on the user wins, with its short label in place of the time", st({}, { running: true, pendingInteraction: { kind: "question" } }, 0) === "warning/waitingAnswer/compactAnswer" && st({}, { pendingInteraction: { kind: "approval" } }, 2) === "warning/waitingApproval/compactApproval,ongoing/subagentsOther:2");
    check("chat: an unread completion shows the done dot; otherwise idle", st({}, { completionUnread: true }, 0) === "done/completed" && st({}, {}, 0) === "idle/");
    const statusMap = new Map([["c1", { running: true }], ["c2", { running: false }]]);
    check("chat: running subagents are counted from the parent's subagent catalog", cw.runningSubagentCount({ p: { values: { subagentCatalog: [{ id: "c1" }, { id: "c2" }, { id: "c3" }] } } }, { c3: { running: true } }, "p", statusMap) === 2 && cw.runningSubagentCount({}, {}, "p", statusMap) === 0);
    check("chat: while a chat is open, workspace folders are not highlighted", cw.CHAT_CURRENT_CSS.includes('[class*="_folderActive"]'));
    check("chat: only the Chat folder and its subfolders count", mod2.inChatFolder("/home/u/.dsh/chat/x", "/home/u/.dsh/chat") && !mod2.inChatFolder("/home/u/.dsh/chat-old", "/home/u/.dsh/chat") && !mod2.inChatFolder(undefined, "/home/u/.dsh/chat"));
  } finally { globalThis.fetch = originalFetch; if (hadStorage) localStorage.removeItem("dsh-enhanced.last-work-workspace"); else delete globalThis.localStorage; }
}
console.log(failures === 0 ? "\nALL CLIENT TESTS PASSED" : "\n" + failures + " CLIENT TEST(S) FAILED");
process.exit(failures === 0 ? 0 : 1);
