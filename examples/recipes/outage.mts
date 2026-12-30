import { createClient } from 'nostr-wot-sdk';
import { demoGraph } from 'nostr-wot-sdk/testing';

const { source, alice, bob } = demoGraph();
const client = createClient({
  trust: {
    root: alice,
    local: { ...source.local, getDetails() { throw new Error('Offline'); } },
  },
});
try {
  const result = await client.trust.distance({ from: alice, to: bob });
  if (result.status === 'unavailable') {
    console.log(result.error.code);
  }
} finally {
  client.close();
}
