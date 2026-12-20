import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// Run against an installed DSH so this tests its real assembler and process
// grouping, rather than a duplicate implementation of either contract. The
// browser bundles load through a stand-in module loader; React and the UI
// primitives are inert stand-ins, and the store is a minimal observable adapter.
const runtime = process.argv[2] ?? process.env.DSH_INSTALL_DIR;
if (!runtime) throw new Error('Usage: node test/conversation.test.mjs /path/to/dsh-install');

const root = resolve(runtime, 'node_modules/@deepseek-ai') + '/';
const requireHost = createRequire(root + 'package.json');
// The bundles wrap React with __toESM, which reads the prototype for names it
// did not copy, so the prototype answers every name as well.
const anyName = new Proxy({}, { get: (_t, key) => key === 'then' ? undefined : inert() });
const inert = () => { const target = function () {}; return new Proxy(target, {
  get: (t, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : key === 'prototype' ? t.prototype : inert(),
  getPrototypeOf: () => anyName, apply: () => inert(), construct: () => inert() }); };
const store = {
  notifySubscribers: listeners => { for (const listener of listeners) listener(); },
  createSnapshotStore: initial => {
    let value = initial;
    const listeners = new Set();
    return { getSnapshot: () => value, set: next => { value = next; for (const listener of listeners) listener(); },
      subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); } };
  }
};
const modules = { zod: requireHost('zod'), '@deepseek-ai/cordis': await import(requireHost.resolve('@deepseek-ai/cordis')),
  '@deepseek-ai/dsh-client-store': new Proxy(store, { get: (t, key) => key in t ? t[key] : inert() }) };
const bundles = new Map();
const bundleLoader = { __ModuleLoader__: { load: spec => bundles.set(spec.id, spec) } };
for (const name of ['dsh-client-ui-conversation', 'dsh-client-ui-chat', 'dsh-client-ui-deliverables']) new Function('window', readFileSync(root + name + '/lib/client.js', 'utf8'))(bundleLoader);
const instantiate = id => bundles.get(id).factory(name => modules[name] ?? inert());
const Assembler = instantiate('@deepseek-ai/dsh-client-ui-conversation').ConversationNodeAssembler;
assert.equal(typeof Assembler, 'function', 'DSH exports its conversation assembler');
// The chat plugin registers its process grouping through uiConversation.groups.
const groupDefinitions = [], chatEventDefinitions = [];
const chatConversation = { groups: { register: definition => groupDefinitions.push(definition) },
  events: { register: definition => chatEventDefinitions.push(definition), registerFallback: () => {} } };
instantiate('@deepseek-ai/dsh-client-ui-chat').apply(new Proxy({}, { get: (_t, key) => key === 'uiConversation'
  ? new Proxy({}, { get: (_u, part) => chatConversation[part] ?? inert() }) : inert() }));
assert(chatEventDefinitions.some(definition => definition.kind === 'input-message'), 'DSH chat registers its message rows');
const processGroupDefinition = groupDefinitions.find(definition => definition.kind === 'process-groups');
assert(processGroupDefinition, 'DSH chat registers its process grouping');
const definitions = [];
let continuationDefinition;
let presentedImages;
let presentedMedia;
let inlinePresentedAudio;
const uiScope = { uiConversation: { events: { register: definition => definitions.push(definition) } },
  slots: { inject: (_slot, callback) => callback(), register: (spec, view) => {
    if (spec.id === 'dsh-enhanced.presented-images') presentedImages = view;
    if (spec.id === 'dsh-enhanced.presented-media') presentedMedia = view;
    if (spec.key === 'dsh-enhanced-audio-delivery') inlinePresentedAudio = view;
  } } };
const loader = { load: spec => {
  const plugin = spec.factory(name => {
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return {
      MarkdownText: 'markdown',
      useMarkdownDelegate: () => ({ fileImages: { resolve: path => '/api/file?path=' + encodeURIComponent(path) } }),
    };
    if (name === 'react-dom') return {};
    assert.equal(name, 'react'); return {
      createElement: (type, props, ...children) => ({ type, props, children }),
      useSyncExternalStore: (_, read) => read(),
      useState: value => [value, () => {}],
    };
  });
  continuationDefinition = plugin.__testing.continuationDefinition;
  plugin.apply({ ...uiScope, get: () => undefined, inject: (deps, callback) => { if (deps.join() === 'uiConversation') callback(uiScope); } });
} };
new Function('window', readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'))({ __ModuleLoader__: loader });
assert.deepEqual(definitions.map(d => d.kind).sort(), [
  'dsh-enhanced-audio-delivery', 'dsh-enhanced-cache', 'dsh-enhanced-last-delivery-question', 'dsh-enhanced-restart'
]);
const rawDefinition = definitions.find(item => item.kind === 'dsh-enhanced-restart');
const definition = { ...rawDefinition, match: event => rawDefinition.match[event.type]?.(event) ?? null };
const events = { entries: () => [definition], fallbackEntry: () => undefined };
let publishedTimeline;
const view = { target: 'chat', create: () => {
  let nodes = [];
  return { empty: [], replace: input => { publishedTimeline = input.timeline; nodes = input.nodes; return nodes; },
    apply: input => { publishedTimeline = input.timeline; const indexed = new Map(nodes.map(node => [node.key, node]));
      for (const node of input.upserts) indexed.set(node.key, node);
      nodes = [...indexed.values()]; return nodes; } };
} };
const views = { entries: () => [view] };
const entry = (type, seq, data, surfaceOp) => ({ type: 'session-event', event: { type, seq, time: seq, data, ...(surfaceOp ? { surfaceOp } : {}) } });
const start = entry('turn/start', 1, { turn: 1 });
const step = entry('step/start', 2, { turn: 1, step: 1 });
const offer = entry('tool/ptc-dispatch', 4, { rootCallId: 'run-code', parentCallId: 'run-code', subCallId: 'offer', name: 'restart_dsh', arguments: { reason: 'nested restart' }, content: [{ type: 'text', text: 'Restart request 00000000-0000-4000-8000-000000000099 (host 4242/1700000000000)' }] });
const assembler = new Assembler(events, views);
assembler.replaceWindow([start, step, offer], false);
assembler.activateTarget('chat');
assembler.flush();
let nodes = assembler.snapshot('chat');
assert.equal(nodes.length, 1);
assert.equal(nodes[0].groupTree, 'turn');
assert.equal(nodes[0].location.turn.turn, 1);
assert.equal(nodes[0].data.block.call.argsRaw, JSON.stringify({ reason: 'nested restart' }));
const key = nodes[0].key;
assembler.replaceWindow([start, step, offer], false);
assembler.flush();
assert.equal(assembler.snapshot('chat')[0].key, key);
const other = new Assembler(events, views);
other.replaceWindow([start, step], false);
other.activateTarget('chat');
other.flush();
assert.equal(other.snapshot('chat').length, 0);
assembler.append(entry('tool/call', 5, { callId: 'direct', name: 'restart_dsh', arguments: JSON.stringify({ reason: 'native restart' }), turn: 1, step: 1 }));
assembler.flush();
assert.equal(assembler.snapshot('chat').length, 2);
assembler.append(entry('tool/result', 6, { turn: 1, step: 1, message: { source: { callId: 'direct' }, content: offer.event.data.content } }, 'append'));
assembler.flush();
const direct = assembler.snapshot('chat').find(node => node.id === 'direct');
assert.equal(direct.data.block.kind, 'tool-result');
assert.equal(direct.data.block.call.argsRaw, JSON.stringify({ reason: 'native restart' }));
assembler.append(entry('tool/result', 7, { turn: 1, step: 1, message: { source: { callId: 'unrelated' }, content: offer.event.data.content } }, 'append'));
assembler.flush();
assert.equal(assembler.snapshot('chat').length, 2);
console.log('PASS actual DSH assembler: nested and native calls, live updates, location, stable history replay, session isolation, unrelated result filtering');

// Replay the failure with the native deliverables and closing-turn projections.
const deliverableDefinitions = [];
instantiate('@deepseek-ai/dsh-client-ui-deliverables').apply(new Proxy({}, {
  get: (_target, key) => key === 'uiConversation'
    ? { events: { register: def => deliverableDefinitions.push(def) } }
    : inert(),
}));
assert.equal(deliverableDefinitions.length, 1);
const nativeImageEvents = {
  entries: () => [...chatEventDefinitions, ...deliverableDefinitions, ...definitions].map(def => typeof def.match === 'function' ? def : {
    ...def, match: event => def.match[event.type]?.(event) ?? null,
  }),
  fallbackEntry: () => undefined,
};
const imageAssembler = new Assembler(nativeImageEvents, views);
const imagePath = '/workspace/result.png';
const videoPath = '/workspace/final/finished.mp4';
const audioPath = '/workspace/narration.wav';
const presented = entry('deliverables/presented', 3, { turn: 1, callId: 'presented-media', files: [{ path: imagePath }, { path: videoPath }, { path: audioPath }] });
const ended = entry('turn/end', 5, { turn: 1, reason: { kind: 'completed' } });
function replayImageReply(text) {
  const reply = entry('assistant/message', 4, { turn: 1, step: 1, message: {
    id: 'image-reply', source: { kind: 'llm', provider: 'test', model: 'test' }, content: [{ type: 'text', text }],
  }, stream: [] }, 'append');
  imageAssembler.replaceWindow([start, step, presented, reply, ended], false);
  imageAssembler.activateTarget('chat'); imageAssembler.flush();
  const turn = publishedTimeline.turns.get(1);
  assert.equal(turn.data.get('turn-tail').closing.blocks[0].text, text);
  return presentedImages({ turn });
}
assert.equal(replayImageReply('[Result](' + imagePath + ')').children[0].props.file.path, imagePath);
assert.equal(replayImageReply('![Result](' + imagePath + ')'), null);
console.log('PASS actual DSH replay: the declared image gets a preview only when the closing reply omits it');
const mediaTurn = publishedTimeline.turns.get(1);
const [preview, audioPreview] = presentedMedia({ sessionId: 'session-video', turn: mediaTurn }).children;
assert.equal(preview.props.sessionId, 'session-video');
assert.equal(preview.props.file.path, videoPath);
assert.equal(preview.props.file.seq, 3);
assert.equal(preview.props.file.index, 1);
assert.equal(audioPreview.props.file.path, audioPath);
assert.equal(audioPreview.props.file.seq, 3);
assert.equal(audioPreview.props.file.index, 2);
console.log('PASS actual DSH replay: declared audio and video use their saved event sequences and file indexes');

const ask = entry('tool/call', 4, { turn: 1, step: 1, callId: 'choose-audio', name: 'ask_user_question', arguments: '{}' });
const endReview = entry('turn/end', 6, { turn: 1, reason: { kind: 'completed' } });
const review = new Assembler(nativeImageEvents, views);
const readInline = () => {
  review.activateTarget('chat'); review.flush();
  const node = review.snapshot('chat').find(node => node.kind === 'dsh-enhanced-audio-delivery');
  assert.equal(node.anchorSeq, 3);
  assert.equal(node.groupTree, 'turn');
  return inlinePresentedAudio({ sessionId: 'session-review', node, useChat: select => select({ timeline: publishedTimeline }) });
};
review.replaceWindow([start, step, presented], false);
assert.equal(readInline().children[0].props.file.path, audioPath, 'audition is available during the running turn');
review.replaceWindow([start, step, presented, ask, endReview], false);
assert.equal(readInline().children[0].props.file.index, 2, 'the audition keeps its position on replay before the follow-up question');
const footer = presentedMedia({ sessionId: 'session-review', turn: publishedTimeline.turns.get(1) });
assert.deepEqual(footer.children.map(child => child.props.file.path), [videoPath], 'the footer does not repeat audio heard by the question');
review.replaceWindow([start, step, presented, ended], false);
assert.equal(readInline(), null, 'a completed turn without a follow-up displays its audio in the footer only');
console.log('PASS live and reloaded audio previews appear before questions without duplicating the completed footer');

const grouping = processGroupDefinition;
const restart = nodes[0];
const code = { key: 'code-node', kind: 'tool-call', anchorSeq: 3, visibility: 'visible', location: restart.location,
  data: { root: { kind: 'tool-result', callId: 'run-code', call: { name: 'run_code', argsRaw: '{}' }, content: [], subCalls: [], isError: false } } };
const order = [code.key, restart.key];
const byKey = new Map([[code.key, code], [restart.key, restart]]);
const input = { kind: 'replace', order, timeline: { turns: new Map([[1, { status: 'closed' }]]) },
  readNode: key => byKey.get(key), readTurn: () => order,
  readPosition: key => ({ turn: 1, previous: key === restart.key ? code.key : undefined, next: key === code.key ? restart.key : undefined }) };
let state = grouping.create();
state = grouping.update({ state }, input);
const grouped = grouping.buildGroups({ state });
assert.ok(grouped.entries.some(entry => entry.kind === 'node' && entry.key === restart.key));
assert.ok(grouped.entries.some(entry => entry.kind === 'group'));
assert.ok(!grouped.groups.snapshots.some(group => group.members.some(member => member.key === restart.key)));
console.log('PASS actual DSH process grouping: collapsed code has a separate root-level restart row');

// The same native assembler publishes the continuation turn-data on a
// visible sibling node, with live and restored history giving the same value.
const continuationEvents = { entries: () => [definition, continuationDefinition], fallbackEntry: () => undefined };
const resumeAssembler = new Assembler(continuationEvents, views);
const partial = entry('assistant/message', 8, { turn: 1, step: 1, interrupted: true,
  message: { id: 'partial-message', content: [{ type: 'text', text: 'unfinished answer' }] }, stream: [] }, 'append');
const stopped = entry('turn/end', 9, { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } });
const window = [start, step, offer, partial, stopped];
const readResume = () => resumeAssembler.snapshot('chat')[0].location.turn.data.get('dsh-enhanced-continuation');
resumeAssembler.replaceWindow(window, false); resumeAssembler.activateTarget('chat'); resumeAssembler.flush();
assert.equal(readResume().messageId, 'partial-message'); assert.equal(readResume().eligible, true);
resumeAssembler.replaceWindow(window, false); resumeAssembler.flush(); assert.equal(readResume().eligible, true);
const complete = entry('assistant/message', 10, { turn: 1, step: 2, message: { id: 'complete-message', content: [{ type: 'text', text: 'done' }] }, stream: [{ type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: 'stop' } } }] }, 'append');
resumeAssembler.append(complete); resumeAssembler.append(entry('turn/end', 11, { turn: 1, reason: { kind: 'max-tokens' } })); resumeAssembler.flush();
assert.equal(readResume().eligible, false, 'sticky turn ending must not make a completed final answer continuable');
resumeAssembler.replaceWindow([start, step, offer, { ...partial, event: { ...partial.event, data: { ...partial.event.data, interrupted: undefined, stream: [{ type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: 'max-tokens' } } }] } } }, entry('turn/end', 9, { turn: 1, reason: { kind: 'max-tokens' } })], false); resumeAssembler.flush();
assert.equal(readResume().eligible, true);
console.log('PASS actual DSH assembler: stopped and output-limited turn data survives replay; completed replies under a sticky max-tokens turn do not offer Continue');

// User input has no turn field, and a failed request has no assistant message.
// Check the real assembler's cross-turn publication and replay, including the
// same latest-turn window used after a remote reconnect or host restart.
const failureWindow = [
  start, step, offer, partial, stopped,
  entry('turn/start', 12, { turn: 2 }), entry('step/start', 13, { turn: 2, step: 1 }),
  entry('user/message', 14, { id: 'failed-input', source: { kind: 'user' }, content: [{ type: 'text', text: 'Continue' }] }, 'append'),
  entry('user/message', 15, { id: 'clock', source: { kind: 'time-context' }, content: [] }, 'append'),
  entry('assistant/attempt', 16, { turn: 2, step: 1, stream: [{ type: 'chunk', chunk: { type: 'usage', usage: { outputTokens: 0 } } },
    { type: 'chunk', chunk: { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'unavailable' } } } }] }),
  entry('turn/end', 17, { turn: 2, reason: { kind: 'error', error: { code: 'SERVER', message: 'unavailable' } } })
];
const readLatest = () => publishedTimeline.turns.get(2).data.get('dsh-enhanced-continuation');
resumeAssembler.replaceWindow(failureWindow.slice(0, -1), false); resumeAssembler.flush();
assert(!readLatest()?.eligible);
resumeAssembler.append(failureWindow.at(-1)); resumeAssembler.flush();
assert.equal(readLatest().messageId, 'failed-input'); assert.equal(readLatest().eligible, true);
for (const history of [failureWindow, failureWindow.slice(5)]) {
  resumeAssembler.replaceWindow(history, false); resumeAssembler.flush();
  assert.equal(readLatest().messageId, 'failed-input'); assert.equal(readLatest().eligible, true);
}
const dirtyAttempt = { ...failureWindow[9], event: { ...failureWindow[9].event, data: { ...failureWindow[9].event.data,
  stream: [{ type: 'chunk', chunk: { type: 'reasoning-delta', text: 'partial thinking' } }, ...failureWindow[9].event.data.stream] } } };
resumeAssembler.replaceWindow([...failureWindow.slice(0, 9), dirtyAttempt, failureWindow.at(-1)], false); resumeAssembler.flush(); assert.equal(readLatest().eligible, false);
resumeAssembler.replaceWindow([...failureWindow.slice(0, -1), entry('tool/result', 16.5, { turn: 2, step: 1 }), failureWindow.at(-1)], false); resumeAssembler.flush(); assert.equal(readLatest().eligible, false);
resumeAssembler.replaceWindow([...failureWindow.slice(0, -1), entry('user/message', 16.5, { id: 'new-input', source: { kind: 'user' }, content: [] }, 'append'), failureWindow.at(-1)], false); resumeAssembler.flush(); assert.equal(readLatest().eligible, false);
console.log('PASS actual DSH assembler: empty provider failure retains Play through live updates, cross-turn history, latest-window reload and reconnect; partial output, tools and ambiguous inputs decline it');

// Continue notices in DSH's own chat rows. A notice claimed from the next-turn
// inbox wakes the Turn and is a Turn-trigger row whose header names no source;
// its node key (the row's data-chat-node-key) ends with the message id, which
// is how the client finds it. A notice that wakes nothing is a context row
// labelled with its source kind.
// The registry routes a match table by event type; this stand-in calls it directly.
const routed = definition => typeof definition.match === 'function' ? definition : { ...definition, match: event => definition.match[event.type]?.(event) ?? null };
const chatAssembler = new Assembler({ entries: () => [...chatEventDefinitions.map(routed), continuationDefinition], fallbackEntry: () => undefined }, views);
const notice = (seq, id) => entry('user/message', seq, { id, source: { kind: 'dsh-enhanced-continuation', form: 'notice', summary: 'Continue unfinished reply' },
  content: [{ type: 'text', text: 'Continue the interrupted reply.' }] }, 'append');
const inboxSplice = (seq, splice) => entry('agent/inbox/spliced', seq, { target: 'next-turn', ...splice });
chatAssembler.replaceWindow([
  inboxSplice(20, { start: 0, removedCount: 0, inserted: [{ id: 'notice-wakes', source: { kind: 'dsh-enhanced-continuation' } }] }),
  inboxSplice(21, { start: 0, removedCount: 1, inserted: [] }),
  entry('turn/start', 22, { turn: 2 }), entry('step/start', 23, { turn: 2, step: 1 }), notice(24, 'notice-wakes'),
  notice(25, 'notice-context')
], false);
chatAssembler.activateTarget('chat'); chatAssembler.flush();
const chatNodes = chatAssembler.snapshot('chat');
const waking = chatNodes.find(node => node.key.endsWith('notice-wakes'));
assert.equal(waking?.kind, 'turn-trigger', JSON.stringify(chatNodes.map(node => [node.kind, node.key])));
assert.equal(waking.data.source.kind, 'dsh-enhanced-continuation');
const contextRow = chatNodes.find(node => node.key.endsWith('notice-context'));
assert.equal(contextRow?.kind, 'context'); assert.equal(contextRow.data.producer.label, 'dsh-enhanced-continuation');
assert.equal(chatNodes.filter(node => ['notice-wakes', 'notice-context'].some(id => node.key.endsWith(id))).length, 2, 'one row per notice');
console.log('PASS actual DSH chat rows: a Continue notice that wakes a Turn is a Turn-trigger keyed by its message id; one that does not is a context row labelled with its source');
