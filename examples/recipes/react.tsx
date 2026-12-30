'use client';

import { createRoot } from 'react-dom/client';
import { createClient } from 'nostr-wot-sdk';
import { demoGraph } from 'nostr-wot-sdk/testing';
import { NostrProvider, useTrustDistance } from 'nostr-wot-sdk/react';

const { source, alice, carol } = demoGraph();

function Distance() {
  const state = useTrustDistance({ from: alice, to: carol, maxHops: 2 });
  if (state.status === 'error') return <p>{state.error.message}</p>;
  if (state.status === 'unavailable') return <p>Graph unavailable</p>;
  if (state.status !== 'ready') return <p>Loading…</p>;
  return <p>{state.data.status === 'found' ? `${state.data.hops} hops` : 'Out of range'}</p>;
}

const client = createClient({ trust: source });
const root = createRoot(document.getElementById('root')!);
root.render(<NostrProvider client={client}><Distance /></NostrProvider>);

window.addEventListener('pagehide', () => {
  root.unmount();
  client.close();
}, { once: true });
