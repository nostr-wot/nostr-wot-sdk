# @nostr-wot/dm

Direct messages for Nostr — encryption primitives, a streaming inbox cache, and React hooks. One package, three layers, pick what you need.

| Entry | What's in it | Depends on |
|---|---|---|
| `@nostr-wot/dm` | Crypto primitives: NIP-04 encrypt/decrypt, NIP-17 seal + gift-wrap | `nostr-tools`, `nostr-wot-sdk/signers` |
| `@nostr-wot/dm/cache` | Per-session inbox: live subscription, auto-decrypt, send, backfill, read cursors, encrypted-at-rest storage | + `nostr-wot-sdk/data` |
| `@nostr-wot/dm/react` | Hooks: `useDMSession`, `useThread`, `useConversations`, `useUnreadCount`, … | + `react` (peer) |

## Install

```bash
npm i @nostr-wot/dm nostr-wot-sdk nostr-tools
# add React when using /react
```

---

## Layering

Three packages, three jobs: `@nostr-wot/pq` holds the post-quantum primitives (ML-KEM-1024 + NIP-44 hybrid envelope), `nostr-wot-sdk/signers` owns key material and is therefore the layer that performs post-quantum sealing, and `@nostr-wot/dm` (this package) only does transport — it builds the gift wrap and hands the plaintext to the signer, never touching a key. To send a post-quantum DM, pass the recipient's ML-KEM key through `sealAndGiftWrap`'s `pq` option; the signer does the rest, and `unwrapGiftWrap` needs no matching option because `nip44Decrypt` auto-routes on the self-describing envelope.

```ts
import { buildChatMessage, sealAndGiftWrap } from "@nostr-wot/dm";

const inner = buildChatMessage(me, recipientPubkey, "hello, post-quantum");
const giftWrap = await sealAndGiftWrap(signer, recipientPubkey, inner, {
  pq: { scheme: "pq", recipientKemKey }, // from the recipient's kind:10203 attestation
});
```

---

## Layer 1 — Crypto primitives

`@nostr-wot/dm` (the root entry) exposes pure, signer-driven encryption/decryption. No subscriptions, no cache.

### NIP-17 sealed messages (recommended)

Built on NIP-44 v2 + gift wrapping. Hides sender; recipient is visible only via the wrap's `p` tag. Seal + wrap timestamps are randomized within ±2 days of `now` so traffic-analysis can't correlate.

```ts
import { buildChatMessage, sealAndGiftWrap, unwrapGiftWrap } from "@nostr-wot/dm";
import { Nip07Signer } from "nostr-wot-sdk/signers";

const signer = new Nip07Signer();
const me = await signer.getPublicKey();

// Send
const inner = buildChatMessage(me, recipientPubkey, "hello");
const giftWrap = await sealAndGiftWrap(signer, recipientPubkey, inner);
// Only publish this envelope to the recipient’s signed kind-10050 inboxes.

// Receive
const { message, senderPubkey } = await unwrapGiftWrap(signer, giftWrap);
// message.content is the plaintext, senderPubkey recovered from the seal
```

### NIP-04 (legacy)

Kind-4 AES-CBC. Sender + recipient visible on the wire. Still widely deployed; use as fallback only.

```ts
import { encryptNip04, decryptNip04 } from "@nostr-wot/dm";

const event = await encryptNip04(signer, recipientPubkey, "hello");
const plaintext = await decryptNip04(signer, event);
```

---

## Layer 2 — Cache (`/cache`)

A complete inbox subsystem: subscribes to inbound events, auto-decrypts via your signer, dedupes, ingests into in-memory observables, and (optionally) persists to a `DMStorage` backend. Built on `nostr-wot-sdk/data`'s `sharedCoalescer`, so DM subscriptions piggyback on the same connection pool used by profile/note fetchers.

### Bootstrap a session

```ts
import {
  initDMSession,
  subscribeInbox,
  sendDMWithReceipt,
  closeDMSession,
} from "@nostr-wot/dm/cache";

const session = await initDMSession({
  myPubkey,
  signer,
  relays: ["wss://relay.damus.io", "wss://nos.lol"],
  discoverInboxRelays: true,         // auto-resolve kind 10050
});

const stop = subscribeInbox(session); // live; returns teardown

try {
  const receipt = await sendDMWithReceipt(session, partnerPubkey, "hi", { selfCopy: true });
  console.log(receipt.relays, receipt.selfCopy?.status);
} finally {
  stop();
  closeDMSession(session);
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

`subscribeInbox` reads NIP-04 on the session relays and gift wraps on the discovered inbox. Setting `discoverInboxRelays: false` changes only where to subscribe. Outbound NIP-17 delivery always looks up the recipient’s inbox.

### Inbox-relay discovery + publishing (kind 10050)

```ts
import { fetchInboxRelays, publishInboxRelays } from "@nostr-wot/dm/cache";

// Where do my DMs go?
const inbox = await fetchInboxRelays(myPubkey, defaultRelays);

// Announce the addresses you selected for private messages.
await publishInboxRelays(signer, defaultRelays, selectedInboxRelays);
```

`fetchInboxRelays` returns an empty list if the account has no usable inbox. Publishing an inbox announcement requires at least one acknowledgement.

### Historical backfill

`subscribeInbox` only catches new events. To populate threads on first login (or after a long offline period), walk past kind-1059 wraps:

```ts
import { backfillInbox } from "@nostr-wot/dm/cache";

const { partners, ingested, windowsWalked } = await backfillInbox(session, {
  windows: 12,         // 12 × 30-day = ≈1 year
  limit: 200,          // events per window per filter
  minPartners: 50,     // stop once enough partners discovered
  timeoutMs: 30_000,   // hard wallclock budget
});
```

### Read cursors (device-local)

Read state is intentionally **never** synced to relays — no server should know who you're DMing. Read cursors live in `localStorage`, keyed per account.

```ts
import {
  markRead,
  setReadCursor,
  getReadCursor,
  getUnreadCount,
  getUnreadCounts,
  detectScheme,
} from "@nostr-wot/dm/cache";

markRead(myPubkey, partnerPubkey);
const unread = getUnreadCount(myPubkey, partnerPubkey);
const allUnreads = getUnreadCounts(myPubkey);  // { partnerHex: n, ... }

// Predict whether to send NIP-04 or NIP-17 to a partner based on
// the most recent cached messages.
const scheme = detectScheme(messages); // "nip04" | "nip17" | null
```

### Encrypted-at-rest storage

Wrap any `DMStorage` with AES-GCM encryption keyed by a NIP-44-self-encrypted KEK. The raw key is imported as a non-extractable WebCrypto key — XSS can call your encrypt/decrypt helpers but cannot exfiltrate the bytes.

```ts
import {
  initDMSession,
  localStorageDMStorage,
  getOrCreateCacheKey,
  wrapStorageWithEncryption,
} from "@nostr-wot/dm/cache";

const key = await getOrCreateCacheKey(myPubkey, signer);  // one-time signer prompt
const storage = wrapStorageWithEncryption(localStorageDMStorage()!, key);

await initDMSession({ myPubkey, signer, relays, storage });
```

### Custom storage backends

```ts
import type { DMStorage } from "@nostr-wot/dm/cache";

const indexedDBStorage: DMStorage = {
  async load(myPubkey) { /* ... */ },
  async save(myPubkey, conversations) { /* ... */ },
};
```

### Auto-persist + eviction

When you pass a `storage` to `initDMSession`, the session auto-persists on a debounce (default 500ms) after every cache mutation. Set `autoPersist: false` for manual control, or tune the debounce with `autoPersistDebounceMs`.

After each mutation the session also calls `evictIfNeeded(myPubkey, evictionCap)` (default cap 2000). Eviction is **a no-op until you register a follow set** — without one, every partner is treated as protected:

```ts
import { setFollowSet } from "@nostr-wot/dm/cache";
import { fetchFollows } from "nostr-wot-sdk/data";

const follows = await fetchFollows(myPubkey);
setFollowSet(myPubkey, new Set(follows.pubkeys));   // enables eviction
// or pass null to explicitly mark "follows un-hydrated → protect everything"
setFollowSet(myPubkey, null);
```

Followed partners are never evicted; oldest non-followed messages drop first once the cap is exceeded.

### Logout / account switch

```ts
import { closeDMSession, clearDMSession } from "@nostr-wot/dm/cache";

closeDMSession(session);                               // stop subscriptions
await clearDMSession(myPubkey, { storage, clearStorage: true }); // wipe state
```

### Other signer backends

An existing signer integration can implement `NostrSigner` from `nostr-wot-sdk/signers` and pass it to `initDMSession`. Supply the NIP-44 methods needed for NIP-17; the package does not export an NDK adapter.

---

## Layer 3 — React (`/react`)

Hooks built on `useSyncExternalStore`. Concurrent-mode safe; no double-renders.

```tsx
import {
  useDMSession,
  useConversations,
  useThread,
  useUnreadCount,
  useUnreadCounts,
} from "@nostr-wot/dm/react";

function Inbox({ myPubkey, signer, relays }) {
  const { session, sendDM } = useDMSession({ signer, relays });
  const conversations = useConversations(myPubkey);
  const unreads = useUnreadCounts(myPubkey);

  return conversations.map((c) => (
    <Row
      key={c.partnerPubkey}
      preview={c.preview}
      lastAt={c.lastMessageAt}
      unread={unreads[c.partnerPubkey] ?? 0}
    />
  ));
}

function Thread({ myPubkey, partnerPubkey }) {
  const messages = useThread(myPubkey, partnerPubkey);
  const unread = useUnreadCount(myPubkey, partnerPubkey);
  return <ChatLog messages={messages} unread={unread} />;
}
```

`useDMSession` auto-subscribes to the inbox on mount and tears down on unmount. The session-bound `sendDM` resolves to void on acceptance. Choose `sendDMWithReceipt` for per-relay and sender-copy results. Both promises reject on delivery errors.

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
| `initDMSession({ myPubkey, signer, relays, storage?, discoverInboxRelays?, autoPersist?, autoPersistDebounceMs?, evictionCap? })` | Bootstrap + hydrate + auto-persist + eviction |
| `closeDMSession(session)` | Tear down subscriptions |
| `clearDMSession(myPubkey, { storage?, clearStorage? })` | Wipe per-account state |
| `subscribeInbox(session)` | Live decrypt loop; returns teardown |
| `sendDM(session, partner, content, options?)` | Return the recipient event after relay acceptance |
| `sendDMWithReceipt(session, partner, content, options?)` | Return the event, relay outcomes and optional sender copy status |
| `DMDeliveryError` | Delivery failure with a stable code and relay outcomes |
| `persistDMSession(session)` | Manual snapshot to storage |
| `backfillInbox(session, opts?)` | Historical walker |
| `fetchInboxRelays(pubkey, discoveryRelays)` | Resolve kind 10050 |
| `publishInboxRelays(signer, publishRelays, inboxRelays)` | Publish kind 10050 |
| `relaysForPartner(partner, defaults)` | NIP-65 outbox merge for legacy NIP-04 only |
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
| `useDMSession({ signer, relays, storage?, discoverInboxRelays? })` | Bootstrap + auto-subscribe |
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
  raw?: NostrEvent;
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

const wrapped = await sealAndGiftWrapForSelf(signer, {
  kind: 30078,
  tags: [["d", "my-app:state"]],
  content: JSON.stringify(state),
});
const rumor = await unwrapGiftWrapForSelf(signer, wrapped);
```

These helpers use the same signer-based seal and gift-wrap encryption as direct messages. The rumor retains its own `created_at`; outer timestamps are randomized. Unwrapping returns `null` for malformed envelopes, decrypt failures, or a seal authored by someone other than the signer, making it suitable for mixed inbox streams. The authenticated seal, rumor author, and rumor ID checks are inherited from `unwrapGiftWrap`. Applications still validate their private payload schema and decide when to publish or apply state.

## Encrypted file messages

`encryptFile(plaintext)` creates the AES-256-GCM payload used by NIP-17 kind-15 messages. It returns ciphertext, hex `key` and `nonce`, ciphertext SHA-256 `x`, plaintext SHA-256 `ox`, and original `size`. Upload only the ciphertext; send key and nonce inside the sealed rumor.

`decryptFile(ciphertext, key, nonce, expectedX?)` verifies the optional ciphertext hash before decrypting and always authenticates the GCM tag. `FileIntegrityError` identifies invalid key material, swapped blobs, and authentication failures. AES-128 keys are accepted when reading interoperable messages; new files always use AES-256. `FILE_CIPHER_ALGORITHM` is the wire value `aes-gcm`. Both async helpers resolve WebCrypto lazily, and neither uploads files nor chooses application storage.
