import { finalizeEvent, generateSecretKey, type Event } from 'nostr-tools/pure';
import { expect, it, vi } from 'vitest';
import { WotGraph, type CrawlPool } from '../../src/graph';

// Exercise the real nostr-tools subscription, including its event verification.
function relay(events: Event[]) {
  const connections = vi.fn();
  const closed = vi.fn();
  const frames: unknown[][] = [];
  class Socket {
    readyState = 1;
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor(url: string) {
      connections(url);
      queueMicrotask(() => this.onopen?.());
    }
    send(payload: string) {
      const frame = JSON.parse(payload);
      frames.push(frame);
      const [type, id] = frame;
      if (type !== 'REQ') return;
      for (const event of events) this.onmessage?.({ data: JSON.stringify(['EVENT', id, event]) });
      this.onmessage?.({ data: JSON.stringify(['EOSE', id]) });
    }
    close() { closed(); }
  }
  return { connections, closed, frames, websocketImplementation: Socket as unknown as typeof WebSocket };
}

it('keeps WebSockets scoped to one graph, verifies events and destroys only its own pool', async () => {
  const target = 'b'.repeat(64);
  const event = finalizeEvent({ kind: 3, created_at: 1, tags: [['p', target]], content: '' }, generateSecretKey());
  const valid = relay([event]);
  const invalid = relay([{ ...event, sig: '0'.repeat(128) }]);
  const relays = ['wss://relay.invalid/'];
  const left = new WotGraph({ namespace: 'owned-a', relays, websocketImplementation: valid.websocketImplementation });
  const right = new WotGraph({ namespace: 'owned-b', relays, websocketImplementation: invalid.websocketImplementation });
  try {
    await left.load();
    expect(valid.connections).not.toHaveBeenCalled();
    await Promise.all([left, right].map(graph => graph.crawl(event.pubkey, { maxHops: 1 })));
    expect(left.getFollows(event.pubkey)).toEqual([target]);
    expect(right.getFollows(event.pubkey)).toEqual([]);
    expect(valid.connections).toHaveBeenCalledWith(relays[0]);
    expect(valid.frames).toEqual([
      ['REQ', expect.any(String), { kinds: [3], authors: [event.pubkey] }],
      ['CLOSE', valid.frames[0][1]],
    ]);
    left.destroy();
    expect(valid.closed).toHaveBeenCalledOnce();
    expect(invalid.closed).not.toHaveBeenCalled();
    await right.crawl(event.pubkey, { maxHops: 1 });
    expect(invalid.connections).toHaveBeenCalledOnce();
  } finally {
    left.destroy();
    right.destroy();
  }
  expect(valid.closed).toHaveBeenCalledOnce();
  expect(invalid.closed).toHaveBeenCalledOnce();
});

it('destroy cancels the active subscription but leaves an injected pool open', async () => {
  const close = vi.fn();
  let subscribed!: () => void;
  const ready = new Promise<void>(resolve => { subscribed = resolve; });
  const pool: CrawlPool & { destroy(): void } = {
    subscribe() { subscribed(); return { close }; },
    destroy: vi.fn(),
  };
  const graph = new WotGraph({ namespace: 'borrowed', relays: ['wss://relay.invalid/'], pool });
  const crawl = graph.crawl('a'.repeat(64));
  await ready;
  graph.destroy();
  await expect(crawl).resolves.toMatchObject({ stoppedEarly: true });
  expect(close).toHaveBeenCalledOnce();
  expect(pool.destroy).not.toHaveBeenCalled();
});
