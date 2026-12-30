# nostr-wot-sdk/data

[Read the online guide](https://nostrwot.com/docs/sdk/core/data) · [Choose a package](../package-guide.md) · [Migrate to v4](../package-migration.md)

Use `createClient` from `nostr-wot-sdk` for everyday public profile, note and follow queries. The advanced data modules add threads, reactions, reposts, zaps, follower lists, NIP-65 routing, shared subscriptions and browser persistence.

## Three entrypoints

| Import path | What's in it | Depends on |
|---|---|---|
| `nostr-wot-sdk/data` | Pure fetchers, parsers, outbox helper, `getPool()`, `sharedCoalescer` | `nostr-tools` |
| `nostr-wot-sdk/data/cache` | SWR cache wrapping the fetchers; observable primitive; `localStorage` persistence | + the above |
| `nostr-wot-sdk/react` | `NostrProvider`, `useProfile`, trust queries and shared signer sessions | `react` (peer) |

Install React separately when using hooks. [More about caching](https://nostrwot.com/docs/sdk/core/data-cache) · [React integration](https://nostrwot.com/docs/sdk/core/data-react)

## Install

```bash
npm install nostr-wot-sdk nostr-tools
```

---

## Vanilla fetchers (no cache, no React)

```ts
import {
  fetchProfile,
  fetchNote,
  fetchNotesByAuthor,
  fetchThread,
  fetchFollows,
  fetchEngagement,
  fetchRelayList,
  relaysForAuthor,
  setDefaultRelays,
  setProfileAggregators,
} from "nostr-wot-sdk/data";

setDefaultRelays(["wss://relay.damus.io", "wss://nos.lol"]);
setProfileAggregators(["wss://purplepag.es"]);

const profile = await fetchProfile("hex-pubkey");
// → { displayName, name, picture, banner, about, nip05, lud16, fetchedAt }

const note = await fetchNote("hex-event-id");
const notes = await fetchNotesByAuthor("hex-pubkey", { limit: 50 });
const replies = await fetchThread("hex-event-id");

const follows = await fetchFollows("hex-pubkey");
// → { pubkey, follows, fetchedAt } | null

const engagement = await fetchEngagement(["id1", "id2"]);
// → Map<id, { reactionCount, repostCount, zapTotalSats }>

// Outbox: union of defaults + the author's NIP-65 write relays
const relays = await relaysForAuthor("hex-pubkey");
const relayList = await fetchRelayList("hex-pubkey");
// → { read: string[], write: string[], event } | null
```

### Streaming variants

`streamProfile` calls your callback when it receives a newer event. It returns an unsubscribe function.

```ts
import { streamProfile } from "nostr-wot-sdk/data";

// The caller invokes the returned cleanup when the view unmounts.
export function watchProfile(pubkey: string) {
  return streamProfile(pubkey, entry => console.log(entry.name));
}
```

### Subscription coalescer

`sharedCoalescer` merges concurrent reads from across your app — DM cache, profile cache, follower lists, etc. — into a single REQ per relay-set within a 50ms window. When the last consumer unsubscribes, the underlying subscription tears down.

```ts
import { sharedCoalescer } from "nostr-wot-sdk/data";

const relays = ["wss://relay.damus.io"];
// Live subscription
const stop = sharedCoalescer.enqueue({
  filters: [{ kinds: [1], authors: ["hex"], limit: 50 }],
  relays,
  onEvent: (e) => { /* ... */ },
  onEose: (relay) => { /* ... */ },
});

// One-shot
const events = await sharedCoalescer.querySync(
  [{ kinds: [10002], authors: ["hex"], limit: 1 }],
  { relays, timeoutMs: 5000 },
);
```

---

## SWR cache layer

```ts
import {
  getProfile,
  getNote,
  getThread,
  getFollows,
  getRelayList,
  fetchEngagementBatch,
  configurePersistence,
  createKeyedObservable,
} from "nostr-wot-sdk/data/cache";

configurePersistence({ namespace: "myapp", ttlMs: 24 * 3600_000 });

const profile = await getProfile("hex-pubkey");
// Cold-loads from localStorage if cached, refreshes in the background
// from relays as newer kind-0 events arrive.
```

`configurePersistence` sets a namespace and TTL for public data in browser localStorage. The default namespace is shared across accounts. Keep sensitive account records out of this cache. Use `createKeyedObservable<K, V>()` for your own streams.

```ts
const obs = createKeyedObservable<string, number>();
const stop = obs.subscribe("key", (slot) => console.log(slot.value));
obs.set("key", 1);
stop();
```

---

### Invalidating a keyed observable

Call `store.clear()` to discard its cached slots at runtime. It clears all slots before notifying subscribers for the invalidated keys with the idle, undefined state; subscriptions remain attached for subsequent updates. Empty clears are quiet. A callback can repopulate a slot during notification. Clearing does not cancel the caller's network requests: retire stale asynchronous writers before calling it. `_reset()` is reserved for test teardown and also removes subscribers.

## React hooks

Pass a stable, application-owned client to `NostrProvider`. Configure public relay URLs when creating it. The hook reads through that client and cancels obsolete requests when the key changes or the component unmounts.

```tsx
import type { NostrClient } from "nostr-wot-sdk";
import { NostrProvider, useProfile } from "nostr-wot-sdk/react";

export function App({ client, pubkey }: { client: NostrClient; pubkey: string }) {
  return <NostrProvider client={client}><ProfileCard pubkey={pubkey} /></NostrProvider>;
}

function ProfileCard({ pubkey }: { pubkey: string }) {
  const profile = useProfile(pubkey);
  if (profile.status === "ready") {
    return <h1>{profile.data.displayName ?? profile.data.name ?? pubkey}</h1>;
  }
  if (profile.status === "error") return <p>{profile.error.message}</p>;
  return <p>{profile.status === "loading" ? "Loading…" : "No profile"}</p>;
}
```

Pass `null` to suspend the read. For trust queries, use `useTrustDistance({ from, to })` or `useTrustBatch({ from, targets })`. An unavailable source gives `unavailable`, while a completed search without a path gives `ready` with `data.status === "unreached"`. Check every row in a mixed batch. Use `useClient()` for imperative reads or subscriptions and call `client.close()` when the owner is finished.

## Session context

`NostrProvider` also provides a session shared by login controls and direct-message hooks. Pass `session` settings to attach an initial signer or clear account state on logout. Changing the client resets the session. The active session and the signer passed to `createClient` have separate lifetimes.

```tsx
import { NostrProvider, type SessionSigner } from "nostr-wot-sdk/react";
import type { NostrClient } from "nostr-wot-sdk";
import type { ReactNode } from "react";

export function Session({ client, signer, children }: {
  client: NostrClient; signer: SessionSigner; children: ReactNode;
}) {
  return (
    <NostrProvider client={client} session={{ initialSigner: signer }}>
      {children}
    </NostrProvider>
  );
}
```

Import the following hooks from `nostr-wot-sdk/react`.

| Hook | Returns |
|---|---|
| `useSession()` | `{ signer, pubkey, isLoading, error, setSigner, logout }` |
| `useSigner()` | The active `NostrSigner` or `null` |
| `usePubkey()` | The active hex pubkey or `null` |
| `useLogin()` | `(signer) => Promise<void>` callback — set the active signer |
| `useLogout()` | `() => Promise<void>` callback — drops the signer + runs `onLogout` |
| `useKEKSigner()` | A narrow `KEKSigner` (NIP-44 encrypt + decrypt + pubkey) when the active signer supports NIP-44, else `null` |

`useKEKSigner()` returns `null` until a public key and both NIP-44 methods are present. The backend can still deny an individual operation. If encrypted cache access fails, keep it disabled until the signer is ready. Do not silently store the data in plaintext.

To attach a signer through a custom login flow, call `const login = useLogin()` at the top level of the component and `await login(signer)` in the event handler. For ready-made controls see [Login components](https://nostrwot.com/docs/sdk/ui/login-components).

## Outbox model (NIP-65)

Advanced author fetchers such as `fetchProfile` can query additional relays. By default `fetchProfile` combines profile aggregators, configured defaults and the author’s kind 10002 write relays. Pass explicit relays to bypass discovery for that read. These public relay lists do not determine private-message destinations.

Override globally:

```ts
setDefaultRelays(["wss://relay.damus.io", "wss://nos.lol"]);
setProfileAggregators(["wss://purplepag.es"]);
```

Or per-call (most fetchers accept an optional `relays` override):

```ts
await fetchProfile(pubkey, ["wss://my-private-relay"]);
```

---

## Pool sharing

`nostr-wot-sdk/data` owns a single `SimplePool` instance, accessible via `getPool()`. If you have your own pool (e.g. for binary-frame coercion or NDK interop), wire it once at startup:

```ts
import { SimplePool, useWebSocketImplementation } from "nostr-tools/pool";
import { setPool } from "nostr-wot-sdk/data";

export function configurePool(implementation: typeof WebSocket) {
  useWebSocketImplementation(implementation);
  const pool = new SimplePool();
  setPool(pool);
  return pool;
}
```

Public data fetchers and DM cache subscriptions can reuse this pool. The application client manages its own transport unless you inject one. Oracle queries use HTTP.

---

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](../../packages/sdk/LICENSE) and [NOTICE](../../packages/sdk/NOTICE).

## Event collections

```ts
import type { Event } from "nostr-tools";
import { dedupeEventsNewestFirst, topHashtags } from "nostr-wot-sdk/data";

export function popularTags(relayResults: Event[]) {
  const notes = dedupeEventsNewestFirst(relayResults);
  return topHashtags(notes, 8);
}
```

`dedupeEventsNewestFirst` keeps the last occurrence of each event ID and sorts by descending `created_at`; equal timestamps retain first-ID encounter order. It accepts any event shape carrying those two fields and preserves extra fields without changing the input.

`topHashtags` counts a lowercase `t` tag once per note, ranks by frequency, and breaks ties alphabetically. Its default limit is eight. It accepts any object with a tags array. Neither helper verifies events; validate events and apply application filtering before collecting them.
