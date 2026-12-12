'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { orderedReads } = require('../src/search/ordered-reads');

test('a slow first read bounds admission and preserves match and skip ordering', async () => {
  const first = Promise.withResolvers(), started = [], effects = [];
  const queue = orderedReads(async file => {
    started.push(file);
    if (!file) await first.promise;
    return () => effects.push(file);
  }, 2 ** 21, () => false);
  const work = (async () => {
    for (let i = 0; i < 8; i++) await queue.push(i);
    await queue.drain();
  })();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2, 3]);
  assert.deepEqual(effects, []);
  first.resolve();
  await work;
  assert.deepEqual(effects, [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('a result limit or cancellation discards later effects including rejected reads', async () => {
  const effects = [];
  const queue = orderedReads(async file => {
    if (file === 1) throw new Error('late');
    return () => effects.push(file);
  }, 1, () => effects.length === 1);
  for (let i = 0; i < 7; i++) await queue.push(i);
  await queue.drain();
  assert.deepEqual(effects, [0]);
});

test('large reads use a single slot and active failures surface', async () => {
  const queue = orderedReads(async () => { throw new Error('read failed'); }, 2 ** 27, () => false);
  await assert.rejects(queue.push('file'), /read failed/);
  await queue.close();
});
