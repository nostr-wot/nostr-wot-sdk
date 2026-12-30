import { GraphStorage, LocalGraph } from '@nostr-wot/wot/graph';
import type { TrustSource } from '../client';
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
