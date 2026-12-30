import { createClient, type ClientTransport, type Event, type TrustResult } from 'nostr-wot-sdk';
import { demoGraph } from 'nostr-wot-sdk/testing';

export interface FeedRow {
  name: string;
  text: string;
  result: TrustResult;
}

// These unsigned fixtures never leave the page. Only reads are supported.
function meetupRelay(bob: string, carol: string): ClientTransport {
  const events: Event[] = [];
  function author(pubkey: string, name: string, note: string) {
    const base = { pubkey, created_at: 1, tags: [], sig: '' };
    events.push(
      { ...base, id: name + '-profile', kind: 0, content: JSON.stringify({ name }) },
      { ...base, id: name + '-note', kind: 1, content: note },
    );
  }
  author(bob, 'Bob', 'I’m bringing a tiny relay to the meetup on Thursday. Who wants to try it?');
  author(carol, 'Carol', 'Count me in! I’ll bring two phones so we can try sending notes across the room.');

  return {
    async query({ filters }) {
      const matches = events.filter(event => filters.some(filter =>
        filter.authors?.includes(event.pubkey) && filter.kinds?.includes(event.kind)));
      return { events: matches, complete: true, fromCache: false, perRelay: {} };
    },
    publish() { throw new Error('This demo is read-only.'); },
    subscribe() { throw new Error('This demo only supports one-time queries.'); },
  };
}

export async function loadFeed(depth: 1 | 2, offline: boolean): Promise<FeedRow[]> {
  const { alice, bob, carol, source } = demoGraph();
  const client = createClient({
    relays: ['wss://meetup.invalid'],
    transport: meetupRelay(bob, carol),
    trust: offline ? {
      root: alice,
      local: { ...source.local, getDetails() { throw new Error('Simulated graph outage'); } },
    } : source,
  });

  try {
    const results = await client.trust.batch({ from: alice, targets: [bob, carol], maxHops: depth });
    return await Promise.all(results.map(async result => {
      const [profile, [note]] = await Promise.all([
        client.profiles.get(result.target),
        client.notes.list({ author: result.target, limit: 1 }),
      ]);
      if (!profile?.name || !note) throw new Error('The example feed is missing an author or note.');
      return { name: profile.name, text: note.content, result };
    }));
  } finally {
    client.close();
  }
}
