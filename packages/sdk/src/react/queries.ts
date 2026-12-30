'use client';

import { useEffect, useMemo, useState } from 'react';
import type { TrustQuery, TrustBatchQuery, TrustResult } from '../client/trust';
import type { ProfileEntry } from '../data/parsers/kind0';
import { useClient } from './provider';

export type QueryState<T> =
  | { status: 'loading' | 'empty'; data: null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: null; error: Error };

type Unavailable = Extract<TrustResult, { status: 'unavailable' }>;

export type TrustDistanceState =
  | QueryState<Exclude<TrustResult, Unavailable>>
  | { status: 'unavailable'; data: Unavailable; error: null };

export type TrustBatchState =
  | QueryState<TrustResult[]>
  | { status: 'unavailable'; data: Unavailable[]; error: null };

type Request<T> = (signal: AbortSignal) => Promise<T | null>;

function useQuery<T>(request: Request<T> | null): QueryState<T> {
  const [last, setLast] = useState<{ request: Request<T>; result: QueryState<T> } | null>(null);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      try {
        const data = await request(signal);
        if (signal.aborted) return;
        const result: QueryState<T> = data === null
          ? { status: 'empty', data: null, error: null }
          : { status: 'ready', data, error: null };
        setLast({ request, result });
      } catch (cause) {
        if (signal.aborted) return;
        const error = cause instanceof Error ? cause : new Error(String(cause));
        setLast({ request, result: { status: 'error', data: null, error } });
      }
    };
    void run();
    return () => controller.abort();
  }, [request]);

  // Check identity during render so a changed query never flashes the previous result.
  if (!request) return { status: 'empty', data: null, error: null };
  if (last?.request !== request) return { status: 'loading', data: null, error: null };
  return last.result;
}

/** Pass null to suspend the read. A profile absent from the result is also empty. */
export function useProfile(pubkey: string | null): QueryState<ProfileEntry> {
  const client = useClient();
  const request = useMemo<Request<ProfileEntry> | null>(() => pubkey === null
    ? null
    : signal => client.profiles.get(pubkey, { signal }), [client, pubkey]);
  return useQuery(request);
}

/** A completed search with no path is ready and carries an unreached result. */
export function useTrustDistance(input: Omit<TrustQuery, 'signal'> | null): TrustDistanceState {
  const client = useClient();
  const { from, to, maxHops } = input ?? {};
  const request = useMemo<Request<TrustResult> | null>(() => from === undefined || to === undefined
    ? null
    : signal => client.trust.distance({ from, to, maxHops, signal }), [client, from, to, maxHops]);
  const result = useQuery(request);
  if (result.status !== 'ready') return result;
  const { data } = result;
  return data.status === 'unavailable'
    ? { status: 'unavailable', data, error: null }
    : { status: 'ready', data, error: null };
}

/** Mixed batches stay ready. Check each row's status. All unavailable rows give an unavailable batch. */
export function useTrustBatch(input: Omit<TrustBatchQuery, 'signal'> | null): TrustBatchState {
  const client = useClient();
  const { from, targets, maxHops } = input ?? {};
  // Inline arrays are common in component bodies. Key by value and preserve order and duplicates.
  const keys = targets?.length ? JSON.stringify(targets) : null;
  const request = useMemo<Request<TrustResult[]> | null>(() => from === undefined || keys === null
    ? null
    : signal => client.trust.batch({ from, targets: JSON.parse(keys), maxHops, signal }),
    [client, from, keys, maxHops]);
  const result = useQuery(request);
  if (result.status === 'ready' && result.data.every((row): row is Unavailable => row.status === 'unavailable')) {
    return { status: 'unavailable', data: result.data, error: null };
  }
  return result;
}
