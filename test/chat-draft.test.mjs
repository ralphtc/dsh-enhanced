// Run the actual plugin's new-session navigation against DSH's installed
// Lexical-backed input shells. No model calls, production sessions, or uploads.
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const require = createRequire(import.meta.url);
const plain = value => JSON.parse(JSON.stringify(value));
function store(initial) {
	let value = initial;
	const listeners = new Set();
	return { getSnapshot: () => value, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
		set(next) { value = next; for (const fn of listeners) fn(); }, update(fn) { fn(value); for (const listener of listeners) listener(); } };
}
const React = { createElement: (type, props, ...children) => ({ type, props, children }), createContext: value => ({ value }), memo: value => value, forwardRef: value => value,
	useRef: value => ({ current: value }), useState: value => [typeof value === "function" ? value() : value, () => {}],
	useMemo: fn => fn(), useCallback: fn => fn, useEffect() {}, useImperativeHandle() {},
	useSyncExternalStore(subscribe, snapshot) { subscribe(() => {}); return snapshot(); } };
const primitives = { formatQuoteText: text => text.split("\n").map(line => "> " + line).join("\n") };
const dependencies = { react: React, "react-dom": {}, "@deepseek-ai/dsh-client-ui-primitives/client": primitives,
	"react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
	zod: require("zod"), "@deepseek-ai/cordis": { Service: class {} }, "@deepseek-ai/dsh-client-store": { createSnapshotStore: store, defineStore: value => value } };
function bundle(path, expose = "") {
	let row;
	const source = readFileSync(path, "utf8");
	assert(source.includes("return module.exports"));
	const context = { window: { __ModuleLoader__: { load: value => { row = value; } } }, console,
		setTimeout, clearTimeout, queueMicrotask, AbortController, AbortSignal, TextEncoder, TextDecoder, URL, performance,
		fetch: async () => ({ json: async () => ({ ok: true, path: "/dsh/chat" }) }) };
	vm.runInNewContext(source.replace("return module.exports", expose + ";return module.exports"), context, { filename: String(path) });
	return row.factory(name => dependencies[name] ?? {});
}
const nativeRoot = dirname(require.resolve("@deepseek-ai/dsh-client-ui-conversation/package.json"));
const { SessionInputShell } = bundle(join(nativeRoot, "lib/client.js"), "exports.__test={SessionInputShell}").__test;
const plugin = bundle(new URL("../lib/client.js", import.meta.url));
const { createDraftNavigation } = plugin.__testing.chatWork;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function fixture() {
	const records = new Map(), opened = [], rebound = [], connected = [], selected = [], refs = new Map();
	let generation, count = 0;
	const selection = store({ sessionId: "work" });
	const add = (id, model = { provider: "fixture", model: "chosen", reasoningEffort: "high" }) => {
		const shell = new SessionInputShell({ actx: {}, defaultSink: async () => ({ kind: "success" }),
			inputTriggers: () => ({ lexicon: store(new Map()), track() {},
				resolveClaim: async token => ({ name: token.slice(1), token: token + " ", submit: async () => ({ kind: "success" }) }) }),
			commandAttachments: { serialize: async () => [], release() {}, unsupportedNotice: () => "" } });
		const projections = { agentPreset: "code", modelSelection: { next: model } };
		const directory = { store: store({ current: model, status: "ready" }), async select(value) {
			selected.push([id, plain(value)]);
			if (f.selectGate) await f.selectGate.promise;
			if (f.modelFailure) return { ok: false, error: { message: "model unavailable" } };
			directory.store.set({ current: value, status: "ready" }); projections.modelSelection = { next: value }; return { ok: true };
		} };
		const record = { shell, projections, directory, blank: true };
		record.binding = { ctx: { id }, session: { getSnapshot: () => ({ blank: record.blank }), projections: { faceOf: key => ({ getSnapshot: () => projections[key] }) } } };
		records.set(id, record); return record;
	};
	const scope = {
		layout: { beginNavigation() { generation?.abort(); generation = new AbortController(); return generation.signal; } },
		sessions: { binding: id => records.get(id)?.binding,
			async using(id, _options, fn) { refs.set(id, (refs.get(id) ?? 0) + 1); try { return await fn({ binding: records.get(id).binding }); } finally { refs.set(id, refs.get(id) - 1); } },
			async create(options) { const id = "fresh-" + ++count; add(id); connected.push(["fresh", options]); return id; } },
		uiWorkspace: { selection, async connectWorkspace(workspaceId, options) {
			connected.push([workspaceId, options]); if (f.connectGate) await f.connectGate.promise;
			if (f.connectFailure) throw new Error("connection failed"); return workspaceId;
		}, openSession(id) { opened.push(id); selection.set({ sessionId: id }); }, startSession(id) { opened.push(id); } },
		conversation: { input: { for: ctx => records.get(ctx.id).shell }, rebindDraftFiles(id, ids, upload) { rebound.push([id, [...ids], upload]); } },
		modelDirectories: { directoryFor: id => records.get(id).directory },
	};
	const f = { scope, records, add, opened, rebound, connected, selected, refs, selection,
		dispose() { f.nav.dispose(); for (const record of records.values()) record.shell.dispose(); } };
	f.nav = createDraftNavigation(scope); add("work"); add("chat", { provider: "fixture", model: "default" }); return f;
}

{
	const f = fixture();
	try {
		const from = f.records.get("work").shell;
		from.setDraft({ text: "Inspect /w/app.js", references: [{ source: "files", ref: "/w/app.js", label: "app.js", appearance: "file", clipboardText: "/w/app.js", offset: 8, length: 9 }] });
		assert(from.insertQuote("Quoted\nsecond line", { label: "Selected code", title: "app.js" }));
		assert(from.addAttachments(["image-1", "file-1"]));
		const document = plain(from.draftSnapshot);
		assert.equal(document.references.length, 1); assert.equal(document.quotes.length, 1);
		assert.equal(await f.nav.move("work", "chat"), true);
		const chat = f.records.get("chat").shell;
		assert.deepEqual(plain(chat.draftSnapshot), document);
		assert.deepEqual(plain(chat.state.getSnapshot().attachmentIds), ["image-1", "file-1"]);
		assert.equal(from.state.getSnapshot().draft, ""); assert.equal(from.state.getSnapshot().attachmentIds.length, 0);
		assert.deepEqual(f.selected[0], ["chat", { provider: "fixture", model: "chosen", reasoningEffort: "high" }]);
		assert.deepEqual(plain(f.connected[0]), ["chat", { agentPreset: "code" }]);
		assert.equal(await f.nav.move("chat", "work"), true);
		assert.deepEqual(plain(from.draftSnapshot), document);
		assert.deepEqual(f.opened, ["chat", "work"]);
		assert.deepEqual(f.rebound, [["chat", ["image-1", "file-1"], true], ["work", ["image-1", "file-1"], true]]);
		assert([...f.refs.values()].every(value => value === 0));
		console.log("PASS real DSH inputs round-trip text, references, quotes and ordered attachments; model, effort and preset follow; references release");
	} finally { f.dispose(); }
}
{
	const f = fixture();
	try {
		const source = f.records.get("work").shell;
		source.setDraft({ text: "/goal Build a game", references: [], command: { token: "/goal " } }); await tick();
		assert.equal(source.state.getSnapshot().phase, "claimed");
		assert.equal(await f.nav.move("work", "chat"), true); await tick();
		const target = f.records.get("chat").shell;
		assert.equal(target.state.getSnapshot().phase, "claimed");
		assert.equal(target.draftSnapshot.command.token, "/goal ");
		assert.equal(target.state.getSnapshot().draft, "/goal Build a game");
		console.log("PASS a claimed /goal command survives the move using DSH's own command restoration");
	} finally { f.dispose(); }
}
{
	const f = fixture();
	try {
		f.records.get("work").shell.setDraft("my current prompt");
		f.records.get("chat").shell.setDraft("another unsent prompt");
		assert.equal(await f.nav.move("work", "chat"), true);
		assert.equal(f.records.get("chat").shell.state.getSnapshot().draft, "another unsent prompt");
		assert.equal(f.records.get("fresh-1").shell.state.getSnapshot().draft, "my current prompt");
		assert.deepEqual(f.opened, ["fresh-1"]);
		console.log("PASS an occupied destination keeps its own draft; the moving prompt gets a separate blank");
	} finally { f.dispose(); }
}
for (const failure of ["connectFailure", "modelFailure"]) {
	const f = fixture();
	try {
		f.records.get("work").shell.setDraft("keep this"); f[failure] = true;
		await assert.rejects(f.nav.move("work", "chat"));
		assert.equal(f.records.get("work").shell.state.getSnapshot().draft, "keep this");
		assert.deepEqual(f.opened, []); assert.equal(f.nav.state.getSnapshot(), false);
		assert([...f.refs.values()].every(value => value === 0));
		console.log("PASS " + failure + " keeps the source prompt and releases the busy state and session references");
	} finally { f.dispose(); }
}
for (const interruption of ["navigate", "dispose", "edit"]) {
	const f = fixture();
	try {
		f.records.get("work").shell.setDraft("original"); f.connectGate = deferred();
		const moving = f.nav.move("work", "chat"); await tick();
		assert.equal(f.nav.state.getSnapshot(), true);
		assert.equal(await f.nav.move("work", "chat"), false, "double clicks do not create duplicate sessions");
		if (interruption === "navigate") { f.scope.layout.beginNavigation(); f.selection.set({ sessionId: "elsewhere" }); }
		if (interruption === "dispose") f.nav.dispose();
		if (interruption === "edit") f.records.get("work").shell.setDraft("edited while connecting");
		f.connectGate.resolve();
		assert.equal(await moving, interruption === "edit");
		assert.equal(f.records.get(interruption === "edit" ? "chat" : "work").shell.state.getSnapshot().draft, interruption === "edit" ? "edited while connecting" : "original");
		if (interruption !== "edit") assert.deepEqual(f.opened, []);
		console.log("PASS pending transfer handles " + interruption + " without stale navigation or lost edits");
	} finally { f.dispose(); }
}
for (const race of ["destination", "model", "submission"]) {
	const f = fixture();
	try {
		f.records.get("work").shell.setDraft("keep original"); f.selectGate = deferred();
		const moving = f.nav.move("work", "chat"); await tick();
		if (race === "destination") f.records.get("chat").shell.setDraft("a new destination edit");
		if (race === "model") f.records.get("work").directory.store.set({ current: { provider: "fixture", model: "new choice" }, status: "ready" });
		if (race === "submission") f.records.get("work").blank = false;
		f.selectGate.resolve(); await assert.rejects(moving);
		assert.equal(f.records.get("work").shell.state.getSnapshot().draft, "keep original");
		assert.deepEqual(f.opened, []);
		console.log("PASS concurrent " + race + " changes cannot overwrite drafts or move a submitted conversation");
	} finally { f.dispose(); }
}
{
	// Exercise the native picker implementation, not a replica of its menu/filter.
	const root = dirname(require.resolve("@deepseek-ai/dsh-client-ui-workspace/package.json"));
	const { WorkspacePickerFactory } = bundle(join(root, "lib/client.js"), "exports.__test={WorkspacePickerFactory}").__test;
	const snapshot = { phase: "ready", items: [
		{ workspaceId: "internal", title: "Chat", path: "/dsh/chat" },
		{ workspaceId: "nested", title: "Notes", path: "/dsh/chat/notes" },
		{ workspaceId: "project", title: "Project", path: "/projects/game" },
		{ workspaceId: "real-chat", title: "Chat", path: "/projects/Chat" },
	] };
	const entries = [], disposers = [];
	const scope = { effect(fn) { const dispose = fn(); if (dispose) disposers.push(dispose); },
		locale: { register() {} }, sessions: { list: store({ byId: {} }) }, workspaces: { list: store(snapshot) },
		uiWorkspace: { selection: store({}) }, slots: { inject(_key, fn) { fn(); }, register(spec, view) { entries.push([spec, view]); } } };
	plugin.apply({ slots: scope.slots, inject(deps, fn) { if (deps.includes("uiWorkspace")) fn(scope); } });
	const Picker = entries.find(([spec]) => spec.name === "conversation.hero.workspace")[1];
	let input;
	const props = { open: true, selectedId: "project", anchorRef: { current: {} }, onClose() {},
		renderFactorySlot(name, value) { assert.equal(name, "workspace.picker"); input = value; return null; } };
	Picker(props); await tick(); Picker(props);
	// The workspace factory rejects duplicate slot inputs.
	const rendererRoot = dirname(require.resolve("@deepseek-ai/dsh-client-ui-renderer/package.json"));
	const rendererSource = readFileSync(join(rendererRoot, "lib/client.js"), "utf8");
	const overlapStart = rendererSource.indexOf("function assertNoPropOverlap("), overlapEnd = rendererSource.indexOf("function factoryKit(", overlapStart);
	const overlapSource = overlapStart >= 0 && overlapEnd > overlapStart ? rendererSource.slice(overlapStart, overlapEnd) : undefined;
	assert(overlapSource, "DSH's factory prop-overlap check was found");
	const assertNoPropOverlap = vm.runInNewContext(`(${overlapSource})`, { SlotAssemblyError: Error, Object });
	let flow;
	const provided = { useWorkspaces: select => select(snapshot), useDirectoryFlow: () => true,
		renderSlot(name, owner) { flow = { name, owner }; }, createWorkspace() {}, t: key => key };
	assertNoPropOverlap("factory 'workspace.picker' occurrence", provided, input);
	assert.throws(() => assertNoPropOverlap("factory 'workspace.picker' occurrence", provided, { ...input, useWorkspaces: provided.useWorkspaces }), /duplicate prop 'useWorkspaces'/);
	const element = WorkspacePickerFactory({ ...provided, ...input });
	const rendered = element.type(element.props);
	const menu = rendered.props.children[0];
	assert.deepEqual(plain(menu.props.items.map(item => item.id)), ["internal", "nested", "project", "real-chat"]);
	assert.equal(menu.props.search.label, "picker.search");
	assert.equal(menu.props.footer[0].id, "::add-workspace");
	assert.equal(flow.name, "workspace.picker.directoryFlow");
	assert.equal(snapshot.items.length, 4, "the registry is not mutated");
	assert.equal(menu.props.selectedId, "project");
	for (const dispose of disposers.reverse()) dispose();
	console.log("PASS native picker gets no duplicate of DSH's own props (no SlotAssemblyError), keeps search, selection and the native Add workspace flow");
}
