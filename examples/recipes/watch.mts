import { createClient } from 'nostr-wot-sdk';
import { demoTransport } from 'nostr-wot-sdk/testing';

const client = createClient({
  relays: ['wss://demo.invalid'],
  transport: demoTransport(),
});
try {
  const bob = 'b'.repeat(64);
  const stop = client.profiles.watch(bob, profile => console.log(profile.name));
  // The demo delivers its first update in a microtask.
  await Promise.resolve();
  stop();
} finally {
  client.close();
}
