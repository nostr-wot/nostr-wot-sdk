import { GraphStorage, LocalGraph } from '@nostr-wot/wot/graph';
import { matchFilters } from 'nostr-tools/filter';
import type { ClientTransport, Event, TrustSource } from '../client';
export { FakeRelay, FakeRelayFactory } from '../relay/hub/fake-relay';

/** Synthetic public identifiers. No key material, IndexedDB or relay connection. */
export function demoGraph() {
  const alice = 'a'.repeat(64), bob = 'b'.repeat(64), carol = 'c'.repeat(64);
  const storage = new GraphStorage('demo');
  storage.saveFollows(alice, [bob]);
  storage.saveFollows(bob, [carol]);
  const graph = new LocalGraph(storage);
  const getDetails = (to: string, maxHops?: number) => graph.getDistance(alice, to, maxHops);
  const source: TrustSource = { root: alice, local: {
    getRoot: () => alice,
    getDetails,
    getDistance: (to, maxHops) => getDetails(to, maxHops)?.hops ?? null,
    isInMyWoT: (to, maxHops) => getDetails(to, maxHops) !== null,
    filterByWoT: (keys, opts) => keys.filter(key => getDetails(key, opts?.maxHops) !== null),
  }};
  return {alice, bob, carol, source};
}

/** In-memory, read-only fixture. Bob's unsigned profile never reaches a relay. */
export function demoTransport(): ClientTransport {
  const profile: Event = {
    id: '0'.repeat(64), pubkey: 'b'.repeat(64), created_at: 1, kind: 0,
    content: JSON.stringify({ name: 'Bob' }), tags: [], sig: '',
  };
  return {
    async query({ filters }) {
      const events = matchFilters([...filters], profile) ? [structuredClone(profile)] : [];
      return { events, complete: true, fromCache: false, perRelay: {} };
    },
    subscribe({ filters, relays, onEvent, onEose }) {
      let active = true;
      queueMicrotask(() => {
        for (const relay of relays) {
          if (active && matchFilters([...filters], profile)) onEvent(structuredClone(profile), relay);
          if (active) onEose?.(relay);
        }
      });
      return { keys: [], shared: false, setPriority() {}, release() { active = false; } };
    },
    publish() { throw new Error('The demo transport is read-only.'); },
  };
}
