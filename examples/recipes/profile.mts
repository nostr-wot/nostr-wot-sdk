import { createClient } from 'nostr-wot-sdk';
import { demoTransport } from 'nostr-wot-sdk/testing';

const client = createClient({
  relays: ['wss://demo.invalid'],
  transport: demoTransport(),
});
try {
  const npub = 'npub1hwamhwamhwamhwamhwamhwamhwamhwamhwamhwamhwamhwamhwasxw04hu';
  const profile = await client.profiles.get(npub);
  console.log(profile?.name ?? 'Profile missing');
} finally {
  client.close();
}
