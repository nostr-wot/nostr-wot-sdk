import { createClient } from 'nostr-wot-sdk';
import { demoGraph } from 'nostr-wot-sdk/testing';

const { source, alice, carol } = demoGraph();
const client = createClient({ trust: source });
try {
  const result = await client.trust.distance({ from: alice, to: carol, maxHops: 2 });
  console.log(result.status === 'found' ? `${result.hops} hops` : result.status);
} finally {
  client.close();
}
