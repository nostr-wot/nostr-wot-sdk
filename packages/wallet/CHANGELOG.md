# @nostr-wot/wallet

## 3.0.0

Zap receipt notifications now subscribe on the provider client and stop with it. Use the caller-owned NWC transport when sharing connections.

## 2.0.1

### Patch Changes

- Updated dependencies [[`6ba2fc0`](https://github.com/nostr-wot/nostr-wot-sdk/commit/6ba2fc0a07a10d092f53ae5cb01592fdcf23932f)]:
  - nostr-wot-sdk@3.0.1

## 2.0.1-next.0

### Patch Changes

- Updated dependencies [[`6ba2fc0`](https://github.com/nostr-wot/nostr-wot-sdk/commit/6ba2fc0a07a10d092f53ae5cb01592fdcf23932f)]:
  - nostr-wot-sdk@3.0.1-next.0

## 2.0.0

### Major changes

- Use `nostr-wot-sdk` relay, data and signer modules instead of the retired scoped foundation packages. Keep the wallet, NWC and React entry points and existing payment/zap APIs.
- Document explicit wallet installation for applications using the SDK's optional wallet compatibility imports.

## 1.0.0

### Major Changes

- [#16](https://github.com/nostr-wot/nostr-wot-sdk/pull/16) [`c609a4b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/c609a4b64d7cb44173472eef919a602065476d8a) Thanks [@leonacostaok](https://github.com/leonacostaok)! - License project-owned code under GNU General Public License version 3 only (GPL-3.0-only). Include the full license and preserved prior MIT notice in every package. Previously released versions keep their original license.

### Patch Changes

- Updated dependencies [[`c609a4b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/c609a4b64d7cb44173472eef919a602065476d8a)]:
  - @nostr-wot/data@1.0.0
  - @nostr-wot/relay@1.0.0
  - @nostr-wot/signers@2.0.0

## 0.4.3

### Patch Changes

- [#14](https://github.com/nostr-wot/nostr-wot-sdk/pull/14) [`938faf4`](https://github.com/nostr-wot/nostr-wot-sdk/commit/938faf42f1f322c2ae44b9970c671c3fed509506) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Update pinned shared dependencies so file uploads, messaging and wallet consumers receive the current signer lifecycle fixes. Wallet also uses the latest relay connection-budget safeguards.

- Updated dependencies [[`9439868`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9439868eeefd6d18dc504c313354dadfd3bfe77e)]:
  - @nostr-wot/signers@1.2.3

## 0.4.2

### Patch Changes

- Encode signed zap requests exactly once in LNURL callback URLs for both invoice requests and WebLN zaps. This fixes providers rejecting double-encoded JSON before a payment can start. Preserve the encoded output of `buildZapRequest` for callers assembling URLs themselves.

## 0.4.1

### Patch Changes

- Updated dependencies [[`bfba05f`](https://github.com/nostr-wot/nostr-wot-sdk/commit/bfba05f4c41239e709182c28a144cc22a670fc7f)]:
  - @nostr-wot/data@0.7.0

## 0.4.0

### Minor Changes

- [#12](https://github.com/nostr-wot/nostr-wot-sdk/pull/12) [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Expose a transport-injected NIP-47 client at `@nostr-wot/wallet/nwc`, with strict connection parsing, multi-relay support, NIP-44/NIP-04 negotiation, request expiration, and machine-readable payment outcomes. The existing root client delegates to the same protocol implementation while retaining its public method and result shapes.

### Patch Changes

- Updated dependencies [[`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347), [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347)]:
  - @nostr-wot/data@0.6.0
  - @nostr-wot/relay@0.2.0

## 0.3.5

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@1.2.1

## 0.3.4

### Patch Changes

- Updated dependencies [[`bdddcd6`](https://github.com/nostr-wot/nostr-wot-sdk/commit/bdddcd63e0181c8ee4d9906a31c93b02ca64ac9a)]:
  - @nostr-wot/signers@1.2.0

## 0.3.3

### Patch Changes

- Updated dependencies [[`7ecf9cb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/7ecf9cbc4312f9b2d635ed2b5c1caf8fd3d237ab)]:
  - @nostr-wot/signers@1.1.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e)]:
  - @nostr-wot/signers@1.0.0

## 0.3.1

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/data@0.5.1

## 0.3.0

### Minor Changes

- @nostr-wot/wallet: WebLN zap pipeline, LNbits → NWC URI helper, and stricter `buildZapRequest` validation.

  - **`zapViaWebLN({ recipient, amountSats, comment?, eventId?, relays, signer })`** — full NIP-57 + WebLN zap flow in one call. Resolves the recipient's `lud16` → fetches LNURL-pay metadata → builds a kind-9734 zap request → mints an invoice → asks the user's WebLN provider (`window.webln`) to pay. Throws on any step with a clear message so the caller can surface it.
  - **`isWebLNAvailable()`** — `true` when `window.webln` is present.
  - **`lnbitsToNwc({ adminUrl, adminKey, walletId? })`** — converts an LNbits admin URL + admin-key pair into an `nostr+walletconnect://` URI. Drop-in for apps that want to bootstrap an NWC connection from existing LNbits credentials without manually crafting the URI.
  - **`buildZapRequest` validation** — empty `relays` or non-positive `amountMsats` now throw early, matching NIP-57 requirements. Previously the function happily produced an unsendable zap request.

  The webln module is a separate file so consumers that don't ship a wallet UI don't pay for the import.

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/data@0.5.0

## 0.1.4

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@0.4.0

## 0.1.3

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@0.3.0

## 0.1.2

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@0.2.0

## 0.1.1

### Patch Changes

- @nostr-wot/dm: lift reusable primitives out of obelisk so other clients don't reinvent them.

  New in `@nostr-wot/dm/cache`:

  - `publishInboxRelays(signer, publishRelays, inboxRelays)` — kind-10050 publish, companion to existing `fetchInboxRelays`
  - `backfillInbox(session, opts?)` — paginated kind-1059 + NIP-04 historical walker for first-login partner discovery
  - `setReadCursor` / `markRead` / `getReadCursor` / `getUnreadCount` / `getUnreadCounts` / `subscribeReadCursors` — device-local read-state tracking (never synced to relays)
  - `detectScheme(messages)` — NIP-04 vs NIP-17 prediction from recent message slice
  - `getOrCreateCacheKey(myPubkey, signer)` — XSS-safe per-account KEK (NIP-44-self-encrypted, imported as non-extractable AES-GCM key)
  - `encryptToCache(key, str)` / `decryptFromCache(key, blob)` — at-rest crypto primitives
  - `wrapStorageWithEncryption(storage, key)` — adapter that encrypts any `DMStorage` at rest
  - `KIND_NIP17_INBOX_RELAYS` constant (10050)

  New in `@nostr-wot/dm/react`:

  - `useUnreadCount(myPubkey, partner)` — re-renders on cursor or message changes
  - `useUnreadCounts(myPubkey)` — all unread counts at once
  - `useReadCursors(myPubkey)` — raw cursor map

  Documentation: every package now has a comprehensive README with full API surface, per-entrypoint examples, and TypeScript types. Published to npm.

- Updated dependencies []:
  - @nostr-wot/signers@0.1.1

## 0.1.0

### Minor Changes

- Subscription coalescer + four new capability packages.

  `@nostr-wot/data` adds `RequestCoalescer` + `sharedCoalescer` — debounces concurrent reads (50ms window) into a single REQ per relay-set, with subscription dedup via shared handles. Use it for live subscriptions (`enqueue`) or one-shot fetches (`querySync`).

  New packages:

  - `@nostr-wot/signers` — `NostrSigner` interface with four backends: `Nip07Signer` (extension), `Nip46Signer` (NIP-46 bunker), `Nip55Signer` (Android intent), `PrivateKeySigner` (in-memory). Each implements signEvent + optional NIP-04 / NIP-44 encrypt/decrypt.
  - `@nostr-wot/blossom` — `uploadToBlossom`, `mirrorBlob`, `deleteBlob`. Content-addressed file hosting per BUD-01 with kind-24242 signed auth, server failover.
  - `@nostr-wot/dm` — `encryptNip04` / `decryptNip04` for legacy DMs; `buildChatMessage` + `sealAndGiftWrap` + `unwrapGiftWrap` for NIP-17 sealed messages with ±2-day timestamp randomisation.
  - `@nostr-wot/wallet` — `NwcClient` for NIP-47 wallet connect (pay invoice, balance, info, custom methods); `requestZapInvoice` + `buildZapRequest` for NIP-57 zap flows including LNURL-pay resolution.

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@0.1.0
