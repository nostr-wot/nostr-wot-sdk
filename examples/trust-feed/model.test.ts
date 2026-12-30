import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadFeed } from './model.ts';

test('changing depth changes the trust results without dropping either author', async () => {
  const shallow = await loadFeed(1, false);
  const deep = await loadFeed(2, false);
  assert.deepEqual(shallow.map(row => row.name), ['Bob', 'Carol']);
  assert.deepEqual(shallow.map(row => row.result.status), ['found', 'unreached']);
  assert.deepEqual(deep.map(row => row.result.status === 'found' && row.result.hops), [1, 2]);
  assert.deepEqual(shallow.map(row => row.text), deep.map(row => row.text));
  assert.match(deep[0]!.text, /relay/);
  assert.match(deep[1]!.text, /phones/);
});

test('a simulated outage preserves the local feed and leaves the next graph intact', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network access'); });
  const [offline, online] = await Promise.all([loadFeed(2, true), loadFeed(2, false)]);
  assert.deepEqual(offline.map(({ name, text }) => [name, text]), online.map(({ name, text }) => [name, text]));
  assert.deepEqual(online.map(row => row.result.status), ['found', 'found']);
  for (const { result } of offline) {
    assert.equal(result.source, 'local');
    assert.equal(result.status, 'unavailable');
    assert.equal(result.error.code, 'LOCAL_UNAVAILABLE');
  }
  assert.equal(fetch.mock.callCount(), 0);
});
