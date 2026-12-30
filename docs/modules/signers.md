# nostr-wot-sdk/signers

[Read the online guide](https://nostrwot.com/docs/sdk/core/signers) · [Choose a package](../package-guide.md) · [Migrate to v4](../package-migration.md)

Ask a provider for a public key, signature or encryption operation through `NostrSigner`. Applications can pass a signer to `createClient({ signer })` or `client.events.sign(template, signer)` without handling the user’s private key.

| Class | Backend | When to use |
|---|---|---|
| `Nip07Signer` | `window.nostr` browser extension | Browser apps where the user has Alby / nos2x / Flamingo / Nostore installed |
| `Nip46Signer` | NIP-46 Nostr Connect (bunker) | Remote signers and mobile bunker apps |
| `NosskeyIframeSigner` | HTTPS iframe provider | Browser clients using a trusted passkey provider |

## Install

```bash
npm install nostr-wot-sdk nostr-tools
```

For code that manages a local private key, install `@nostr-wot/identity`. The [signing module](signer-core.md#in-process-signing) owns `PrivateKeySigner`.

## The interface

```ts
interface NostrSigner {
  getPublicKey(): Promise<string>;
  signEvent(template: EventTemplate): Promise<Event>;
  nip04Encrypt?(pubkey: string, plaintext: string): Promise<string>;
  nip04Decrypt?(pubkey: string, ciphertext: string): Promise<string>;
  nip44Encrypt?(pubkey: string, plaintext: string,
    opts?: { scheme: "pq"; recipientKemKey: string }): Promise<string>;
  nip44Decrypt?(pubkey: string, ciphertext: string): Promise<string>;
  close?(): Promise<void> | void;
}
```

Encryption methods are optional — not every backend supports both NIP-04 and NIP-44. Check `typeof signer.nip44Encrypt === "function"` before calling.

## Post-quantum sealing

For a hybrid message, verify the recipient’s kind 10203 attestation with [`@nostr-wot/pq`](../../packages/pq/README.md). Supply the public ML-KEM key in base64. The signer must support the requested envelope and retain its private keys.

`Nip07Signer` forwards the options to `window.nostr.nip44.encrypt`. An extension can ignore an extra argument. Confirm support before sending a hybrid message and reject an unexpected result. `Nip46Signer` rejects this option because the NIP-46 request carries only the recipient and plaintext.

```ts
import type { NostrSigner } from "nostr-wot-sdk/signers";
import { isPqEnvelope } from "@nostr-wot/pq";

export async function seal(signer: NostrSigner, recipient: string, recipientKemKey: string, text: string) {
  if (!signer.nip44Encrypt) throw new Error("NIP-44 unavailable");
  const sealed = await signer.nip44Encrypt(recipient, text, { scheme: "pq", recipientKemKey });
  if (!isPqEnvelope(sealed)) throw new Error("Signer returned an unexpected envelope");
  return sealed;
}
```

For in-process key management, `PrivateKeySigner` accepts the `pqKem` constructor option. See [in-process signing](signer-core.md#in-process-signing).

## NIP-07 (browser extension)

```ts
import { Nip07Signer, isNip07Available } from "nostr-wot-sdk/signers";

if (!isNip07Available()) throw new Error("No browser signer");
const signer = new Nip07Signer();          // detects window.nostr
const pubkey = await signer.getPublicKey();
const event = await signer.signEvent({
  kind: 1,
  created_at: Math.floor(Date.now() / 1000),
  tags: [],
  content: "hello",
});
```

`Nip07Signer` is a thin wrapper around `window.nostr.*`. It throws synchronously if no extension is detected — wrap construction in a try/catch or check `isNip07Available()` first.

## NIP-46 (bunker)

Two pairing modes:

### Bunker-initiated (paste a `bunker://` URI)

```ts
import { Nip46Signer } from "nostr-wot-sdk/signers";

const signer = await Nip46Signer.fromBunkerUri(
  "bunker://abc...?relay=wss://relay.x&secret=xxx",
  {
    onAuthChallenge: (url) => {
      // Only offer the user a link after validating the destination.
      showApprovalPrompt(url);
    },
  },
);

// Persist client identity so future sessions reuse it
// credentialStore is an application-provided protected storage adapter.
await credentialStore.set("bunker-client-nsec", signer.exportClientNsec());
```

`fromBunkerUri` accepts the standard `bunker://` URI (Amber's QR pairing, Nsec.app's connection screen, etc.) and auto-generates an ephemeral client key. To restore a pairing, decode the value from `exportClientNsec()` with `nip19.decode` from `nostr-tools`, require `type === "nsec"` and pass the decoded bytes as `clientSecretKey`. Protect both the client secret and bunker URI. Never put them in logs or analytics.

### Client-initiated (`nostrconnect://` QR)

The desktop generates the URI and shows it as a QR; the bunker scans it.

```ts
import { Nip46Signer } from "nostr-wot-sdk/signers";

const handle = Nip46Signer.startNostrConnect({
  relays: ["wss://relay.nsec.app", "wss://relay.damus.io"],
  metadata: { name: "MyApp", url: "https://myapp.com" },
  perms: "sign_event:1,nip44_encrypt,nip44_decrypt",
  pairTimeoutMs: 5 * 60_000,
  onAuthChallenge: (url) => {/* user-approval banner */},
});

renderQr(handle.uri);          // nostrconnect://<clientPubkey>?...
const signer = await handle.ready;  // resolves once the bunker pairs
```

`handle.cancel()` stops the pairing wait early. After `await handle.ready`, the signer behaves identically to one created via `fromBunkerUri` — `exportClientNsec()`, `signer.bunkerPubkey`, and `signer.relays` are all populated.

### Auth-URL challenges

The bunker may respond to any signing call with `result: "auth_url"` (meaning "ask the user to approve at this URL, then I'll send the real result"). Both `fromBunkerUri` and `startNostrConnect` accept an `onAuthChallenge(url)` callback — render the URL as a banner / link; the in-flight request stays pending until the bunker eventually responds with the real result or it times out.

## Passkey iframe

`NosskeyIframeSigner` takes an HTTPS `iframeUrl` and an optional container and timeout. Set the URL from trusted application configuration. The provider owns consent and keys. Call `close()` when the session ends.

## Other signer backends

Implement `NostrSigner` to connect your own backend, including NIP-55 or NDK adapters. Reject unsupported encryption requests explicitly.

## Composition

The `NostrSigner` interface is what every other SDK package consumes. To swap backends, just construct a different signer:

```ts
import { uploadToBlossom } from "nostr-wot-sdk/blossom";
import { sealAndGiftWrap } from "@nostr-wot/dm";
import { requestZapInvoice } from "@nostr-wot/wallet";

import { Nip07Signer } from "nostr-wot-sdk/signers";

const signer = new Nip07Signer();

await uploadToBlossom(file, { signer });
await sealAndGiftWrap(signer, recipientPubkey, {
  pubkey: await signer.getPublicKey(), kind: 14, content: message,
  tags: [["p", recipientPubkey]], created_at: Math.floor(Date.now() / 1000),
});
await requestZapInvoice(signer, {
  recipientPubkey, amountMsats, lud16, relays: ["wss://relay.damus.io"],
});
```

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](../../packages/sdk/LICENSE) and [NOTICE](../../packages/sdk/NOTICE).

## NIP-46 transport lifetime

Call `await signer.close()` on teardown, or `handle.cancel()` when abandoning QR pairing. An internally created pool belongs to the signer: failed pairing, timeout, cancellation, and close dispose its sockets, including connections still opening. A pool supplied through `pool` remains caller-owned; cleanup closes only this signer's subscriptions and never destroys the shared pool. The socket disposal follows the extension's `src/services/signing/nip46Connection.ts` transport ownership rules.
