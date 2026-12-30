import { verifyEvent, type Event, type EventTemplate, type Filter } from 'nostr-tools';
import { createRelayHub } from '../relay/hub/hub';
import { createNostrRelayFactory } from '../relay/hub/nostr-relay-factory';
import type { RelayHub, PublishResult } from '../relay/hub/types';
import { parseRelayUrl } from '../relay/url';
import { parseKind0, type ProfileEntry } from '../data/parsers/kind0';
import type { NoteEntry } from '../data/fetchers/note';
import type { NostrSigner } from '../signers/types';
import { ClientError, publicKey } from './errors';
import { createTrust, type TrustClient, type TrustSource } from './trust';

export { ClientError, publicKey };
export type { TrustSource, TrustResult, TrustQuery, TrustBatchQuery, TrustClient } from './trust';
export type { NostrSigner, ProfileEntry, NoteEntry, PublishResult, Event, EventTemplate };

export type ClientTransport = Pick<RelayHub, 'subscribe' | 'query' | 'publish'>;
export interface ClientOptions {
  /** Exact destinations for public data. No discovery or implicit external services. */
  relays?: readonly string[];
  trust?: TrustSource;
  /** Caller-owned. Preconfigure its session identity before passing a shared hub. */
  transport?: ClientTransport;
  /** Signing is always explicit. A supplied signer remains caller-owned. */
  signer?: NostrSigner;
}
export interface ReadOptions { signal?: AbortSignal }
export interface NoteQuery extends ReadOptions { author: string; limit?: number; until?: number }
export interface NostrClient {
  readonly relays: readonly string[];
  readonly signal: AbortSignal;
  readonly trust: TrustClient;
  readonly profiles: {
    get(pubkey: string, options?: ReadOptions): Promise<ProfileEntry | null>;
    watch(pubkey: string, onUpdate: (profile: ProfileEntry) => void, options?: ReadOptions): () => void;
  };
  readonly notes: {
    list(options: NoteQuery): Promise<NoteEntry[]>;
    watch(options: NoteQuery, onUpdate: (note: NoteEntry) => void): () => void;
    prepare(content: string, tags?: string[][]): EventTemplate;
  };
  readonly follows: { list(pubkey: string, options?: ReadOptions): Promise<string[]> };
  readonly events: {
    watch(filter: Filter, onEvent: (event: Event) => void, options?: ReadOptions): () => void;
    sign(template: EventTemplate, signer?: NostrSigner): Promise<Event>;
    publish(event: Event): Promise<readonly PublishResult[]>;
  };
  close(): void;
}

function newest(a: Event, b: Event) {
  return b.created_at - a.created_at || a.id.localeCompare(b.id);
}

function note(event: Event): NoteEntry {
  return { id: event.id, pubkey: event.pubkey, createdAt: event.created_at, content: event.content, tags: event.tags };
}

function notesFilter({author, limit = 20, until}: NoteQuery): Filter {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500)
    throw new ClientError('INVALID_LIMIT', 'Limit must be between 1 and 500');
  if (until !== undefined && (!Number.isSafeInteger(until) || until < 0))
    throw new ClientError('INVALID_UNTIL', 'Expected a Unix timestamp in seconds');
  return { authors: [publicKey(author)], kinds: [1], limit, ...(until !== undefined && { until }) };
}

/** Read-only by default. Resources are created lazily and live for one client. */
export function createClient(options: ClientOptions = {}): NostrClient {
  const { transport, signer } = options;
  const relays = Object.freeze([...new Set((options.relays ?? []).map(value => {
    const url = parseRelayUrl(value, {policy: 'local-ws'});
    if (!url || url.hash) throw new ClientError('INVALID_RELAY', 'Expected a secure relay URL or local test relay');
    return url.href;
  }))]);
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const trust = createTrust(options.trust, signal);
  let owned: RelayHub | undefined;
  const stops = new Set<() => void>();

  function connection(): ClientTransport {
    signal.throwIfAborted();
    if (!relays.length) throw new ClientError('RELAYS_REQUIRED', 'Provide relays to use public data');
    if (transport) return transport;
    if (!owned) {
      owned = createRelayHub({relayFactory: createNostrRelayFactory()});
      owned.setIdentity({ id: 'session', pubkey: null, signer: null, authPolicy: 'never-auth' });
    }
    return owned;
  }

  async function read(filter: Filter, options?: ReadOptions): Promise<Event[]> {
    const scope = options?.signal ? AbortSignal.any([signal, options.signal]) : signal;
    scope.throwIfAborted();
    const response = await connection().query({ filters: [filter], relays, signal: scope });
    scope.throwIfAborted();
    if (!response.complete && !response.events.length) {
      throw new ClientError('RELAYS_UNAVAILABLE', 'The relay query did not complete');
    }
    return [...response.events].sort(newest);
  }

  function watch(filter: Filter, onEvent: (event: Event) => void, abort?: AbortSignal) {
    abort?.throwIfAborted();
    let closed = false;
    const subscription = connection().subscribe({ filters: [filter], relays,
      onEvent: event => { if (!closed && !signal.aborted && !abort?.aborted) onEvent(event); },
    });
    function stop() {
      if (closed) return;
      closed = true;
      stops.delete(stop);
      abort?.removeEventListener('abort', stop);
      subscription.release();
    }
    stops.add(stop);
    abort?.addEventListener('abort', stop, {once: true});
    if (signal.aborted || abort?.aborted) stop();
    return stop;
  }

  return {
    relays, signal, trust,
    profiles: {
      async get(key, options) {
        const [profile] = await read({ kinds: [0], authors: [publicKey(key)], limit: 1 }, options);
        return profile ? parseKind0(profile) : null;
      },
      watch(key, onUpdate, options) {
        let last: Event | undefined;
        return watch({ kinds: [0], authors: [publicKey(key)], limit: 1 }, event => {
          if (!last || newest(event, last) < 0) {
            last = event;
            onUpdate(parseKind0(event));
          }
        }, options?.signal);
      },
    },
    notes: {
      async list(query) {
        const filter = notesFilter(query);
        return (await read(filter, query)).slice(0, filter.limit).map(note);
      },
      watch(query, onUpdate) {
        return watch(notesFilter(query), event => onUpdate(note(event)), query.signal);
      },
      prepare(content, tags = []) {
        signal.throwIfAborted();
        return {kind: 1, content, tags: tags.map(tag => [...tag]), created_at: Math.floor(Date.now()/1000)};
      },
    },
    follows: {
      async list(key, options) {
        const [event] = await read({ kinds: [3], authors: [publicKey(key)], limit: 1 }, options);
        return [...new Set((event?.tags ?? []).filter(t => t[0] === 'p' && /^[a-f0-9]{64}$/.test(t[1])).map(t => t[1]))];
      },
    },
    events: {
      watch(filter, onEvent, options) {
        return watch(structuredClone(filter), onEvent, options?.signal);
      },
      async sign(template, provider = signer) {
        signal.throwIfAborted();
        if (!provider) throw new ClientError('SIGNER_REQUIRED', 'Choose a signer first');
        const pubkey = publicKey(await provider.getPublicKey());
        signal.throwIfAborted();
        const signed = await provider.signEvent(structuredClone(template));
        signal.throwIfAborted();
        if (signed.pubkey !== pubkey || signed.kind !== template.kind || signed.content !== template.content ||
            signed.created_at !== template.created_at || JSON.stringify(signed.tags) !== JSON.stringify(template.tags) ||
            !verifyEvent(structuredClone(signed))) throw new ClientError('SIGNATURE_MISMATCH', 'Signer returned a different or invalid event');
        return signed;
      },
      async publish(event) {
        const copy = structuredClone(event);
        if (copy.kind === 1059 || copy.kind === 4) throw new ClientError('PRIVATE_EVENT', 'Use the DM routing policy for private events');
        if (!verifyEvent(copy)) throw new ClientError('INVALID_EVENT', 'Expected a valid signed event');
        return connection().publish({ event: copy, relays, authMode: 'never' });
      },
    },
    close() {
      if (signal.aborted) return;
      lifetime.abort(new ClientError('CLIENT_CLOSED', 'Client is closed'));
      for (const stop of stops) stop();
      owned?.dispose();
    },
  };
}
