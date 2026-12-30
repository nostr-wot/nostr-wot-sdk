# @nostr-wot/dm

[Online documentation](https://nostrwot.com/docs/sdk/dm) · [Package guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-guide.md) · [Migrate to v4](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-migration.md)

Send NIP-17 direct messages, subscribe to an inbox and store conversations. Start with [`sendDMWithReceipt`](https://nostrwot.com/docs/sdk/dm/inbox-cache) for signed inbox discovery and per-relay results. The root module constructs envelopes without publishing them.

| Entry | What's in it | Depends on |
|---|---|---|
| `@nostr-wot/dm` | Crypto primitives: NIP-04 encrypt/decrypt, NIP-17 seal + gift-wrap | `nostr-tools`, `nostr-wot-sdk/signers` |
| `@nostr-wot/dm/cache` | Per-session inbox: live subscription, auto-decrypt, send, backfill, read cursors, encrypted-at-rest storage | + `nostr-wot-sdk/relay/hub` |
| `@nostr-wot/dm/react` | Hooks: `useDMSession`, `useThread`, `useConversations`, `useUnreadCount`, … | + `react` (peer) |

## Install

```bash
npm install @nostr-wot/dm nostr-wot-sdk nostr-tools
# add React when using /react
```

---

## Layering

The DM package prepares the rumor and gift wrap. A signer performs NIP-44 operations with the identity key. For a hybrid message, verify the recipient’s kind 10203 attestation with `@nostr-wot/pq`, provide the public ML-KEM key in base64 and use a signer that explicitly supports this scheme. `Nip46Signer` rejects hybrid sealing. A NIP-07 extension must implement the additional options. Never retry a failed hybrid request with a weaker scheme.

```ts
import { buildChatMessage, sealAndGiftWrap } from "@nostr-wot/dm";
import type { NostrSigner } from "nostr-wot-sdk/signers";

export async function wrapHybrid(signer: NostrSigner, to: string, recipientKemKey: string) {
  const inner = buildChatMessage(await signer.getPublicKey(), to, "hello");
  return sealAndGiftWrap(signer, to, inner, {
    pq: { scheme: "pq", recipientKemKey },
  });
}
```

---

## Layer 1 — Crypto primitives

`@nostr-wot/dm` (the root entry) exposes pure, signer-driven encryption/decryption. No subscriptions, no cache.

### NIP-17 sealed messages (recommended)

The gift wrap hides the sender’s public key inside the encrypted seal. Relays can see the recipient in the outer `p` tag. The seal and wrap timestamps are randomized over the previous two days. Network timing can still reveal metadata.

```ts
import { buildChatMessage, sealAndGiftWrap, unwrapGiftWrap } from "@nostr-wot/dm";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import type { Event } from "nostr-tools";

export async function wrap(signer: NostrSigner, to: string, content: string) {
  const inner = buildChatMessage(await signer.getPublicKey(), to, content);
  return sealAndGiftWrap(signer, to, inner);
}

export async function receive(recipientSigner: NostrSigner, giftWrap: Event) {
  const { message, senderPubkey } = await unwrapGiftWrap(recipientSigner, giftWrap);
  return { senderPubkey, content: message.content };
}
```

### NIP-04 (legacy)

Kind 4 exposes both sender and recipient. Use this legacy scheme only when the participants explicitly choose it. Do not automatically fall back to it after a NIP-17 failure.

```ts
import { encryptNip04, decryptNip04 } from "@nostr-wot/dm";
import type { NostrSigner } from "nostr-wot-sdk/signers";

export async function legacyRoundTrip(signer: NostrSigner, to: string) {
  const event = await encryptNip04(signer, to, "hello");
  return decryptNip04(signer, event);
}
```

---

## Layer 2 — Cache (`/cache`)

The cache subscribes to inbound events, decrypts through the signer and deduplicates messages. By default each session owns a separate unauthenticated relay hub. Pass a configured `transport` implementing `ClientTransport` to share your application’s relay connections. Discovery, sending, live subscriptions and backfill all use the same transport. Your application owns any injected transport and must close it separately.

### Bootstrap a session

```ts
import { initDMSession, sendDMWithReceipt, closeDMSession } from "@nostr-wot/dm/cache";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import type { ClientTransport } from "nostr-wot-sdk";

export async function sendMessage(
  signer: NostrSigner, relays: string[], partner: string, content: string,
  transport?: ClientTransport, signal?: AbortSignal,
) {
  const session = await initDMSession({
    myPubkey: await signer.getPublicKey(), signer, relays, transport, signal,
  });
  try {
    return await sendDMWithReceipt(session, partner, content, { selfCopy: true });
  } finally {
    closeDMSession(session);
  }
}
```

`sendDMWithReceipt` queries the session relays for the recipient’s signed kind 10050 event. The newest valid event controls the entire destination list. Only public WSS addresses in `relay` tags qualify. The session defaults and public NIP-65 write relays never supplement those destinations. A relay can see the recipient’s public key on each envelope. [NIP-17 publishing rules](https://github.com/nostr-protocol/nips/blob/master/17.md#publishing)

Treat the message as pending until the promise resolves. The cache updates after one or more recipient relays accept the event. Check each relay’s `status` for `accepted`, `rejected`, or `unreachable`. Acknowledgement establishes relay acceptance only. It does not show whether the recipient read the message. The event-only `sendDM` follows the same routing and acceptance rules.

| DMDeliveryError code | Handling |
|---|---|
| `DM_INBOX_MISSING` | No usable inbox was found. Wait for the recipient to announce one. |
| `DM_DISCOVERY_FAILED` | Discovery failed before sending. Check connectivity. |
| `DM_NOT_ACCEPTED` | No acknowledgement was received. Inspect `error.relays` before deciding whether to retry. |

Opt in to multi-device history with `selfCopy: true`. The sender gets a separately sealed copy of the same rumor through the sender’s own kind 10050 relays. If `receipt.selfCopy?.status === "failed"`, the recipient’s relay already accepted its copy. Do not resend the message. When using post-quantum sealing, pass `selfCopy: { pq: { scheme: "pq", recipientKemKey: myKemKey } }` with the sender’s own key to avoid a downgrade. The legacy NIP-04 option rejects both PQ and sender-copy options.

`subscribeInbox` reads NIP-04 on the session relays and gift wraps on the discovered inbox. Setting `discoverInboxRelays: false` uses the configured session relays for live and historical incoming gift wraps. Outbound NIP-17 delivery always looks up the recipient’s inbox.

### Session lifetime

Use `subscribeInbox(session)` to start live delivery. Its return value stops that subscription. Calling `closeDMSession(session)`, `session.close()` or aborting the signal passed to `initDMSession` stops the entire session. This releases subscriptions, cancels pending queries and prevents stale results from updating the inbox. A publish already handed to a relay cannot be recalled. An acknowledgement arriving after closure is still returned to the caller. No further sender copy starts.

Sessions for one public key share an in-memory conversation cache. Close a view’s own session on teardown. To sign out everywhere in this process for an account, use `clearDMSession(myPubkey)`. The optional storage wipe covers persisted messages. Device-local read cursors are separate.

### Inbox-relay discovery + publishing (kind 10050)

```ts
import { fetchInboxRelays, publishInboxRelays, type DMSession } from "@nostr-wot/dm/cache";

export async function configureInbox(session: DMSession, selected: string[]) {
  const { signer, myPubkey, relays, transport } = session;
  const previous = await fetchInboxRelays(myPubkey, relays, transport);
  const event = await publishInboxRelays(signer, relays, selected, transport);
  return { previous, event };
}
```

Standalone helpers can borrow the optional transport argument or use a short-lived hub. `fetchInboxRelays` returns an empty list if the account has no usable inbox. Publishing an inbox announcement requires at least one acknowledgement.

### Historical backfill

`subscribeInbox` starts a live subscription. Use `backfillInbox` to fetch older gift wraps and legacy messages in bounded windows. Pass `nip17Only: true` to skip legacy messages.

```ts
import { backfillInbox, type DMSession } from "@nostr-wot/dm/cache";

export function loadHistory(session: DMSession) {
  return backfillInbox(session, {
    windows: 12,        // 30 days per window
    limit: 200,         // per window and filter
    minPartners: 50,    // stop when enough partners have been found
    timeoutMs: 30_000,
  });
}
```

### Read cursors (device-local)

Read state is intentionally **never** synced to relays — no server should know who you're DMing. Read cursors live in `localStorage`, keyed per account.

```ts
import {
  markRead, getUnreadCount, getUnreadCounts, detectScheme, getThread,
} from "@nostr-wot/dm/cache";

export function markThreadRead(myPubkey: string, partner: string) {
  markRead(myPubkey, partner);
  return {
    unread: getUnreadCount(myPubkey, partner),
    allUnreads: getUnreadCounts(myPubkey),
    recentScheme: detectScheme(getThread(myPubkey, partner)),
  };
}
```

### Encrypted-at-rest storage

Wrap a `DMStorage` adapter with AES-GCM to protect message bodies at rest. A NIP-44 self-encrypted key is stored locally. The wrapper leaves indexing metadata visible, including partner identifiers. Code executing in the active application can still read decrypted messages.

```ts
import {
  initDMSession, localStorageDMStorage, getOrCreateCacheKey, wrapStorageWithEncryption,
} from "@nostr-wot/dm/cache";
import type { NostrSigner } from "nostr-wot-sdk/signers";

export async function openEncryptedInbox(signer: NostrSigner, relays: string[]) {
  const myPubkey = await signer.getPublicKey();
  const backend = localStorageDMStorage();
  if (!backend) throw new Error("Browser storage unavailable");
  const key = await getOrCreateCacheKey(myPubkey, signer);
  const storage = wrapStorageWithEncryption(backend, key);
  return initDMSession({ myPubkey, signer, relays, storage });
}
```

### Custom storage backends

```ts
import type { DMStorage, DMMessage } from "@nostr-wot/dm/cache";

type Conversations = Record<string, DMMessage[]>;
interface Database {
  get(key: string): Promise<Conversations | undefined>;
  put(key: string, conversations: Conversations): Promise<void>;
}

export function storageFor(db: Database): DMStorage {
  return {
    async load(key) { return (await db.get(key)) ?? {}; },
    async save(key, conversations) { await db.put(key, conversations); },
  };
}
```

### Auto-persist + eviction

When you pass a `storage` to `initDMSession`, the session auto-persists on a debounce (default 500ms) after every cache mutation. Set `autoPersist: false` for manual control, or tune the debounce with `autoPersistDebounceMs`.

After each mutation the session calls `evictIfNeeded(myPubkey, evictionCap)` with a default cap of 2,000. Until you register a follow set, every partner is protected.

```ts
import { setFollowSet } from "@nostr-wot/dm/cache";
import { fetchFollows } from "nostr-wot-sdk/data";

export async function updateFollows(myPubkey: string, relays: string[]) {
  const entry = await fetchFollows(myPubkey, relays);
  setFollowSet(myPubkey, entry ? new Set(entry.follows) : null);
}
```

Followed partners are protected. Once the cap is exceeded the oldest messages from non-followed partners are evicted first.

### Logout / account switch

```ts
import { clearDMSession, type DMSession } from "@nostr-wot/dm/cache";

export function signOut(session: DMSession) {
  return clearDMSession(session.myPubkey, {
    storage: session.storage, clearStorage: true,
  });
}
```

If you want to keep recent changes, call `await persistDMSession(session)` before closing. Closing cancels the pending debounce timer. Clearing persistent storage is best-effort. A host that requires a confirmed wipe should check its storage adapter.

### Other signer backends

An existing signer integration can implement `NostrSigner` from `nostr-wot-sdk/signers` and pass it to `initDMSession`. Supply the NIP-44 methods needed for NIP-17; the package does not export an NDK adapter.

---

## Layer 3 — React (`/react`)

Install React and mount `NostrProvider` from `nostr-wot-sdk/react` to share the active signer. You can also supply a signer explicitly. Keep one inbox session mounted per active account.

```tsx
import {
  useDMSession, useConversations, useThread, useUnreadCount, useUnreadCounts,
} from "@nostr-wot/dm/react";

export function Inbox({ relays }: { relays: string[] }) {
  const { session, error } = useDMSession({ relays });
  const me = session?.myPubkey ?? null;
  const conversations = useConversations(me);
  const unreads = useUnreadCounts(me);
  if (error) return <p>{error.message}</p>;
  if (!session) return <p>Waiting for a signer…</p>;
  return <ul>{conversations.map(c => (
    <li key={c.partnerPubkey}>
      {c.preview} ({unreads[c.partnerPubkey] ?? 0} unread)
    </li>
  ))}</ul>;
}

export function Thread({ me, partner }: { me: string; partner: string }) {
  const messages = useThread(me, partner);
  const unread = useUnreadCount(me, partner);
  return (
    <section>
      <h2>{unread} unread</h2>
      {messages.map(m => <p key={m.id}>{m.content}</p>)}
    </section>
  );
}
```

Pass an optional stable `transport` for application-owned connections. The hook exposes an `error` if setup fails. `useDMSession` auto-subscribes to the inbox on mount and tears down on unmount. The session-bound `sendDM` resolves to void on acceptance. Choose `sendDMWithReceipt` for per-relay and sender-copy results. Both promises reject on delivery errors.

---

## API surface

### `@nostr-wot/dm`
| Export | Purpose |
|---|---|
| `KIND_NIP04_DM`, `KIND_NIP44_DM`, `KIND_SEALED`, `KIND_GIFT_WRAP` | Event-kind constants |
| `encryptNip04(signer, pk, plain)` | → kind-4 event |
| `decryptNip04(signer, event)` | → plaintext |
| `buildChatMessage(from, to, content, opts?)` | → kind-14 unsigned template |
| `sealAndGiftWrap(signer, recipient, message)` | → kind-1059 event |
| `unwrapGiftWrap(signer, giftWrap)` | → `{ message, senderPubkey }` |

### `@nostr-wot/dm/cache`
| Export | Purpose |
|---|---|
| `initDMSession({ myPubkey, signer, relays, transport?, signal?, storage?, discoverInboxRelays?, autoPersist?, autoPersistDebounceMs?, evictionCap? })` | Bootstrap + hydrate + auto-persist + eviction |
| `closeDMSession(session)` | Tear down subscriptions |
| `clearDMSession(myPubkey, { storage?, clearStorage? })` | Close account sessions and clear messages |
| `subscribeInbox(session)` | Live decrypt loop; returns teardown |
| `sendDM(session, partner, content, options?)` | Return the recipient event after relay acceptance |
| `sendDMWithReceipt(session, partner, content, options?)` | Return the event, relay outcomes and optional sender copy status |
| `DMDeliveryError` | Delivery failure with a stable code and relay outcomes |
| `persistDMSession(session)` | Manual snapshot to storage |
| `backfillInbox(session, opts?)` | Historical walker |
| `fetchInboxRelays(pubkey, discoveryRelays, transport?)` | Resolve kind 10050 |
| `publishInboxRelays(signer, publishRelays, inboxRelays, transport?)` | Publish kind 10050 |
| `relaysForPartner(partner, defaults, transport?, signal?)` | NIP-65 outbox merge for legacy NIP-04 only |
| `setReadCursor`, `markRead`, `getReadCursor`, `getReadCursors` | Read-state |
| `getUnreadCount`, `getUnreadCounts`, `subscribeReadCursors` | Unread API |
| `detectScheme(messages)` | NIP-04 vs NIP-17 prediction |
| `setFollowSet`, `getFollowSet`, `subscribeFollowSet` | Follow set for eviction |
| `evictIfNeeded(myPubkey, cap?)` | Manual follow-aware LRU pass |
| `getOrCreateCacheKey(myPubkey, signer)` | KEK derivation |
| `encryptToCache(key, str)`, `decryptFromCache(key, blob)` | At-rest crypto |
| `wrapStorageWithEncryption(storage, key)` | At-rest `DMStorage` adapter |
| `localStorageDMStorage()` | Built-in plaintext storage |
| `KIND_NIP17_INBOX_RELAYS` (10050) | Constant |

### `@nostr-wot/dm/react`
| Export | Purpose |
|---|---|
| `useDMSession({ signer?, relays, transport?, storage?, discoverInboxRelays? })` | Bootstrap + auto-subscribe |
| `useThread(myPubkey, partner)` | `DMMessage[]` |
| `useConversations(myPubkey)` | `DMConversation[]` |
| `useUnreadCount(myPubkey, partner)` | `number` |
| `useUnreadCounts(myPubkey)` | `Record<partner, number>` |
| `useReadCursors(myPubkey)` | `Record<partner, msTs>` |

---

## Types

```ts
type DMMessage = {
  id: string;
  fromPubkey: string;
  partnerPubkey: string;
  content: string;
  createdAt: number;       // unix seconds
  scheme: "nip04" | "nip17";
  raw?: import("nostr-tools").Event;
};

type DMConversation = {
  partnerPubkey: string;
  lastMessageAt: number;
  preview: string;
  messageCount: number;
};

interface DMStorage {
  load(myPubkey: string): Promise<Record<string, DMMessage[]>>;
  save(myPubkey: string, conversations: Record<string, DMMessage[]>): Promise<void>;
}
```

---

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Private state addressed to self

```ts
import { sealAndGiftWrapForSelf, unwrapGiftWrapForSelf } from "@nostr-wot/dm";
import type { NostrSigner } from "nostr-wot-sdk/signers";

export async function privateRoundTrip(signer: NostrSigner, state: { theme: string }) {
  const wrapped = await sealAndGiftWrapForSelf(signer, {
    kind: 30078,
    tags: [["d", "my-app:state"]],
    content: JSON.stringify(state),
  });
  return unwrapGiftWrapForSelf(signer, wrapped);
}
```

These helpers use the same signer-based seal and gift-wrap encryption as direct messages. The rumor retains its own `created_at`; outer timestamps are randomized. Unwrapping returns `null` for malformed envelopes, decrypt failures, or a seal authored by someone other than the signer, making it suitable for mixed inbox streams. The authenticated seal, rumor author, and rumor ID checks are inherited from `unwrapGiftWrap`. Applications still validate their private payload schema and decide when to publish or apply state.

## Encrypted file messages

`encryptFile(plaintext)` creates the AES-256-GCM payload used by NIP-17 kind-15 messages. It returns ciphertext, hex `key` and `nonce`, ciphertext SHA-256 `x`, plaintext SHA-256 `ox`, and original `size`. Upload only the ciphertext; send key and nonce inside the sealed rumor.

`decryptFile(ciphertext, key, nonce, expectedX?)` verifies the optional ciphertext hash before decrypting and always authenticates the GCM tag. `FileIntegrityError` identifies invalid key material, swapped blobs, and authentication failures. AES-128 keys are accepted when reading interoperable messages; new files always use AES-256. `FILE_CIPHER_ALGORITHM` is the wire value `aes-gcm`. Both async helpers resolve WebCrypto lazily, and neither uploads files nor chooses application storage.
