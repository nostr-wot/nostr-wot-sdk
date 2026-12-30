import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, B, fakeEvent, flush, makeHub, makeSigner, sessionIdentity, type TestHub } from './test-support';

describe('one-shot query ownership', () => {
  let t: TestHub;
  const spec = { relays: [A], filters: [{ kinds: [0] }] };

  beforeEach(() => {
    vi.useFakeTimers();
    t = makeHub();
    t.hub.setIdentity(sessionIdentity(makeSigner()));
  });

  afterEach(() => {
    t.hub.dispose();
    vi.useRealTimers();
  });

  it('rejects a pre-aborted read even on a cache hit and opens no new sockets', async () => {
    const controller = new AbortController();
    controller.abort('already stopped');
    const waiting = t.hub.query(spec);
    await flush();
    t.factory.get(A)?.eose();
    await waiting;
    await expect(t.hub.query({ ...spec, signal: controller.signal })).rejects.toBe('already stopped');
    await expect(t.hub.query({ ...spec, relays: [B], signal: controller.signal })).rejects.toBe('already stopped');
    expect(t.factory.get(B)).toBeUndefined();
    expect(t.hub.queries.inflightCount).toBe(0);
  });

  it('cancels just one reader of the shared query and detaches both signal listeners', async () => {
    const a = new AbortController();
    const b = new AbortController();
    const detached = vi.spyOn(b.signal, 'removeEventListener');
    const reason = new Error('page closed');
    const first = t.hub.query({ ...spec, signal: a.signal });
    const second = t.hub.query({ ...spec, signal: b.signal });
    await flush();
    const relay = t.factory.get(A)!;
    expect(relay.reqLog).toHaveLength(1);
    a.abort(reason);
    await expect(first).rejects.toBe(reason);
    expect(t.hub.queries.inflightCount).toBe(1);
    expect(relay.openSubs()).toHaveLength(1);
    const event = fakeEvent({ kind: 0 });
    relay.emit(event);
    relay.eose();
    await expect(second).resolves.toMatchObject({ complete: true, events: [event] });
    expect(detached).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(t.hub.queries.inflightCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not cancel a reader without a signal', async () => {
    const controller = new AbortController();
    const first = t.hub.query({ ...spec, signal: controller.signal });
    const second = t.hub.query(spec);
    controller.abort();
    await expect(first).rejects.toBe(controller.signal.reason);
    await flush();
    t.factory.get(A)?.eose();
    await expect(second).resolves.toMatchObject({ complete: true });
  });

  it('releases the last reader immediately and never caches its partial result or loses a replacement request', async () => {
    const a = new AbortController();
    const b = new AbortController();
    const q1 = t.hub.query({ ...spec, signal: a.signal });
    const q2 = t.hub.query({ ...spec, signal: b.signal });
    await flush();
    const relay = t.factory.get(A)!;
    relay.emit(fakeEvent({ kind: 0 }));
    a.abort('first');
    b.abort('last');
    expect(t.hub.queries.inflightCount).toBe(0);
    expect(relay.openSubs()).toHaveLength(0);
    expect(t.hub.sockets.get(A, 'session')?.busy).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    const replacement = t.hub.query(spec);
    await expect(q1).rejects.toBe('first');
    await expect(q2).rejects.toBe('last');
    expect(t.hub.queries.inflightCount).toBe(1);
    expect(t.hub.queries.cache.size).toBe(0);
    expect(relay.reqLog).toHaveLength(2);
    relay.eose();
    await expect(replacement).resolves.toMatchObject({ events: [], fromCache: false });
  });

  it('unregisters the handshake waiter on cancellation before any REQ', async () => {
    const controller = new AbortController();
    const waiting = t.hub.query({ ...spec, signal: controller.signal });
    const socket = t.hub.sockets.get(A, 'session')!;
    expect(socket.waiters).toHaveLength(1);
    controller.abort('closed');
    expect(socket.waiters).toHaveLength(0);
    expect(socket.busy).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    await expect(waiting).rejects.toBe('closed');
    await flush();
    expect(t.factory.get(A)?.reqLog).toHaveLength(0);
  });

  it('disposing rejects all query readers and drops cache, deadlines and socket holds', async () => {
    const controller = new AbortController();
    const a = t.hub.query({ ...spec, signal: controller.signal });
    const b = t.hub.query(spec);
    const cached = t.hub.query({ ...spec, relays: [B] });
    await flush();
    t.factory.get(B)?.eose();
    await cached;
    expect(t.hub.queries.cache.size).toBe(1);
    t.hub.dispose();
    expect(t.hub.queries.inflightCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    await expect(a).rejects.toMatchObject({ code: 'disposed' });
    await expect(b).rejects.toMatchObject({ code: 'disposed' });
    expect(t.hub.queries.cache.size).toBe(0);
    expect(t.factory.get(A)?.openSubs()).toHaveLength(0);
  });

  it('never opens parked queries while disposing a saturated hub', async () => {
    t.hub.dispose();
    t = makeHub({ maxSubsPerSocket: 1 });
    t.hub.setIdentity(sessionIdentity(makeSigner()));
    const pending = [0, 1, 2].map(kind => t.hub.query({ relays: [A], filters: [{ kinds: [kind] }] }));
    const results = Promise.allSettled(pending);
    await flush();
    const relay = t.factory.get(A)!;
    expect(relay.reqLog).toHaveLength(1);
    t.hub.dispose();
    expect((await results).every(result => result.status === 'rejected')).toBe(true);
    expect(relay.reqLog).toHaveLength(1);
    expect(relay.openSubs()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('prevents a pending read from following a changed identity', async () => {
    const waiting = t.hub.query(spec);
    await flush();
    const relay = t.factory.get(A)!;
    relay.emit(fakeEvent({ kind: 0 }));
    t.hub.setIdentity(sessionIdentity(makeSigner()));
    await expect(waiting).rejects.toMatchObject({ code: 'unknown-identity' });
    await flush();
    expect(relay.openSubs()).toHaveLength(0);
    expect(t.hub.queries.cache.size).toBe(0);
  });
});
