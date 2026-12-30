import { createClient, type NostrSigner } from 'nostr-wot-sdk';

// An application can ask a signer for approval without handling its keys.
const signer: NostrSigner = {
  async getPublicKey() { return 'b'.repeat(64); },
  async signEvent() { throw new Error('Request declined'); },
};

const client = createClient({ signer });
try {
  const draft = client.notes.prepare('A draft for review');
  await client.events.sign(draft);
} catch (error) {
  if (!(error instanceof Error)) throw error;
  console.log(error.message);
} finally {
  client.close();
}
