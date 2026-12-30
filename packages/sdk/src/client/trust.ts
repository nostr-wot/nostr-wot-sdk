import {
  DEFAULT_MAX_HOPS, MAX_BATCH_SIZE, ORACLE_MAX_BATCH_TARGETS, ORACLE_MAX_HOPS,
  NetworkError, TimeoutError, WoT, type TrustLookup, type WoTLocalSource,
} from '@nostr-wot/wot';
import { ClientError, publicKey } from './errors';

/** A local snapshot never falls back to a network service. */
export type TrustSource =
  | { readonly oracle: string; readonly timeout?: number; readonly local?: never; readonly root?: never }
  | { readonly local: WoTLocalSource; readonly root: string; readonly oracle?: never; readonly timeout?: never };

interface SearchOptions {
  from: string;
  maxHops?: number;
  signal?: AbortSignal;
}

export interface TrustQuery extends SearchOptions {
  to: string;
}

export interface TrustBatchQuery extends SearchOptions {
  targets: readonly string[];
}

type Source = 'local' | 'oracle';
type FailureCode = 'ORACLE_UNAVAILABLE' | 'ORACLE_TIMEOUT' | 'LOCAL_UNAVAILABLE';

export type TrustResult = {
  /** Normalized hexadecimal public key. */
  target: string;
  source: Source;
  maxHops: number;
} & (
  | { status: 'found'; hops: number; paths?: number }
  | { status: 'unreached' }
  | { status: 'unavailable'; error: { code: FailureCode; retryable: boolean } }
);

export interface TrustClient {
  distance(query: TrustQuery): Promise<TrustResult>;
  /** Returns one result per requested position, including repeated keys. */
  batch(query: TrustBatchQuery): Promise<TrustResult[]>;
}

function snapshot(config: TrustSource | undefined) {
  if (config === undefined) return undefined;
  const invalid = () => new ClientError('INVALID_TRUST_SOURCE', 'Choose one local graph and root or an HTTP(S) Oracle endpoint.');
  if (!config || typeof config !== 'object') throw invalid();
  if ('local' in config) {
    const { root, local } = config;
    if (!local || typeof local.getDistance !== 'function' || !root || 'oracle' in config || 'timeout' in config) {
      throw invalid();
    }
    return { source: 'local' as const, local, root: publicKey(root) };
  }
  const { oracle, timeout } = config;
  if ('root' in config || typeof oracle !== 'string' || !oracle) throw invalid();
  let url: URL;
  try { url = new URL(oracle); } catch { throw invalid(); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || /[?#]/.test(url.href)) throw invalid();
  if (timeout !== undefined && (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2147483647)) {
    throw new ClientError('INVALID_TRUST_SOURCE', 'Oracle timeout must be a positive integer in milliseconds within the timer range.');
  }
  return { source: 'oracle' as const, oracle: url.href, timeout };
}

function unavailable(target: string, source: Source, maxHops: number, cause: unknown): TrustResult {
  // Only return stable codes. Transport errors can contain queried keys and private URLs.
  const timeout = cause instanceof TimeoutError;
  const status = cause instanceof NetworkError ? cause.statusCode : undefined;
  const code = source === 'local' ? 'LOCAL_UNAVAILABLE' : timeout ? 'ORACLE_TIMEOUT' : 'ORACLE_UNAVAILABLE';
  const retryable = source === 'oracle' && (timeout || (cause instanceof NetworkError &&
    (status === undefined || status === 408 || status === 429 || status >= 500)));
  return { target, source, maxHops, status: 'unavailable', error: { code, retryable } };
}

function result(row: TrustLookup, source: Source, maxHops: number): TrustResult {
  const { pubkey: target, distance: hops, details } = row;
  if (hops === null) return { target, source, maxHops, status: 'unreached' };
  if (!Number.isSafeInteger(hops) || hops < 0 || hops > maxHops ||
      (details && (!Number.isSafeInteger(details.paths) || details.paths < 0))) {
    return unavailable(target, source, maxHops, undefined);
  }
  return { target, source, maxHops, status: 'found', hops, ...(details && { paths: details.paths }) };
}

export function createTrust(config: TrustSource | undefined, lifetime: AbortSignal): TrustClient {
  const settings = snapshot(config);

  function check(signal?: AbortSignal) {
    if (lifetime.aborted) throw new ClientError('CLIENT_CLOSED', 'This client is closed.');
    signal?.throwIfAborted();
  }

  function checkRoot() {
    if (settings?.source !== 'local' || !settings.local.getRoot) return;
    const root = settings.local.getRoot();
    if (!root || publicKey(root) !== settings.root) {
      throw new ClientError('TRUST_ROOT_MISMATCH', 'The local graph no longer has the configured root.');
    }
  }

  function prepare({ from, maxHops = DEFAULT_MAX_HOPS, signal }: SearchOptions) {
    check(signal);
    if (!settings) throw new ClientError('TRUST_NOT_CONFIGURED', 'Configure a trust source before querying distance.');
    const myPubkey = publicKey(from);
    const { source } = settings;
    if (!Number.isSafeInteger(maxHops) || maxHops < 0 ||
        (source === 'oracle' && (maxHops < 1 || maxHops > ORACLE_MAX_HOPS))) {
      throw new ClientError('INVALID_MAX_HOPS', source === 'oracle'
        ? `Oracle depth must be an integer from 1 to ${ORACLE_MAX_HOPS}.`
        : 'Local graph depth must be a nonnegative integer.');
    }
    if (settings.source === 'local' && myPubkey !== settings.root) {
      throw new ClientError('TRUST_ROOT_MISMATCH', 'The query must start at the configured local graph root.');
    }
    const wot = new WoT(settings.source === 'local'
      ? { myPubkey, source: settings.local }
      : { myPubkey, oracle: settings.oracle, timeout: settings.timeout });
    const options = { maxHops, signal: signal ? AbortSignal.any([lifetime, signal]) : lifetime };
    return { wot, options, source };
  }

  async function one(target: string, query: ReturnType<typeof prepare>) {
    const { wot, options, source } = query;
    checkRoot();
    let row: TrustLookup;
    try {
      row = await wot.lookup(target, options);
    } catch (cause) {
      check(options.signal);
      return unavailable(target, source, options.maxHops, cause);
    }
    check(options.signal);
    checkRoot();
    return result(row, source, options.maxHops);
  }

  return {
    async distance(input) {
      const query = prepare(input);
      return one(publicKey(input.to), query);
    },
    async batch(input) {
      const query = prepare(input);
      const { source, options, wot } = query;
      if (!Array.isArray(input.targets) || !input.targets.length || input.targets.length > MAX_BATCH_SIZE) {
        throw new ClientError('INVALID_TARGETS', `Provide between 1 and ${MAX_BATCH_SIZE} public keys.`);
      }
      // Validate all targets before disclosing the first group to the Oracle.
      const targets = Array.from(input.targets, key => publicKey(key));
      const results: TrustResult[] = [];
      if (source === 'local') {
        for (const target of targets) results.push(await one(target, query));
        return results;
      }
      // Bound concurrency to one HTTP request. A failed group leaves other groups intact.
      for (let i = 0; i < targets.length; i += ORACLE_MAX_BATCH_TARGETS) {
        const group = targets.slice(i, i + ORACLE_MAX_BATCH_TARGETS);
        try {
          const rows = await wot.lookupBatch(group, options);
          check(options.signal);
          results.push(...rows.map(row => result(row, source, options.maxHops)));
        } catch (cause) {
          check(options.signal);
          results.push(...group.map(key => unavailable(key, source, options.maxHops, cause)));
        }
      }
      return results;
    },
  };
}
