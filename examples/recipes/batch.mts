import { createClient } from 'nostr-wot-sdk';
import { demoGraph } from 'nostr-wot-sdk/testing';

const { source, alice, bob, carol } = demoGraph();
const client = createClient({ trust: source });
try {
  const rows = await client.trust.batch({
    from: alice, targets: [bob, carol, bob], maxHops: 1,
  });
  console.log(rows.map(row => row.status).join(', '));
} finally {
  client.close();
}
