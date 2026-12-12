'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { modalMessage } = require('../src/ui/modal-state');
const row = id => ({ id, uri: 'file:///sample', lineText: id, diskBaseline: 'private' });
const metadata = { id: 'search', generation: 1, actionBinding: null };
test('modal navigation and streaming send only added or replaced rows', () => {
  const delivery = { clientId: 'one', sequence: 0 };
  const rows = [row('a'), row('b')];
  const initial = modalMessage(delivery, metadata, rows);
  assert.equal(initial.sequence, 1);
  assert.equal(initial.state.results.length, 2);
  assert.ok(!('diskBaseline' in initial.state.results[0]));
  rows.push(row('c'));
  const next = modalMessage(delivery, { ...metadata, selectedId: 'b' }, rows);
  assert.equal(next.sequence, 2);
  assert.equal(next.delta.length, 2);
  assert.equal(next.delta.append[0].id, 'c');
  assert.equal(next.state.results, undefined);
  assert.equal(initial.state.results.length, 2);
  assert.deepEqual(modalMessage(delivery, metadata, rows).delta, { length: 3, append: [], edits: [] });
  const changed = rows.map(item => item.id === 'b' ? { ...item, pending: true } : item);
  const { delta } = modalMessage(delivery, metadata, changed);
  assert.equal(delta.edits.length, 1);
  assert.equal(delta.edits[0][0], 1);
  assert.equal(delta.edits[0][1].pending, true);
  assert.ok(!('diskBaseline' in delta.edits[0][1]));
});

test('new approvals, order, generation, truncation and missing bases force full delivery', () => {
  const rows = [row('a'), row('b')];
  for (const [state, next] of [
    [{ ...metadata, actionBinding: { snapshotToken: 'fresh' } }, rows],
    [metadata, [...rows].reverse()], [{ ...metadata, generation: 2 }, rows], [metadata, []]
  ]) {
    const delivery = { clientId: 'one', sequence: 0 };
    modalMessage(delivery, metadata, rows);
    assert.equal(modalMessage(delivery, state, next).state.results.length, next.length);
    delivery.rows = undefined;
    assert.ok(modalMessage(delivery, state, next).state.results);
  }
});

test('each modal panel has its own base and a failed post triggers a full snapshot', async () => {
  const { SearchController } = require('../src/controller');
  const controller = Object.create(SearchController.prototype);
  const messages = [[], []];
  const panels = messages.map((out, index) => ({ webview: { postMessage(message) {
    out.push(message);
    return Promise.resolve(index !== 0 || out.length > 1);
  } } }));
  const session = { ...metadata, mode: 'find', panels: new Set(panels), results: [row('a')] };
  controller.modalDeliveries = new WeakMap(panels.map((panel, i) =>
    [panel, { clientId: 'client-' + i, sequence: 0 }]));
  controller.configuration = () => ({ get: (_key, fallback) => fallback });
  controller.notify(session);
  await Promise.resolve();
  controller.notify(session);
  assert.equal(messages[0][1].state.results.length, 1);
  assert.equal(messages[1][1].delta.length, 1);
  assert.equal(messages[1][1].clientId, 'client-1');
  assert.equal(messages[1][1].sequence, 2);
});
