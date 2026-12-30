// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WoTProvider, useWoT, useBatchWoT, type WoTOptions } from '../src/react';

const me = 'a'.repeat(64);
const peer = 'b'.repeat(64);
const source = { getDistance: () => 2, isInMyWoT: () => true, filterByWoT: (keys: string[]) => keys };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Distance() {
  const { loading, error, distance, details } = useWoT(peer);
  return createElement('output', null, loading ? 'loading' : error?.name ?? JSON.stringify({ distance, details }));
}

function Feed() {
  const { loading, error, results } = useBatchWoT([peer]);
  return createElement('output', null, loading ? 'loading' : error?.name ?? String(results.get(peer)?.inWoT));
}

function provider(options: WoTOptions, children: ReactNode) {
  return createElement(WoTProvider, { options, children });
}

it('uses one request for distance and details, then switches to a local source without any requests', async () => {
  const oracle = vi.fn(async () => Response.json({ from: me, to: peer, hops: 1, path_count: 1, mutual_follow: false }));
  vi.stubGlobal('fetch', oracle);
  const { rerender } = render(provider({ myPubkey: me }, createElement(Distance)));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('{"distance":1,"details":{"hops":1,"paths":1,"mutual":false}}'));
  rerender(provider({ myPubkey: me, source }, createElement(Distance)));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('{"distance":2,"details":null}'));
  expect(oracle).toHaveBeenCalledTimes(1);
});

it('reports unavailable trust to the feed instead of false membership', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
  render(provider({ myPubkey: me }, createElement(Feed)));
  await screen.findByText('NetworkError');
});

it('cancels the pending remote query when a local source takes over', async () => {
  let pending: AbortSignal | undefined;
  const oracle = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
    const signal = init.signal!;
    pending = signal;
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  vi.stubGlobal('fetch', oracle);
  const { rerender } = render(provider({ myPubkey: me }, createElement(Distance)));
  expect(pending?.aborted).toBe(false);
  rerender(provider({ myPubkey: me, source }, createElement(Distance)));
  await screen.findByText('{"distance":2,"details":null}');
  expect(pending?.aborted).toBe(true);
  expect(oracle).toHaveBeenCalledTimes(1);
});
