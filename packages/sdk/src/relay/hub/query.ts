/**
 * One-shot reads: in-flight dedupe plus a byte-bounded result cache.
 *
 * Key: `${identityId}|${sortedRelays}|${canonicalFilters}`. The identity is
 * part of the key because a query result can be per-recipient (kind 1059
 * wraps addressed to one pubkey); public data simply lands under the
 * session identity (DECISIONS §1). Concurrent identical queries share one
 * REQ. Readers without cancellation also share one promise, while each
 * signal gets its own completion and releases its interest independently.
 * A settled result is cached for `ttlMs` (60 s) when
 * every relay said EOSE, or 10 s when the answer was uncertain, so a
 * flapping relay is not hammered but a real answer is retried soon.
 *
 * Cache memory: FIFO (uniform TTL per class means insertion order equals
 * expiry order), 256 entries and 2 MB measured by `JSON.stringify(ev).length`
 * per event. Entries are variable-size (a 200-event history vs a 1-event
 * lookup), so the byte budget is what bounds memory; the count cap bounds
 * bookkeeping: 256 × (key ~200 B + record 56 B + Map 40 B) ≈ 76 KB.
 *
 * Shares the hub socket budget with live subscriptions, using separate keys
 * so CLOSE-on-EOSE never closes a keep-open subscription.
 */
import type { Event as NostrEvent } from 'nostr-tools';
import type { HubEnv, Identity, QueryRelayOutcome, QueryResult, QuerySpec, SubscriptionLike } from './types';
import type { SocketEntry, SocketTable } from './sockets';
import type { SubscriptionRegistry } from './registry';
import { BoundedMap } from './bounded-map';
import { normalizeURL, queryKey } from './canonical';
import { HubError, SYNTHETIC_EOSE_MARGIN_MS } from './env';

export interface QueryOptions {
  readonly maxEntries: number;        // 256
  readonly maxBytes: number;          // 2 MB
  readonly ttlMs: number;             // 60_000
  readonly incompleteTtlMs: number;   // 10_000
  readonly defaultMaxWaitMs: number;  // 4000
}

export const DEFAULT_QUERY_OPTIONS: QueryOptions = {
  maxEntries: 256,
  maxBytes: 2 * 1024 * 1024,
  ttlMs: 60_000,
  incompleteTtlMs: 10_000,
  defaultMaxWaitMs: 4000,
};

export function resultBytes(result: QueryResult): number {
  let total = 0;
  for (const ev of result.events) total += JSON.stringify(ev).length;
  return total;
}

interface Reader {
  resolve(result: QueryResult): void;
  reject(reason: unknown): void;
}

interface PendingQuery {
  readonly controller: AbortController;
  readonly readers: Set<Reader>;
  shared?: Promise<QueryResult>;
}

export class QueryPath {
  private readonly inflight = new Map<string, PendingQuery>();
  readonly cache: BoundedMap<string, QueryResult>;

  constructor(
    private readonly sockets: SocketTable,
    env: HubEnv,
    private readonly opts: QueryOptions,
    private readonly registry?: SubscriptionRegistry,
  ) {
    this.cache = new BoundedMap<string, QueryResult>({
      maxEntries: opts.maxEntries,
      maxBytes: opts.maxBytes,
      policy: 'fifo',
      sizeOf: resultBytes,
      ttlMs: opts.ttlMs,
      now: env.now,
    });
  }

  query(spec: QuerySpec, identity: Identity): Promise<QueryResult> {
    if (spec.signal?.aborted) return Promise.reject(spec.signal.reason);
    if (!spec.filters.length) return Promise.reject(new Error('query: at least one filter is required'));
    const key = queryKey(identity.id, spec.relays, spec.filters);
    const mode = spec.cache?.mode ?? 'cached-ok';
    if (mode === 'cached-ok') {
      const hit = this.cache.get(key);
      if (hit) return Promise.resolve({ ...hit, fromCache: true });
    }
    const running = this.inflight.get(key);
    if (running) return this.read(key, running, spec.signal);

    // Register before opening sockets. A synchronous status listener can
    // cancel, switch identities, or dispose the hub during the handshake.
    const pending: PendingQuery = { controller: new AbortController(), readers: new Set() };
    this.inflight.set(key, pending);
    const promise = this.read(key, pending, spec.signal);
    void this.run(spec, identity, pending.controller.signal).then((result) => {
      // A cancelled query can already have a replacement with the same key.
      if (this.inflight.get(key) !== pending) return;
      if (mode !== 'bypass') {
        const ttl = result.complete ? spec.cache?.ttlMs ?? this.opts.ttlMs : this.opts.incompleteTtlMs;
        this.cache.set(key, result, { ttlMs: ttl });
      }
      this.inflight.delete(key);
      for (const reader of pending.readers) reader.resolve(result);
    }).catch((err: unknown) => this.cancel(key, pending, err));
    return promise;
  }

  private read(key: string, pending: PendingQuery, signal?: AbortSignal): Promise<QueryResult> {
    if (!signal && pending.shared) return pending.shared;
    const promise = new Promise<QueryResult>((resolve, reject) => {
      const detach = () => signal?.removeEventListener('abort', abort);
      const reader: Reader = {
        resolve(result) { detach(); resolve(result); },
        reject(reason) { detach(); reject(reason); },
      };
      const abort = () => {
        pending.readers.delete(reader);
        reader.reject(signal?.reason);
        if (!pending.readers.size) this.cancel(key, pending, signal?.reason);
      };
      pending.readers.add(reader);
      signal?.addEventListener('abort', abort, { once: true });
    });
    if (!signal) pending.shared = promise;
    return promise;
  }

  private cancel(key: string, pending: PendingQuery, reason: unknown): void {
    if (this.inflight.get(key) !== pending) return;
    this.inflight.delete(key);
    for (const reader of pending.readers) reader.reject(reason);
    pending.controller.abort(reason);
  }

  /** Drop both completed and pending results when an identity changes. */
  clearIdentity(identityId: string): void {
    const prefix = identityId + '|';
    for (const key of this.cache.keys()) if (key.startsWith(prefix)) this.cache.delete(key);
    for (const [key, pending] of this.inflight) {
      if (key.startsWith(prefix)) this.cancel(key, pending, new HubError('query identity changed', 'unknown-identity'));
    }
  }

  dispose(): void {
    this.cache.clear();
    for (const [key, pending] of this.inflight) {
      this.cancel(key, pending, new HubError('relay hub disposed', 'disposed'));
    }
  }

  get inflightCount(): number {
    return this.inflight.size;
  }

  private run(spec: QuerySpec, identity: Identity, signal: AbortSignal): Promise<QueryResult> {
    return new Promise<QueryResult>((resolve, reject) => {
      const maxWait = spec.maxWaitMs ?? this.opts.defaultMaxWaitMs;
      const urls = Array.from(new Set(spec.relays.map(normalizeURL)));
      const filters = spec.filters.map((f) => ({ ...f }));
      const perRelay: Record<string, QueryRelayOutcome> = {};
      const events: NostrEvent[] = [];
      const seen = new Set<string>();
      const subs: SubscriptionLike[] = [];
      const busy: SocketEntry[] = [];
      let remaining = urls.length;
      let done = false;

      const finish = () => {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', finish);
        clearTimeout(deadline);
        for (const url of urls) if (!perRelay[url]) perRelay[url] = 'timeout';
        for (const sub of subs) {
          try {
            sub.close();
          } catch {
            // closed socket
          }
        }
        for (const entry of busy) entry.busy = Math.max(0, entry.busy - 1);
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        resolve({
          events,
          complete: urls.every((u) => perRelay[u] === 'eose'),
          fromCache: false,
          perRelay,
        });
      };
      const deadlineAt = Date.now() + maxWait;
      const deadline = setTimeout(finish, maxWait);
      signal.addEventListener('abort', finish, { once: true });
      const settle = (url: string, outcome: QueryRelayOutcome) => {
        if (done || perRelay[url]) return;
        perRelay[url] = outcome;
        remaining -= 1;
        if (remaining === 0) finish();
      };

      for (const url of urls) {
        if (done) break;
        let entry: SocketEntry;
        try {
          entry = this.sockets.ensure(url, identity);
        } catch {
          settle(url, 'unreachable');
          continue;
        }
        if (done) break;
        entry.busy += 1;
        busy.push(entry);
        // A socket that is already up gets its REQ in this tick, as the
        // registry issues a live sub; only a socket still handshaking waits.
        const issue = () => {
            if (done) return;
            const ref: { sub: SubscriptionLike | null } = { sub: null };
            let closingOurselves = false;
            const params = {
              onevent: (ev: NostrEvent) => {
                if (done || seen.has(ev.id)) return;
                seen.add(ev.id);
                events.push(ev);
              },
              // nostr-tools fires a synthetic EOSE just before `onclose` for
              // a relay-sent CLOSED, in the same tick. One microtask lets
              // that CLOSED land first, so a refused REQ settles `closed`
              // (uncertain) rather than `eose` (an authoritative empty).
              oneose: () => {
                queueMicrotask(() => {
                  if (done || perRelay[url]) return;
                  closingOurselves = true;
                  settle(url, 'eose');
                  try {
                    ref.sub?.close();
                  } catch {
                    // closed socket
                  }
                });
              },
              onclose: () => {
                if (!closingOurselves) settle(url, 'closed');
              },
              // Behind the deadline, so only a relay EOSE can prove empty.
              eoseTimeout: maxWait + SYNTHETIC_EOSE_MARGIN_MS,
              label: spec.label ?? 'hub-query',
            };
            if (this.registry) {
              const handle = this.registry.subscribe({
                relays: [url], filters, priority: 'active', maxAttempts: 1,
                watchdogMs: maxWait, label: params.label,
                onEvent: params.onevent, onEose: params.oneose,
                onRelayClosed: params.onclose, onClosed: params.onclose,
              }, identity, 'query:', deadlineAt);
              ref.sub = { id: handle.keys[0], close: () => handle.release() };
            } else ref.sub = entry.relay.subscribe(filters, params);
            // A synchronous CLOSED may settle before subscribe returns.
            if (done || perRelay[url]) ref.sub.close();
            else subs.push(ref.sub);
        };
        const subscribe = () => {
          try { issue(); } catch { settle(url, 'unreachable'); }
        };
        if (entry.connection === 'connected') subscribe();
        else this.sockets.whenConnected(entry, maxWait, { signal }).then(subscribe, () => settle(url, 'unreachable'));
      }
      if (urls.length === 0) finish();
    });
  }
}
