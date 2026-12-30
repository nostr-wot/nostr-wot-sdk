import { createClient } from 'nostr-wot-sdk';

const client = createClient();
try {
  const draft = client.notes.prepare('Hello from Nostr');
  console.log(draft.kind, draft.content);
} finally {
  client.close();
}
