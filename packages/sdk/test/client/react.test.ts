// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createClient, type NostrClient } from '../../src/client';
import { demoGraph } from '../../src/testing';
import {
  NostrProvider, useClient, useLogin, useProfile, useSession, useTrustBatch, useTrustDistance,
} from '../../src/react';

afterEach(cleanup);

const alice = 'a'.repeat(64);
const bob = 'b'.repeat(64);
const carol = 'c'.repeat(64);
const found = { status: 'found', target: bob, source: 'local', maxHops: 2, hops: 1 };
const unavailable = {
  status: 'unavailable', target: carol, source: 'oracle', maxHops: 2,
  error: { code: 'ORACLE_UNAVAILABLE', retryable: true },
};

function fixture() {
  const get = vi.fn();
  const distance = vi.fn();
  const batch = vi.fn();
  const close = vi.fn();
  const client = { profiles: { get }, trust: { distance, batch }, close } as unknown as NostrClient;
  const wrapper = ({ children }: { children: ReactNode }) => createElement(NostrProvider, { client, children });
  return { client, wrapper, get, distance, batch, close };
}

it('isolates clients and their signer sessions and leaves client disposal to the owner', async () => {
  const a = fixture();
  const b = fixture();
  const read = () => ({ client: useClient(), session: useSession(), login: useLogin() });
  const first = renderHook(read, { wrapper: a.wrapper });
  const second = renderHook(read, { wrapper: b.wrapper });
  expect(first.result.current.client).toBe(a.client);
  expect(second.result.current.client).toBe(b.client);
  await act(() => first.result.current.login({ getPublicKey: async () => alice, signEvent: vi.fn() }));
  await waitFor(() => expect(first.result.current.session.pubkey).toBe(alice));
  expect(second.result.current.session.pubkey).toBeNull();
  first.unmount();
  expect(a.close).not.toHaveBeenCalled();
});

it('distinguishes an empty profile, a completed read and an error', async () => {
  const { wrapper, get } = fixture();
  const error = new Error('Relay unavailable');
  get.mockResolvedValueOnce(null).mockResolvedValueOnce({ pubkey: bob }).mockRejectedValueOnce(error);
  const { result, rerender } = renderHook((who: string | null) => useProfile(who), {
    wrapper, initialProps: null as string | null,
  });
  expect(result.current.status).toBe('empty');
  expect(get).not.toHaveBeenCalled();
  rerender(alice);
  expect(result.current.status).toBe('loading');
  await waitFor(() => expect(result.current.status).toBe('empty'));
  rerender(bob);
  await waitFor(() => expect(result.current.data?.pubkey).toBe(bob));
  rerender(carol);
  expect(result.current.data).toBeNull();
  await waitFor(() => expect(result.current).toEqual({ status: 'error', data: null, error }));
});

it('aborts old requests and ignores late values even if a transport ignores cancellation', async () => {
  const { wrapper, get } = fixture();
  let finish!: (value: { pubkey: string }) => void;
  get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ pubkey: bob });
  const { result, rerender } = renderHook((who: string) => useProfile(who), { wrapper, initialProps: alice });
  const firstSignal = get.mock.calls[0][1].signal;
  rerender(bob);
  expect(firstSignal.aborted).toBe(true);
  await waitFor(() => expect(result.current.data?.pubkey).toBe(bob));
  await act(async () => finish({ pubkey: alice }));
  expect(result.current.data?.pubkey).toBe(bob);
});

it('keeps unreached and unavailable distinct and never starts a second details request', async () => {
  const { wrapper, distance } = fixture();
  const unreached = { status: 'unreached', target: bob, source: 'local', maxHops: 1 };
  distance.mockResolvedValueOnce(unreached).mockResolvedValueOnce(unavailable);
  const { result, rerender } = renderHook((to: string) => useTrustDistance({ from: alice, to, maxHops: 1 }), {
    wrapper, initialProps: bob,
  });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', data: unreached }));
  rerender(carol);
  await waitFor(() => expect(result.current).toMatchObject({ status: 'unavailable', data: unavailable }));
  expect(distance).toHaveBeenCalledTimes(2);
  expect(distance.mock.calls[0][0]).toMatchObject({ from: alice, to: bob, maxHops: 1 });
});

it('preserves order, duplicate targets and partial failures without refetching equivalent arrays', async () => {
  const { wrapper, batch } = fixture();
  const results = [found, unavailable, found];
  batch.mockResolvedValueOnce(results).mockResolvedValueOnce([unavailable]);
  const { result, rerender } = renderHook((targets: string[]) => useTrustBatch({ from: alice, targets }), {
    wrapper, initialProps: [bob, carol, bob],
  });
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', data: results }));
  rerender([bob, carol, bob]);
  expect(batch).toHaveBeenCalledTimes(1);
  expect(batch.mock.calls[0][0].targets).toEqual([bob, carol, bob]);
  rerender([carol]);
  await waitFor(() => expect(result.current.status).toBe('unavailable'));
  rerender([]);
  expect(result.current.status).toBe('empty');
  expect(batch).toHaveBeenCalledTimes(2);
});

it('cancels trust queries on unmount without closing the client', () => {
  const { wrapper, batch, distance, close } = fixture();
  const pending = new Promise(() => {});
  distance.mockReturnValue(pending);
  batch.mockReturnValue(pending);
  const { unmount } = renderHook(() => [
    useTrustDistance({ from: alice, to: bob }),
    useTrustBatch({ from: alice, targets: [bob] }),
  ], { wrapper });
  unmount();
  expect(distance.mock.calls[0][0].signal.aborted).toBe(true);
  expect(batch.mock.calls[0][0].signal.aborted).toBe(true);
  expect(close).not.toHaveBeenCalled();
});

it('runs distance and batch against the real demo graph without contacting an Oracle', async () => {
  const { source } = demoGraph();
  const client = createClient({ trust: source });
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected Oracle request'));
  try {
    const wrapper = ({ children }: { children: ReactNode }) => createElement(NostrProvider, { client, children });
    const { result } = renderHook(() => ({
      distance: useTrustDistance({ from: alice, to: carol, maxHops: 2 }),
      batch: useTrustBatch({ from: alice, targets: [bob, carol], maxHops: 1 }),
    }), { wrapper });
    await waitFor(() => expect(result.current.distance.data).toMatchObject({ status: 'found', hops: 2 }));
    await waitFor(() => expect(result.current.batch.data?.map(row => row.status)).toEqual(['found', 'unreached']));
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    client.close();
  }
});

it('drops the previous signer when the application replaces the client', async () => {
  function Account() {
    const { pubkey } = useSession();
    return createElement('output', null, pubkey ?? 'signed out');
  }
  const { rerender } = render(createElement(NostrProvider, {
    client: fixture().client,
    session: { initialSigner: { getPublicKey: async () => alice, signEvent: vi.fn() } },
    children: createElement(Account),
  }));
  await screen.findByText(alice);
  rerender(createElement(NostrProvider, { client: fixture().client, children: createElement(Account) }));
  expect(screen.getByRole('status').textContent).toBe('signed out');
});

it('never exposes an old pubkey to a new signer and ignores a late close', async () => {
  const { wrapper } = fixture();
  const { result } = renderHook(() => useSession(), { wrapper });
  const pending = Promise.withResolvers<void>();
  const next = Promise.withResolvers<string>();
  await act(() => result.current.setSigner({ getPublicKey: async () => alice, signEvent: vi.fn(), close: () => pending.promise }));
  expect(result.current.pubkey).toBe(alice);
  let closing!: Promise<void>;
  await act(async () => { closing = result.current.logout(); });
  await act(() => result.current.setSigner({ getPublicKey: () => next.promise, signEvent: vi.fn() }));
  expect(result.current.pubkey).toBeNull();
  await act(async () => { next.resolve(bob); });
  expect(result.current.pubkey).toBe(bob);
  await act(async () => { pending.resolve(); await closing; });
  expect(result.current.pubkey).toBe(bob);
});
