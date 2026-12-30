# Choose packages for a Nostr app

Start with [the SDK client](https://nostrwot.com/docs/sdk/core/setup) for public profiles, notes, follows and trust queries. Add a package when your app needs a specific capability. If you already use an earlier release, follow the [v4 migration guide](package-migration.md).

## Try a local trust query

```bash
npm install nostr-wot-sdk
```

```ts
import { createClient } from 'nostr-wot-sdk';
import { demoGraph } from 'nostr-wot-sdk/testing';

const { alice, carol, source } = demoGraph();
const client = createClient({ trust: source });
try {
  const result = await client.trust.distance({ from: alice, to: carol });
  if (result.status === 'found') console.log(result.hops); // 2
} finally {
  client.close();
}
```

The fixture uses three synthetic public keys and runs offline. To read profiles, pass `relays` to `createClient` and call `client.profiles.get(pubkey)`. To query an Oracle, choose `trust: { oracle: url }`. The server receives the root and target public keys. A local source uses `trust: { local: graph.asWoTSource(), root }` and never falls back to HTTP. Use `unreached` for a completed search with no path within the depth limit. Show `unavailable` separately when the source fails.

## Pick a starting point

| Goal | Install | First import |
| --- | --- | --- |
| Read public data, query trust or prepare notes | [`nostr-wot-sdk`](../packages/sdk/README.md) | `createClient` from `nostr-wot-sdk` |
| Use the client in React | `nostr-wot-sdk` and `react` | `NostrProvider`, `useProfile` and `useTrustDistance` from [`nostr-wot-sdk/react`](modules/data.md#react-hooks) |
| Add a login button | [`@nostr-wot/ui`](../packages/ui/README.md), `react` and `react-dom` | `LoginButton` from `@nostr-wot/ui` |
| Verify a login on an HTTP server | [`@nostr-wot/auth`](../packages/auth/README.md) | `createAuthService` from `@nostr-wot/auth` and `loginWithSigner` from `@nostr-wot/auth/client` |
| Send a private message | [`@nostr-wot/dm`](../packages/dm/README.md) | `initDMSession` and `sendDMWithReceipt` from `@nostr-wot/dm/cache` |
| Pay an invoice or request a zap | [`@nostr-wot/wallet`](../packages/wallet/README.md) | `NwcClient` and `requestZapInvoice` from `@nostr-wot/wallet` |
| Crawl follows locally or use the Oracle API directly | [`@nostr-wot/wot`](../packages/wot/README.md) | `WotGraph` from [`@nostr-wot/wot/graph`](modules/graph.md) or `WoT` from `@nostr-wot/wot` |
| Build a signer, mobile wallet or extension | [`@nostr-wot/identity`](../packages/identity/README.md) | `SignerCore` from `@nostr-wot/identity/signing` |
| Verify a post-quantum key attestation | [`@nostr-wot/pq`](../packages/pq/README.md) | `verifyAttestation` from `@nostr-wot/pq` |

Install package names only. For example, `nostr-wot-sdk/react` is an import path inside `nostr-wot-sdk`. Declare every package your application imports and satisfy its peer dependencies, including `nostr-tools` where required. Use one compatible copy of React and the SDK across your app so providers and hooks share state.

## Advanced modules

| Import | Reach for this when you need |
| --- | --- |
| [`nostr-wot-sdk/data`](modules/data.md) | Social fetchers, threads, engagement, NIP-65 discovery or the shared subscription coalescer |
| [`nostr-wot-sdk/data/cache`](modules/data.md#swr-cache-layer) | Cached reads, browser persistence or keyed observables |
| [`nostr-wot-sdk/relay`](modules/relay.md) | Relay URL validation, pool management, batching and statistics |
| [`nostr-wot-sdk/relay/hub`](modules/relay.md#relayhub) | Identity-scoped subscriptions, cancellable queries and authentication policy |
| [`nostr-wot-sdk/signers`](modules/signers.md) | Permission to sign through a browser extension, remote signer or iframe provider |
| [`nostr-wot-sdk/blossom`](modules/blossom.md) | Signed uploads, encrypted attachments, mirrors and deletion |
| [`nostr-wot-sdk/storage`](modules/storage.md) | A storage interface, namespaced access or an in-memory test store |
| [`@nostr-wot/identity/accounts`](modules/accounts.md) | Account import, seed derivation and NIP-49 key encryption |
| [`@nostr-wot/identity/vault`](modules/vault.md) | Scoped secret access, password vaults and [passkey recovery](passkey-recovery.md) |
| [`@nostr-wot/identity/permissions`](modules/permissions.md) | Caller, method, kind and authentication destination rules |
| [`@nostr-wot/identity/signing`](modules/signer-core.md) | A host approval pipeline or an in-process `PrivateKeySigner` |
| [`@nostr-wot/identity/bunker`](modules/bunker.md) | A NIP-46 responder that delegates authorization to your handler |

## Decide what can leave the device

- **Public data** — The client uses the relays you provide. Advanced social fetchers can discover additional public relays. Signing and publishing are separate calls. Check every publish result before reporting acceptance.
- **Private messages** — NIP-17 sends only to the recipient’s advertised kind 10050 inbox. Handle missing inboxes explicitly. A sender copy needs its own routing. Use a signer with explicit hybrid support for post-quantum messages.
- **Authentication** — UI sessions use ephemeral signer credentials by default. Supply protected storage to remember them. For server sessions, bind the signed event to the exact verification URL and implement consume-once challenge storage when required.
- **Wallets** — Treat a Nostr Wallet Connect URI as a secret. If a payment outcome is unknown, reconcile with the wallet before retrying.
- **Signer hosts** — Keep secret keys inside the trusted host. Supply trusted caller identity, permissions, approval UI, storage and unlock handling. NIP-46 transport alone grants no permission to sign.

## Runtime and cleanup

Use ESM imports. Browser signers require a compatible provider, relay clients need WebSockets and the graph can persist to IndexedDB where available. Initialize mobile polyfills before importing [identity modules](../packages/identity/README.md#runtime-requirements). Use the testing entry point for offline graphs and fake relays.

Keep one client per application scope. Stop watchers when a view unmounts and call `client.close()` on teardown. The caller owns injected transports and signers. Cancel abandoned pairing handles, close remote signers and clear or partition account data on logout. In React, pass a stable client to `NostrProvider` and let its owner close it.
