import { afterEach, expect, it, vi } from 'vitest';
import type { SimplePool } from 'nostr-tools';
import { fetchProfile, streamProfile } from '../../src/data/fetchers/profile';
import { fetchFollows } from '../../src/data/fetchers/follows';
import { fetchNotesByAuthor } from '../../src/data/fetchers/notes-by-author';
import { resetPool, setPool } from '../../src/data/pool';

function fakePool() {
  const calls: number[] = [];
  const close = vi.fn();
  const pool = {
    subscribeMany(_urls: string[], filter: { kinds: number[] }, cb: {oneose(): void}) {
      calls.push(filter.kinds[0]);
      Promise.resolve().then(() => cb.oneose());
      return { close };
    }
  } as unknown as SimplePool;
  return { calls, pool, close };
}
afterEach(() => { resetPool(); vi.useRealTimers(); });
it.each([fetchProfile, fetchFollows, fetchNotesByAuthor])('keeps discovery and %s on the same pool', async read => {
  vi.useFakeTimers();
  const a = fakePool(), b = fakePool();
  setPool(a.pool);
  const pending = read('a'.repeat(64));
  setPool(b.pool);
  await pending;
  expect(a.calls).toHaveLength(2);
  expect(b.calls).toEqual([]);
  expect(a.close).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
it('can cancel a stream during discovery', async () => {
  const a = fakePool();
  setPool(a.pool);
  const stop = streamProfile('b'.repeat(64), vi.fn());
  stop();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(a.calls).toEqual([10002]);
});
