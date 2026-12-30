# nostr-wot-sdk

## 4.0.2

Add the npm ownership metadata for the read-only MCP server and generate its registry manifest from the SDK version.

## 4.0.1

The SDK bundles the trust implementation and local graph fixtures. A clean installation no longer requires a separate Web of Trust release.

## 4.0.0

Start with createClient for profiles, notes, follows, scoped subscriptions and Web of Trust. Trust queries distinguish unreachable paths from service failures. React hooks share a provider with login and wallet features. Includes offline test fixtures, the nostr-wot command and a read-only MCP server. Import feature packages directly. See the [migration guide](../../docs/package-migration.md) for removed subpaths.

## 3.0.2

### Patch Changes

- [#30](https://github.com/nostr-wot/nostr-wot-sdk/pull/30) [`9774f64`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9774f64a01e5b1c8b43b53d17f06d9eab37614c9) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Keep listening on the same Nostr Connect pairing after a subscription closes, and report when every relay rejects the signer's pairing response.

## 3.0.1

### Patch Changes

- [#22](https://github.com/nostr-wot/nostr-wot-sdk/pull/22) [`6ba2fc0`](https://github.com/nostr-wot/nostr-wot-sdk/commit/6ba2fc0a07a10d092f53ae5cb01592fdcf23932f) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Read explicit Nosskey account backups with their original PRF inputs and direct or NIP-44 wrapped-key format, verifying the recovered identity without guessing a credential's mode.

  Add an independently implemented Nosskey iframe protocol signer with pinned origin/frame/account, signature verification, request timeouts and explicit teardown.

- Updated dependencies []:
  - @nostr-wot/wot@3.0.1

## 3.0.1-next.0

### Patch Changes

- [#22](https://github.com/nostr-wot/nostr-wot-sdk/pull/22) [`6ba2fc0`](https://github.com/nostr-wot/nostr-wot-sdk/commit/6ba2fc0a07a10d092f53ae5cb01592fdcf23932f) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Read explicit Nosskey account backups with their original PRF inputs and direct or NIP-44 wrapped-key format, verifying the recovered identity without guessing a credential's mode.

  Add an independently implemented Nosskey iframe protocol signer with pinned origin/frame/account, signature verification, request timeouts and explicit teardown.

- Updated dependencies []:
  - @nostr-wot/auth@5.0.1-next.0
  - @nostr-wot/dm@2.0.1-next.0
  - @nostr-wot/ui@2.0.1-next.0
  - @nostr-wot/wallet@2.0.1-next.0
  - @nostr-wot/wot@3.0.1-next.0

## 3.0.0

### Major changes

- Own the relay, data, signer-client, Blossom and storage implementations under `nostr-wot-sdk/relay`, `/data`, `/signers`, `/blossom` and `/storage`, including their supported nested entry points. The former scoped packages become compatibility re-exports.
- Keep the historical WoT root API and React/graph convenience imports. Keep WoT as a direct dependency, but make DM, wallet, auth and UI convenience exports depend on explicitly installed optional peer packages instead of installing every capability automatically.
- Use `isNip07Available` for extension detection and the exported NIP-07, NIP-46 and private-key signer implementations. Documentation now reflects the actual public APIs and separates application signing from signer hosting.

## 2.0.0

### Major Changes

- [#16](https://github.com/nostr-wot/nostr-wot-sdk/pull/16) [`c609a4b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/c609a4b64d7cb44173472eef919a602065476d8a) Thanks [@leonacostaok](https://github.com/leonacostaok)! - License project-owned code under GNU General Public License version 3 only (GPL-3.0-only). Include the full license and preserved prior MIT notice in every package. Previously released versions keep their original license.

### Patch Changes

- Updated dependencies [[`c609a4b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/c609a4b64d7cb44173472eef919a602065476d8a)]:
  - @nostr-wot/auth@4.0.0
  - @nostr-wot/blossom@1.0.0
  - @nostr-wot/data@1.0.0
  - @nostr-wot/dm@1.0.0
  - @nostr-wot/graph@1.0.0
  - @nostr-wot/relay@1.0.0
  - @nostr-wot/signers@2.0.0
  - @nostr-wot/ui@1.0.0
  - @nostr-wot/wallet@1.0.0
  - @nostr-wot/wot@2.0.0

## 1.0.4

### Patch Changes

- Updated dependencies [[`bfba05f`](https://github.com/nostr-wot/nostr-wot-sdk/commit/bfba05f4c41239e709182c28a144cc22a670fc7f), [`bfba05f`](https://github.com/nostr-wot/nostr-wot-sdk/commit/bfba05f4c41239e709182c28a144cc22a670fc7f)]:
  - @nostr-wot/blossom@0.2.0
  - @nostr-wot/data@0.7.0
  - @nostr-wot/dm@0.7.1
  - @nostr-wot/ui@0.8.1
  - @nostr-wot/wallet@0.4.1

## 1.0.3

### Patch Changes

- Updated dependencies [[`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347), [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347), [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347), [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347), [`e0972fb`](https://github.com/nostr-wot/nostr-wot-sdk/commit/e0972fb3d5587a737f7f139ef9f46d8ec250d347)]:
  - @nostr-wot/ui@0.8.0
  - @nostr-wot/wallet@0.4.0
  - @nostr-wot/dm@0.7.0
  - @nostr-wot/data@0.6.0
  - @nostr-wot/relay@0.2.0

## 1.0.2

### Patch Changes

- Updated dependencies [[`50db2e2`](https://github.com/nostr-wot/nostr-wot-sdk/commit/50db2e28f5a1d5069f720b7e4c1aff3cdd9f3cb5)]:
  - @nostr-wot/graph@0.3.0

## 1.0.1

### Patch Changes

- Updated dependencies [[`596646b`](https://github.com/nostr-wot/nostr-wot-sdk/commit/596646bcc1e881b671df80abb6239ef8cf6eb9df), [`a01cd21`](https://github.com/nostr-wot/nostr-wot-sdk/commit/a01cd21008603e58ccd0d53165de593fe604b796), [`bdddcd6`](https://github.com/nostr-wot/nostr-wot-sdk/commit/bdddcd63e0181c8ee4d9906a31c93b02ca64ac9a)]:
  - @nostr-wot/dm@0.6.0
  - @nostr-wot/signers@1.2.0
  - @nostr-wot/blossom@0.1.7
  - @nostr-wot/wallet@0.3.4

## 1.0.0

### Major Changes

- [`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e) Thanks [@leonacostaok](https://github.com/leonacostaok)! - BREAKING: Remove the Solid entrypoint and surface the full `@nostr-wot/*` family.

  - Removed `nostr-wot-sdk/solid` (re-exported the deleted `@nostr-wot/wot/solid`) and the `solid-js` peer dependency.
  - Added subpath re-exports so the meta actually surfaces the family: `./signers`, `./ui`, `./dm`, `./dm/react`, `./wallet`, `./wallet/react`, `./auth`, `./blossom` (alongside the existing `./relay`, `./relay/react`, `./data`, `./data/cache`). The corresponding scoped packages are now direct dependencies.

### Minor Changes

- [`2718ee9`](https://github.com/nostr-wot/nostr-wot-sdk/commit/2718ee9063e3efba025a0f8fd2f190392a187ded) Thanks [@leonacostaok](https://github.com/leonacostaok)! - Surface the new `@nostr-wot/graph` package: add `./graph` and `./graph/react` subpath re-exports (and a direct dependency on `@nostr-wot/graph`). Existing imports are unaffected.

### Patch Changes

- Updated dependencies [[`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e), [`2718ee9`](https://github.com/nostr-wot/nostr-wot-sdk/commit/2718ee9063e3efba025a0f8fd2f190392a187ded), [`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e), [`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e), [`9e95a70`](https://github.com/nostr-wot/nostr-wot-sdk/commit/9e95a7076bb15e25b048d50c217aaf3759a39d5e), [`2718ee9`](https://github.com/nostr-wot/nostr-wot-sdk/commit/2718ee9063e3efba025a0f8fd2f190392a187ded)]:
  - @nostr-wot/dm@0.5.1
  - @nostr-wot/graph@0.2.0
  - @nostr-wot/signers@1.0.0
  - @nostr-wot/ui@0.7.1
  - @nostr-wot/wot@1.0.0
  - @nostr-wot/auth@3.0.0
  - @nostr-wot/blossom@0.1.5
  - @nostr-wot/wallet@0.3.2

## 0.9.1

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/data@0.5.0
  - @nostr-wot/wot@0.1.6

## 0.9.0

### Minor Changes

- New package `@nostr-wot/ui` — headless React UI for Nostr login.

  - `<NostrSessionProvider>`, `<LoginButton>`, `<LoginModal>`, `<LoginWidget>` — four login methods (NIP-07, NIP-46, generate, import) wired to a shared session context. Headless by default; ship `@nostr-wot/ui/styles.css` for a default look or skip and bring your own.
  - Themable via CSS variables on the provider's `data-nui-root` attribute (option A). Per-element class/style overrides via `classes={{...}}` / `styles={{...}}` slot props on every component.
  - Silent re-attach on mount: NIP-46 from saved bunker URI, remembered nsec when explicitly opted-in.

  `@nostr-wot/data/react` adds `<NostrSessionProvider>` + `useSession`, `useSigner`, `usePubkey`, `useLogin`, `useLogout`. This is the single mount point for the active signer; DM/blossom/wallet hooks read it from context. Lives in `data/react` (not `ui`) so non-UI packages can consume it without dragging in the React UI package.

  `@nostr-wot/dm/react`'s `useDMSession({ signer?, ... })` now treats `signer` as optional — when omitted, falls back to the session context. Existing call sites that pass a `signer` keep working.

  `<NostrSdkProvider>` from the meta package now mounts `<NostrSessionProvider>` by default. Pass `session={{ enabled: false }}` to opt out (e.g. when an outer session provider already wraps the tree).

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/data@0.4.0
  - @nostr-wot/wot@0.1.5

## 0.8.7

### Patch Changes

- @nostr-wot/dm: follow-aware eviction, auto-persist, and lifecycle helpers.

  - `setFollowSet(myPubkey, set | null)` / `getFollowSet` / `subscribeFollowSet` — register the user's follow list so eviction can protect active partners. Cold-start contract: never calling this leaves all partners protected.
  - `evictIfNeeded(myPubkey, cap?)` — drop oldest non-followed messages once the cap is exceeded. Followed partners are always preserved.
  - `initDMSession({ ..., autoPersist?, autoPersistDebounceMs?, evictionCap? })` — debounced auto-save and per-mutation eviction. `autoPersist` defaults to `true` when a `storage` is provided.
  - `closeDMSession(session)` — stop auto-persist + eviction subscriptions.
  - `clearDMSession(myPubkey, { storage?, clearStorage? })` — wipe per-account state on logout / account-switch.

  @nostr-wot/signers: NDK adapter.

  - `ndkSignerAsNostrSigner({ ndk, NDKEvent })` — wraps any `NDKSigner` to satisfy the `NostrSigner` interface. NDK is not a dependency; the caller supplies the `NDKEvent` constructor at call time. Lets NDK-using apps adopt `@nostr-wot/*` without rewriting their auth layer.

## 0.8.6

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
  - @nostr-wot/data@0.3.1
  - @nostr-wot/relay@0.1.1
  - @nostr-wot/wot@0.1.4

## 0.8.5

### Patch Changes

- Add `@nostr-wot/dm/cache` and `@nostr-wot/dm/react` subpaths.

  `/cache` provides a per-session DM cache: `initDMSession`, `subscribeInbox` (auto-decrypts NIP-04 + NIP-17 gift wraps), `sendDM` (NIP-17 default with NIP-04 fallback), `fetchInboxRelays` (kind 10050), `relaysForPartner` (NIP-65 outbox), and pluggable `DMStorage` with built-in `localStorageDMStorage`.

  `/react` ships `useDMSession`, `useThread`, and `useConversations` hooks built on `useSyncExternalStore` for SWR-style updates.

## 0.8.4

### Patch Changes

- Subscription coalescer + four new capability packages.

  `@nostr-wot/data` adds `RequestCoalescer` + `sharedCoalescer` — debounces concurrent reads (50ms window) into a single REQ per relay-set, with subscription dedup via shared handles. Use it for live subscriptions (`enqueue`) or one-shot fetches (`querySync`).

  New packages:

  - `@nostr-wot/signers` — `NostrSigner` interface with four backends: `Nip07Signer` (extension), `Nip46Signer` (NIP-46 bunker), `Nip55Signer` (Android intent), `PrivateKeySigner` (in-memory). Each implements signEvent + optional NIP-04 / NIP-44 encrypt/decrypt.
  - `@nostr-wot/blossom` — `uploadToBlossom`, `mirrorBlob`, `deleteBlob`. Content-addressed file hosting per BUD-01 with kind-24242 signed auth, server failover.
  - `@nostr-wot/dm` — `encryptNip04` / `decryptNip04` for legacy DMs; `buildChatMessage` + `sealAndGiftWrap` + `unwrapGiftWrap` for NIP-17 sealed messages with ±2-day timestamp randomisation.
  - `@nostr-wot/wallet` — `NwcClient` for NIP-47 wallet connect (pay invoice, balance, info, custom methods); `requestZapInvoice` + `buildZapRequest` for NIP-57 zap flows including LNURL-pay resolution.

- Updated dependencies []:
  - @nostr-wot/data@0.3.0
  - @nostr-wot/wot@0.1.3

## 0.8.3

### Patch Changes

- `getAuthorNotes` and `loadMoreAuthorNotes` now stream entry updates as each note arrives (not only after EOSE-from-all). Components subscribed via `useAuthorNotes` see rows fill in incrementally — no more waiting for the slowest relay.

- Updated dependencies []:
  - @nostr-wot/data@0.2.0
  - @nostr-wot/wot@0.1.2

## 0.8.2

### Patch Changes

- Build fix: tsup now emits the automatic JSX transform (`import { jsx } from 'react/jsx-runtime'`) instead of `React.createElement`, so providers work in Next.js / RSC environments without needing a top-level `import React from 'react'`.

- Updated dependencies []:
  - @nostr-wot/data@0.1.1
  - @nostr-wot/wot@0.1.1

## 0.8.1

### Patch Changes

- Restart of the scoped packages at proper semver baselines.

  - `@nostr-wot/data`, `@nostr-wot/relay`, `@nostr-wot/wot` reset to **0.1.0** (initial public release).
  - `nostr-wot-sdk` (back-compat meta-package) bumps to **0.8.1**, declares the new scoped versions.
  - `<NostrSdkProvider>` moved out of `@nostr-wot/wot/react` into `nostr-wot-sdk` so apps that only need data don't have to install the WoT package. Two new providers:
    - `<NostrDataProvider>` in `@nostr-wot/data/react` — configures relays, profile aggregators, and cache.
    - `<NostrSdkProvider>` in `nostr-wot-sdk` — composes `<NostrDataProvider>` plus optional `<WoTProvider>` (opt-in via `wot.enabled`).
  - Keywords added to all four `package.json`s for npm search discoverability.

- Updated dependencies []:
  - @nostr-wot/data@0.1.0
  - @nostr-wot/relay@0.1.0
  - @nostr-wot/wot@0.1.0

## 0.8.0

### Minor Changes

- Initial release of the monorepo split.

  - New `@nostr-wot/data` package: pure-function Nostr data layer (profiles, notes, threads, follows, engagement) with NIP-65 outbox baked into every fetcher. Optional SWR cache + React hooks at `/cache` and `/react` subpaths.
  - New `@nostr-wot/relay` package: standalone relay utilities (`RelayPool`, `QueryBatcher`, `RelayStats`).
  - New `@nostr-wot/wot` package: Web-of-Trust scoring + browser-extension bridge. Adds `<NostrSdkProvider>` — the recommended top-level React provider with WoT opt-in.
  - `nostr-wot-sdk` continues as a back-compat meta-package re-exporting all of the above. Existing imports keep working unchanged.

### Patch Changes

- Updated dependencies []:
  - @nostr-wot/data@0.8.0
  - @nostr-wot/relay@0.8.0
  - @nostr-wot/wot@0.8.0
