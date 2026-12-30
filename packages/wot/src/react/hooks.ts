import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useWoTContext } from './context';
import type { DistanceResult, QueryOptions } from '../types';
import type { WoT } from '../wot';

type Query<T> = (wot: WoT, signal: AbortSignal) => Promise<T>;

/** One active request per consumer, including refreshes and provider changes. */
function useQuery<T>(query: Query<T>, skip: boolean, signal?: AbortSignal) {
  const { wot } = useWoTContext();
  const current = useRef<AbortController | null>(null);
  const [state, setState] = useState<{
    query: Query<T>;
    instance: WoT | null;
    value?: T;
    error: Error | null;
  } | null>(null);

  const refetch = useCallback(() => {
    current.current?.abort();
    if (skip) return;
    const controller = new AbortController();
    current.current = controller;
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    const run = async () => {
      setState(null);
      const key = { query, instance: wot };
      try {
        if (!wot) throw new Error('Invalid WoT provider configuration');
        const value = await query(wot, controller.signal);
        if (current.current === controller) setState({ ...key, value, error: null });
      } catch (cause) {
        const error = cause instanceof Error ? cause : new Error('Trust query failed');
        if (current.current === controller) setState({ ...key, error });
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    };
    void run();
  }, [wot, query, skip, signal]);

  useEffect(() => {
    refetch();
    return () => {
      current.current?.abort();
      current.current = null;
    };
  }, [refetch]);

  const result = !skip && state?.query === query && state.instance === wot ? state : null;
  return { value: result?.value, loading: !skip && !result, error: result?.error ?? null, refetch };
}

/**
 * Result from useWoT hook
 */
export interface UseWoTResult {
  /**
   * Distance in hops to target, null if not in WoT
   */
  distance: number | null;
  /**
   * Whether data is currently loading
   */
  loading: boolean;
  /**
   * Error if query failed
   */
  error: Error | null;
  /**
   * Full details (hops, paths, bridges, mutual)
   */
  details: DistanceResult | null;
  /**
   * Refetch data
   */
  refetch: () => void;
}

/**
 * Options for useWoT hook
 */
export interface UseWoTOptions extends QueryOptions {
  /**
   * Skip the query (useful for conditional fetching)
   */
  skip?: boolean;
}

/**
 * Hook to get WoT data for a pubkey
 *
 * @param pubkey - Target pubkey
 * @param options - Query options
 * @returns WoT data and loading state
 *
 * @example
 * ```tsx
 * function Profile({ pubkey }) {
 *   const { distance, loading, error } = useWoT(pubkey);
 *
 *   if (loading) return <Spinner />;
 *   if (error) return <span>Trust unavailable</span>;
 *
 *   return (
 *     <div>
 *       {distance !== null ? (
 *         <span>{distance} hops away</span>
 *       ) : (
 *         <span>No route at this depth</span>
 *       )}
 *     </div>
 *   );
 * }
 * ```
 */
export function useWoT(pubkey: string, options?: UseWoTOptions): UseWoTResult {
  const { maxHops, timeout, includeBridges, signal, skip } = options ?? {};
  const query = useCallback((wot: WoT, signal: AbortSignal) =>
    wot.lookup(pubkey, { maxHops, timeout, includeBridges, signal }),
  [pubkey, maxHops, timeout, includeBridges]);
  const { value, ...status } = useQuery(query, !!skip || !pubkey, signal);
  return { ...status, distance: value?.distance ?? null, details: value?.details ?? null };
}

/**
 * Result from useIsInWoT hook
 */
export interface UseIsInWoTResult {
  /**
   * Whether target is in WoT
   */
  inWoT: boolean;
  /**
   * Whether data is currently loading
   */
  loading: boolean;
  /**
   * Error if query failed
   */
  error: Error | null;
  /**
   * Refetch data
   */
  refetch: () => void;
}

/**
 * Hook to check if a pubkey is in your WoT
 *
 * @param pubkey - Target pubkey
 * @param options - Query options
 * @returns Whether target is in WoT
 *
 * @example
 * ```tsx
 * function TrustBadge({ pubkey }) {
 *   const { inWoT, loading, error } = useIsInWoT(pubkey, { maxHops: 2 });
 *
 *   if (loading || error) return null;
 *
 *   return inWoT ? <span>Trusted</span> : null;
 * }
 * ```
 */
export function useIsInWoT(
  pubkey: string,
  options?: UseWoTOptions
): UseIsInWoTResult {
  const { maxHops, timeout, signal, skip } = options ?? {};
  const query = useCallback((wot: WoT, signal: AbortSignal) =>
    wot.isInMyWoT(pubkey, { maxHops, timeout, signal }),
  [pubkey, maxHops, timeout]);
  const { value, ...status } = useQuery(query, !!skip || !pubkey, signal);
  return { ...status, inWoT: value ?? false };
}

/**
 * Result from useBatchWoT hook
 */
export interface UseBatchWoTResult {
  /**
   * Map of pubkey to result
   */
  results: Map<
    string,
    {
      distance: number | null;
      inWoT: boolean;
    }
  >;
  /**
   * Whether data is currently loading
   */
  loading: boolean;
  /**
   * Error if query failed
   */
  error: Error | null;
  /**
   * Refetch data
   */
  refetch: () => void;
}

/**
 * Hook to batch check multiple pubkeys
 *
 * @param pubkeys - Array of target pubkeys
 * @param options - Query options
 * @returns Map of results
 *
 * @example
 * ```tsx
 * function UserList({ pubkeys }) {
 *   const { results, loading, error } = useBatchWoT(pubkeys);
 *   if (loading || error) return null;
 *
 *   return (
 *     <ul>
 *       {pubkeys.map(pk => {
 *         const data = results.get(pk);
 *         return (
 *           <li key={pk}>
 *             {data?.inWoT ? 'Trusted' : 'Unknown'}
 *           </li>
 *         );
 *       })}
 *     </ul>
 *   );
 * }
 * ```
 */
export function useBatchWoT(
  pubkeys: string[],
  options?: UseWoTOptions
): UseBatchWoTResult {
  const { maxHops, timeout, signal, skip } = options ?? {};
  const keys = JSON.stringify(pubkeys);
  const query = useCallback((wot: WoT, signal: AbortSignal) =>
    wot.batchCheck(JSON.parse(keys), { maxHops, timeout, signal }),
  [keys, maxHops, timeout]);
  const { value, ...status } = useQuery(query, !!skip || !pubkeys.length, signal);
  const results = useMemo(() => {
    const rows: UseBatchWoTResult['results'] = new Map();
    value?.forEach(({ distance, inWoT }, key) => rows.set(key, { distance, inWoT }));
    return rows;
  }, [value]);
  return { ...status, results };
}
