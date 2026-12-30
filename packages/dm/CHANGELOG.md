# @nostr-wot/dm

## 3.0.0

NIP-17 delivery uses advertised recipient inboxes only. Handle typed delivery failures and relay acknowledgements, explicitly request sender copies and close the session when an account changes. Pass an optional caller-owned relay transport for connection sharing.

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

- Use `nostr-wot-sdk/data` and `nostr-wot-sdk/signers` as the maintained data/session and signer foundations. Keep the public DM, cache and React entry points and their existing protocol behavior.
- Document explicit package installation for applications using the SDK's optional DM compatibility imports, shared session ownership and supported signer adapters.

## 1.0.0

### Major Changes

- [#16](https://github.com/nostr-wot/nostr-wot-sdk/pull/16) [`c609a4b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/c609a4b64d7cb44173472eef919a602065476d8a) Thanks [@leonacostaok](https://github.com/leonacostaok)! - License project-owned code under GNU General Public License version 3 only (GPL-3.0-only). Include the full license and preserved prior MIT notice in every package. Previously released versions keep their original license.

### Patch Changes

- Updated dependencies [[`c609a4b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/c609a4b64d7cb44173472eef919a602065476d8a)]:
  - @nostr-wot/data@1.0.0
  - @nostr-wot/signers@2.0.0

## 0.7.2

### Patch Changes

- [#14](https://github.com/nostr-wot/nostr-wot-sdk/pull/14) [`938faf4`](https://github.com/nostr-wot/nostr-wot-sdk/commit/938faf42f1f322c2ae44b9970c671c3fed509506) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Update pinned shared dependencies so file uploads, messaging and wallet consumers receive the current signer lifecycle fixes. Wallet also uses the latest relay connection-budget safeguards.

- Updated dependencies [[`9439868`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9439868eeefd6d18dc504c313354dadfd3bfe77e)]:
  - @nostr-wot/signers@1.2.3

## 0.7.1

### Patch Changes

- Updated dependencies [[`bfba05f`](https://github.com/nostr-wot/nostr-wot-sdk/commit/bfba05f4c41239e709182c28a144cc22a670fc7f)]:
  - @nostr-wot/data@0.7.0

## 0.7.0

### Minor Changes

- [#12](https://github.com/nostr-wot/nostr-wot-sdk/pull/12) [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Add self-addressed gift-wrap helpers for private application state. These reuse the existing signer-based NIP-59 encryption and authenticated unwrap path, reject other authors in mixed inbox streams, and preserve the inner rumor timestamp independently of randomized envelope timestamps.

  Expose NIP-17 attachment encryption and decryption with fresh AES-GCM keys/nonces, ciphertext and plaintext hashes, and integrity errors for tampered or malformed files. WebCrypto is resolved only when these async functions are called.

### Patch Changes

- Updated dependencies [[`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347), [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347)]:
  - @nostr-wot/data@0.6.0

## 0.6.3

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@1.2.1

## 0.6.2

### Patch Changes

- [#9](https://github.com/nostr-wot/nostr-wot-sdk/pull/9) [`d76b105`](https://github.com/nostr-wot/nostr-wot-sdk/commit/d76b105b5080c10b7b6d5edcd199f89beeebc455) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Verify the rumor's `id` against its own content in `unwrapGiftWrap`, and require the rumor's `pubkey` rather than only checking it when present.

  The rumor is unsigned, so both fields were only claims. The signature cross-check added recently covers `pubkey` when it's there, but `id` was never checked at all — a sealer could write any 64-char hex string and it would come back to the caller unexamined. Consumers dedupe on `id` (Obelisk keys its DM store and its optimistic-send reconciliation on it), so it needs to mean what it says.

  `unwrapGiftWrap` now recomputes the hash over the rumor's canonical unsigned-event fields and rejects a mismatch the same way the function's existing decrypt failures fail, so the error can't be used to tell which check tripped. A rumor that omits `id` entirely — `@nostr-wot/pq`'s deprecated `createPqDirectMessage` never sets one — isn't treated as a forgery attempt; there's nothing to forge when the hash is computed from fields already authenticated by the seal, so it's filled in instead of rejected.

  Also closes a gap in the authorship check: it used to skip validation when `pubkey` was absent rather than merely mismatched, so a rumor with no author claim at all slipped through unauthenticated. `pubkey` is now required.

  No wire format change.

## 0.6.1

### Patch Changes

- [#8](https://github.com/nostr-wot/nostr-wot-sdk/pull/8) [`c4ad8a6`](https://github.com/nostr-wot/nostr-wot-sdk/commit/c4ad8a64630cf8bb2f02f51cedf010083c3ee7aa) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Drop the per-package `prepublishOnly` build hook, which made releases race against themselves.

  `release.yml` builds every package before publishing, and `npm run release` builds them again before `changeset publish`. Each package then rebuilt itself a third time during publish. Because `tsup` cleans `dist/` before it writes, a package whose types another package imports could have its `dist/` emptied at the moment that other package's DTS step ran, so the build failed with `TS2307: Cannot find module '@nostr-wot/signers'` or `TS7016: implicitly has an 'any' type`.

  That failure hit two consecutive releases and left `@nostr-wot/dm` unpublished both times while every other package went out, so `main` and npm disagreed about its version.

  Publishing manually from a package directory now requires building first; `CLAUDE.md` says so.

## 0.6.0

### Minor Changes

- [#7](https://github.com/nostr-wot/nostr-wot-sdk/pull/7) [`596646b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/596646bcc1e881b671df80abb6239ef8cf6eb9df) Thanks [@leonacostaok](https://github.com/leonacostaok)! - `sealAndGiftWrap` gains an optional `pq` option (`{ scheme: 'pq'; recipientKemKey: string }`), which it passes straight through to the signer's `nip44Encrypt` to seal with `@nostr-wot/pq`'s hybrid ML-KEM-1024 + NIP-44 envelope instead of plain NIP-44 ciphertext. Nothing outside the seal changes — a relay or a client that hasn't implemented this still sees an ordinary kind-1059 gift wrap. `sendDM` gains a matching `pq` option on `SendDMOptions`, threaded straight through.

  `unwrapGiftWrap` needs no new option at all: `signer.nip44Decrypt` auto-routes on its own, since the post-quantum envelope is self-describing. A single conversation can freely mix classic and post-quantum messages, and existing callers of `unwrapGiftWrap` (`cache/inbox.ts`, `cache/backfill.ts`) get post-quantum support with no changes on their part, as long as the signer supports it (requires `@nostr-wot/signers` >=1.2.0).

  This package does not depend on `@nostr-wot/pq` and never touches post-quantum key material — the signer owns that, by design, since it's the layer that already owns key material for every other scheme. A post-quantum message sealed by `@nostr-wot/dm` is byte-compatible with `@nostr-wot/pq`'s `openPqDirectMessage`, and vice versa, verified by cross-package round-trip tests.

### Patch Changes

- [#7](https://github.com/nostr-wot/nostr-wot-sdk/pull/7) [`a01cd21`](https://github.com/nostr-wot/nostr-wot-sdk/commit/a01cd21008603e58ccd0d53165de593fe604b796) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Verify the seal's signature and cross-check rumor authorship in `unwrapGiftWrap`.

  Previously the seal's `sig` was never checked, and the inner rumor's `pubkey` was returned to the caller without validation against the seal's signer. The NIP-44 conversation-key binding already made this safe in practice, but the returned `message.pubkey` was unvalidated and attacker-influenced: a sender could honestly seal with their own key while setting the rumor's author field to anyone, and any consumer reading `message.pubkey` — the natural author field on a Nostr event — would get a forged identity.

  `unwrapGiftWrap` now verifies the seal's signature and rejects a rumor whose `pubkey` (when present) does not match the seal's signer, mirroring `@nostr-wot/pq`'s `openPqDirectMessage`. Both new checks fail the same way the function's existing decrypt failures do, so callers cannot use the error to distinguish which check failed. No wire format change.

- Updated dependencies [[`bdddcd6`](https://github.com/nostr-wot/nostr-wot-sdk/commit/bdddcd63e0181c8ee4d9906a31c93b02ca64ac9a)]:
  - @nostr-wot/signers@1.2.0

## 0.5.2

### Patch Changes

- Updated dependencies [[`7ecf9cb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/7ecf9cbc4312f9b2d635ed2b5c1caf8fd3d237ab)]:
  - @nostr-wot/signers@1.1.0

## 0.5.1

### Patch Changes

- [`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Internal cleanup (no public API change): remove the dead `_publishPool` re-export and its unused-warning suppression, and the unused `DraftMessage` type.

- Updated dependencies [[`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e)]:
  - @nostr-wot/signers@1.0.0

## 0.5.0

### Minor Changes

- @nostr-wot/dm: pluggable storage prefix for the encrypted DM cache key.

  `getOrCreateCacheKey(myPubkey, signer, opts)` now accepts `opts.storageKeyPrefix` to override the default `@nostr-wot/dm:cache-key:` namespace. Apps migrating off a pre-existing key namespace need their own prefix or every existing user's encrypted-at-rest data is invalidated. The in-memory key cache also incorporates the prefix so multi-app processes don't collide on the same pubkey.

  Example (Obelisk migrating from a legacy `obelisk:dm-cache-key:` namespace):

  ```ts
  const key = await getOrCreateCacheKey(myPubkey, signer, {
    storageKeyPrefix: "obelisk:dm-cache-key:",
  });
  ```

  Default behaviour unchanged for callers that don't pass the option.

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/data@0.5.0

## 0.4.3

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@0.4.0

## 0.4.2

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@0.3.0

## 0.4.1

### Patch Changes

- New package `@nostr-wot/ui` — headless React UI for Nostr login.

  - `<NostrSessionProvider>`, `<LoginButton>`, `<LoginModal>`, `<LoginWidget>` — four login methods (NIP-07, NIP-46, generate, import) wired to a shared session context. Headless by default; ship `@nostr-wot/ui/styles.css` for a default look or skip and bring your own.
  - Themable via CSS variables on the provider's `data-nui-root` attribute (option A). Per-element class/style overrides via `classes={{...}}` / `styles={{...}}` slot props on every component.
  - Silent re-attach on mount: NIP-46 from saved bunker URI, remembered nsec when explicitly opted-in.

  `@nostr-wot/data/react` adds `<NostrSessionProvider>` + `useSession`, `useSigner`, `usePubkey`, `useLogin`, `useLogout`. This is the single mount point for the active signer; DM/blossom/wallet hooks read it from context. Lives in `data/react` (not `ui`) so non-UI packages can consume it without dragging in the React UI package.

  `@nostr-wot/dm/react`'s `useDMSession({ signer?, ... })` now treats `signer` as optional — when omitted, falls back to the session context. Existing call sites that pass a `signer` keep working.

  `<NostrSdkProvider>` from the meta package now mounts `<NostrSessionProvider>` by default. Pass `session={{ enabled: false }}` to opt out (e.g. when an outer session provider already wraps the tree).

- Updated dependencies []:
  - @nostr-wot/data@0.4.0

## 0.4.0

### Minor Changes

- @nostr-wot/dm: follow-aware eviction, auto-persist, and lifecycle helpers.

  - `setFollowSet(myPubkey, set | null)` / `getFollowSet` / `subscribeFollowSet` — register the user's follow list so eviction can protect active partners. Cold-start contract: never calling this leaves all partners protected.
  - `evictIfNeeded(myPubkey, cap?)` — drop oldest non-followed messages once the cap is exceeded. Followed partners are always preserved.
  - `initDMSession({ ..., autoPersist?, autoPersistDebounceMs?, evictionCap? })` — debounced auto-save and per-mutation eviction. `autoPersist` defaults to `true` when a `storage` is provided.
  - `closeDMSession(session)` — stop auto-persist + eviction subscriptions.
  - `clearDMSession(myPubkey, { storage?, clearStorage? })` — wipe per-account state on logout / account-switch.

  @nostr-wot/signers: NDK adapter.

  - `ndkSignerAsNostrSigner({ ndk, NDKEvent })` — wraps any `NDKSigner` to satisfy the `NostrSigner` interface. NDK is not a dependency; the caller supplies the `NDKEvent` constructor at call time. Lets NDK-using apps adopt `@nostr-wot/*` without rewriting their auth layer.

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/signers@0.2.0

## 0.3.0

### Minor Changes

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

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/data@0.3.1
  - @nostr-wot/signers@0.1.1

## 0.2.0

### Minor Changes

- Add `@nostr-wot/dm/cache` and `@nostr-wot/dm/react` subpaths.

  `/cache` provides a per-session DM cache: `initDMSession`, `subscribeInbox` (auto-decrypts NIP-04 + NIP-17 gift wraps), `sendDM` (NIP-17 default with NIP-04 fallback), `fetchInboxRelays` (kind 10050), `relaysForPartner` (NIP-65 outbox), and pluggable `DMStorage` with built-in `localStorageDMStorage`.

  `/react` ships `useDMSession`, `useThread`, and `useConversations` hooks built on `useSyncExternalStore` for SWR-style updates.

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
