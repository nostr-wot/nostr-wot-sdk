# Migrate to nostr-wot-sdk v4

The [v4 client](https://nostrwot.com/docs/sdk/core/setup) owns public reads, trust queries and explicit signing and publishing. The previous root Web-of-Trust API, convenience exports and wrapper packages have moved. Migrate each import to its owner and declare that owner as a direct dependency. See the [package guide](package-guide.md) for the eight packages and their runtime requirements.

## 1. Choose a trust API

To keep the `WoT` class and its method names, replace `import { WoT } from "nostr-wot-sdk"` with `import { WoT } from "@nostr-wot/wot"`. The standalone class still defaults to a public Oracle. To keep searches on the device, pass `source: graph.asWoTSource()`. A local graph must already have a root and follow data.

For a new client, select an Oracle or a local source explicitly. This function shares a client across calls and lets the application own its lifetime.

```ts
import { createClient } from 'nostr-wot-sdk';

export function createDirectory(oracle: string) {
  const client = createClient({ trust: { oracle } });
  return {
    async describe(from: string, to: string) {
      const result = await client.trust.distance({ from, to, maxHops: 3 });
      switch (result.status) {
        case 'found': return String(result.hops) + ' hops';
        case 'unreached': return 'No path within three hops';
        case 'unavailable': return 'Trust lookup unavailable';
      }
    },
    close: () => client.close(),
  };
}
```

The endpoint receives the queried public keys. `client.trust.batch({ from, targets })` returns one row per requested position, including duplicates. Handle each status separately. In the standalone API, `lookupBatch` and other batch methods reject on service errors. HTTP 404 indicates a missing route. A successful search can return `distance: null` when the target was unreached.

## 2. Replace application imports

| Previous import | v4 import | What to change |
| --- | --- | --- |
| `@nostr-wot/data`, `@nostr-wot/data/cache` | [`nostr-wot-sdk/data` and `/data/cache`](modules/data.md) | Keep the advanced fetchers, or move common reads to `client.profiles`, `client.notes` and `client.follows`. |
| `@nostr-wot/relay` | [`nostr-wot-sdk/relay`](modules/relay.md) | Import `createRelayHub` from `nostr-wot-sdk/relay/hub` for managed subscriptions. |
| `@nostr-wot/signers` | [`nostr-wot-sdk/signers`](modules/signers.md) | Use browser and remote signer clients here. Move local private keys to the identity package. |
| `@nostr-wot/blossom` | [`nostr-wot-sdk/blossom`](modules/blossom.md) | Supply the signer directly to signed operations. |
| `@nostr-wot/storage` | [`nostr-wot-sdk/storage`](modules/storage.md) | Retain your host adapter and namespaces. |
| `@nostr-wot/graph` or `nostr-wot-sdk/graph` | [`@nostr-wot/wot/graph`](modules/graph.md) | Use `@nostr-wot/wot/graph/react` for either prior `/graph/react` entry point. |
| `nostr-wot-sdk/dm` and `/dm/react` | [`@nostr-wot/dm`](../packages/dm/README.md) and `@nostr-wot/dm/react` | Use `@nostr-wot/dm/cache` for delivery receipts and cache sessions. |
| `nostr-wot-sdk/wallet` and `/wallet/react` | [`@nostr-wot/wallet`](../packages/wallet/README.md) and `@nostr-wot/wallet/react` | Use `@nostr-wot/wallet/nwc` when you own the transport. |
| `nostr-wot-sdk/auth` | [`@nostr-wot/auth`](../packages/auth/README.md) | Use `/client` in the browser and `/next` in Next.js routes. |
| `nostr-wot-sdk/ui` | [`@nostr-wot/ui`](../packages/ui/README.md) | Import the optional stylesheet from `@nostr-wot/ui/styles.css`. |

The application SDK keeps `/data`, `/data/cache`, `/relay`, `/relay/hub`, `/signers`, `/blossom` and `/storage`. Use `nostr-wot-sdk/testing` for deterministic local graphs and fake relays. Advanced `/data` fetchers can query extra relays through NIP-65. The new client contacts the explicit `relays` you configure for public data.

## 3. Migrate React providers and hooks

Replace `NostrSdkProvider`, `NostrDataProvider` and `RelayProvider` with one `NostrProvider` from `nostr-wot-sdk/react`. The old `nostr-wot-sdk/data/react`, `nostr-wot-sdk/relay/react`, `@nostr-wot/data/react` and `@nostr-wot/relay/react` paths are removed. The application creates a stable client with explicit relay URLs, passes it to the provider and closes it on teardown.

```tsx
import type { NostrClient } from 'nostr-wot-sdk';
import { NostrProvider, useProfile } from 'nostr-wot-sdk/react';

export function App({ client, pubkey }: { client: NostrClient; pubkey: string }) {
  return <NostrProvider client={client}><Profile pubkey={pubkey} /></NostrProvider>;
}

function Profile({ pubkey }: { pubkey: string }) {
  const state = useProfile(pubkey);
  if (state.status === 'loading') return <span>Loading…</span>;
  if (state.status === 'error') return <span>{state.error.message}</span>;
  if (state.status !== 'ready') return <span>No profile</span>;
  return <span>{state.data.displayName ?? state.data.name ?? pubkey}</span>;
}
```

- `useProfile` returns query state. Read `data` after a `ready` result. `useTrustDistance` and `useTrustBatch` also distinguish unavailable sources. For standalone `WoTProvider` and `useWoT`, use `@nostr-wot/wot/react`.
- Import `useSession`, `useLogin`, `useLogout`, `useSigner`, `usePubkey` and `useKEKSigner` from `nostr-wot-sdk/react`. The provider accepts optional session settings via `session`. Replacing the client resets that session.
- Other social and relay hooks have no direct replacement. Use `useClient()` with `client.notes.list`, `client.notes.watch` or `client.follows.list`. For threads, engagement, cache configuration and connection status, use [data](modules/data.md) and [relay](modules/relay.md) APIs directly. Dispose watchers and abort abandoned reads when effects clean up.

## 4. Move signer-host imports

| Previous import | New import |
| --- | --- |
| `@nostr-wot/accounts` | [`@nostr-wot/identity/accounts`](modules/accounts.md) |
| `@nostr-wot/vault` | [`@nostr-wot/identity/vault`](modules/vault.md) |
| `@nostr-wot/permissions` | [`@nostr-wot/identity/permissions`](modules/permissions.md) |
| `@nostr-wot/signer-core` | [`@nostr-wot/identity/signing`](modules/signer-core.md) |
| `PrivateKeySigner` and `PrivateKeySignerOptions` from `nostr-wot-sdk/signers` or `@nostr-wot/signers` | [`@nostr-wot/identity/signing`](modules/signer-core.md) |
| `@nostr-wot/bunker` | [`@nostr-wot/identity/bunker`](modules/bunker.md) |

Import identity modules with ESM. Preserve vault formats, recovery records, permission keys and trusted caller identity. Direct key signing bypasses host policy. Use `SignerCore` when handling requests from other callers. A host that supports hybrid encryption must reject unsupported schemes and avoid silently downgrading a request.

## 5. Update dependencies and verify behavior

For a React app that reads public profiles and uses a browser signer, the dependency change looks like this.

```bash
npm install nostr-wot-sdk@^4 nostr-tools react
npm uninstall @nostr-wot/data @nostr-wot/signers
```

Add compatible capability packages only where imported. The matching lines are `@nostr-wot/wot@^4`, `@nostr-wot/identity@^2`, `@nostr-wot/dm@^3`, `@nostr-wot/ui@^3`, `@nostr-wot/wallet@^3`, `@nostr-wot/auth@^6` and `@nostr-wot/pq@^1.0.0`. The UI also requires `react-dom`. Remove old direct dependencies after migrating application code, tests and tooling. Update the lockfile and check a clean install.

Verify these behaviors in the features you use.

- Sign in and switch accounts. Signer credentials are ephemeral by default. To keep remembered logins, supply protected storage and handle existing plaintext records explicitly. Server login requires a matching verification URL.
- Abort a public read and stop a subscription. Close clients and separately release any transport or signer you supplied.
- Exercise an empty trust search and a service outage. Confirm that local graph lookups stay local.
- Send a test message to a controlled inbox. A missing kind 10050 inbox or zero accepted relays now rejects the send. Inspect `sendDMWithReceipt` for per-relay results. A failed sender copy after acceptance must never trigger an automatic resend.
- For wallets, reconcile an unknown payment outcome before submitting another request. Test vault unlock, recovery and permission revocation in signer hosts.
