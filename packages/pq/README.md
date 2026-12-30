# @nostr-wot/pq

[Online documentation](https://nostrwot.com/docs/sdk/pq) · [Package guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-guide.md) · [Migrate to v4](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-migration.md)

Verify Nostr post-quantum key attestations or build a hybrid message envelope inside a trusted signer. Applications sending private messages should start with [the DM inbox API](https://nostrwot.com/docs/sdk/dm/inbox-cache) to handle relay selection and delivery.

Derives ML-KEM-1024 and ML-DSA-87 keys from a NIP-06 seed, and builds, parses and verifies the `kind:10203` attestation that advertises them.

```bash
npm install @nostr-wot/pq nostr-tools
```

## Key ownership

Keep the BIP-39 seed and private keys inside the signer. A messaging application only needs the recipient’s verified public attestation and a signer that supports hybrid sealing. Public events still use Nostr signatures. The envelope covers message content and does not change what recipients or relay addresses appear on the network.

## Derivation

The signer derives independent keys from the same BIP-39 seed using these labels.

```
kem_seed = HKDF-SHA256(seed, info = "nip-pqc/v1/ml-kem-1024/<account>", 64)
dsa_seed = HKDF-SHA256(seed, info = "nip-pqc/v1/ml-dsa-87/<account>",  32)
```

`derivePqKeys` expects a BIP-39 seed. Passing the Nostr private key would produce unrelated keys and break recovery.

## Usage

### Derive keys

Install `@scure/bip39` for this seed conversion example.

```ts
import { mnemonicToSeedSync } from '@scure/bip39';
import { derivePqKeys } from '@nostr-wot/pq';

const seed = mnemonicToSeedSync(mnemonic); // 24 words
const { kem, dsa } = derivePqKeys(seed, 0);
```

The second argument names the account: a NIP-06 account index, or the canonical BIP-32 path the account was restored at. A path in the NIP-06 sequence (`m/44'/1237'/0'/0/{n}`) selects the same keys as the index `n`; any other path gets its own namespace, `path/<path>`, and is never collapsed to its last child index, so two custom paths sharing a last index do not share post-quantum keys. A path that is not canonical (`h` for hardened, whitespace) is refused rather than derived under a spelling no other implementation would produce.

### Prepare an attestation

```ts
import { buildAttestationTags, PQC_KIND } from '@nostr-wot/pq';
import { finalizeEvent } from 'nostr-tools';

const event = finalizeEvent({
  kind: PQC_KIND,
  created_at: Math.floor(Date.now() / 1000),
  content: '',
  tags: buildAttestationTags({
    pubkey, kem: kem.publicKey, dsa: dsa.publicKey,
    origin: 'derived', dsaSecretKey: dsa.secretKey,
  }),
}, secretKey);
```

`origin: 'derived'` asserts that one mnemonic restores these keys, so it is only valid from a 256-bit (24-word) seed. Anything weaker must be published as `'independent'` and backed up separately.

### Check whether someone can receive post-quantum messages

```ts
import { attestationFilter, verifyAttestation, encapsulate, hybridKey } from '@nostr-wot/pq';

const event = await pool.get(relays, attestationFilter([theirPubkey]));
if (!event || event.pubkey !== theirPubkey) throw new Error('No matching attestation');

const att = verifyAttestation(event); // kind, secp256k1 signature, then the tags
if (!att.usable || !att.kem) throw new Error('No usable attestation');

const { cipherText, sharedSecret } = encapsulate(att.kem);
const key = hybridKey(sharedSecret, nip44ConversationKey);
```

`parseAttestation` is strict on purpose. A malformed or unproven attestation returns `usable: false` with an explicit problem list rather than being partially accepted — the failure worth engineering against is a sender *believing* a recipient is reachable post-quantum when they are not.

`verifyAttestation` is the whole check for an event fetched from a relay: a wrong kind or a signature that does not verify yields `usable: false` with no key at all (`wrongKind`, `badSignature`) before a single tag is read. `parseAttestation` underneath it reads the tags only and does **not** verify the event's secp256k1 signature; use it when the signature has already been checked.

## Proof of possession

The Nostr event signature identifies the publisher. An ML-DSA signature binds the publisher’s public key and both advertised post-quantum keys. Verify the attestation before using its contents and check that the author matches the intended recipient.

## Hybrid, not replacement

`hybridKey` combines the KEM secret and the NIP-44 conversation key. Both are needed to open an envelope.

## The message envelope

The envelope carries an ML-KEM-1024 ciphertext and an XChaCha20-Poly1305-sealed message. For a NIP-17 delivery the encrypted rumor becomes the `content` of the kind 13 seal, which is then gift-wrapped as kind 1059. Both endpoints need hybrid support.

```ts
import { encryptPq, decryptPq } from '@nostr-wot/pq';

const parties = { sender: myPubkey, recipient: theirPubkey };

const payload = encryptPq('hello', att.kem!, nip44ConversationKey, parties);
// On the receiving device, with the recipient’s matching keys
const text = decryptPq(payload, recipientKem.secretKey, nip44ConversationKey, parties);
```

Two ways to look at a payload before opening it. `isPqEnvelope(payload)` is the boolean a cipher routes on. `classifyEnvelope(payload)` is the one a caller that reports failures should use, because a boolean cannot tell "somebody else's ciphertext" from "ours and broken":

| `classifyEnvelope` | Means |
| --- | --- |
| `'pq'` | A complete envelope at this version and algorithm. Identical to `isPqEnvelope`. |
| `'pq-unreadable'` | The header names **our** version and we cannot open it: truncated, an algorithm byte we do not implement, or base64 this host cannot decode. |
| `'classic'` | Nothing claims to be ours. NIP-44's version byte is 0x02, so its ciphertext lands here, as does anything that is not base64. |

The version and algorithm bytes are decoded from the first four base64 characters inline, without `atob` or `Buffer`, so a host that has neither still gets `'pq-unreadable'` for a valid envelope rather than being told it is classic and sent to the wrong code. A payload claiming a version this package has never heard of cannot be distinguished from a classic ciphertext of that version, so it is called classic — the honest answer, not a guess.

### Send a gift-wrapped direct message

Applications with a DM session should install `@nostr-wot/dm` and request hybrid sealing from a compatible signer. Verify that the latest attestation is for the intended recipient. The sender’s optional self-copy requires the sender’s own KEM key.

```ts
import { verifyAttestation, toBase64 } from '@nostr-wot/pq';
import { sendDMWithReceipt, type DMSession } from '@nostr-wot/dm/cache';
import type { Event } from 'nostr-tools';

export async function sendHybrid(session: DMSession, to: string, event: Event, text: string) {
  const att = verifyAttestation(event);
  if (event.pubkey !== to || !att.usable || !att.kem) throw new Error('No usable recipient key');
  return sendDMWithReceipt(session, to, text, {
    pq: { scheme: 'pq', recipientKemKey: toBase64(att.kem) },
  });
}
```

The session queries the recipient’s signed kind 10050 event. It requires at least one inbox acknowledgement. A missing inbox, missing hybrid key or unsupported signer must not trigger a plaintext or classical retry.

### Low-level gift wraps for signer hosts

`createPqDirectMessage` constructs an event and does not publish anything. A host managing its own transport must send only to the recipient’s signed inbox relays. Keep secret keys inside the trusted host.

```ts
import { createPqDirectMessage, openPqDirectMessage, inboxFilter } from '@nostr-wot/pq';

const wrap = createPqDirectMessage({
  content: 'hello',
  senderSecretKey: mySecretKey,
  recipientPubkey: theirPubkey,
  recipientKemKey: att.kem!,
});

// On the receiving device, query your own inbox with inboxFilter(theirPubkey).
const msg = openPqDirectMessage({
  wrap,
  recipientSecretKey,
  recipientKemSecretKey: recipientKem.secretKey,
});
```

`openPqDirectMessage` returns `null` for a classic gift wrap. It throws for malformed or unauthenticated hybrid messages, including a mismatch between the rumor author and the signer of the seal.

### Wire format

```
version   1 byte    0x01
alg       1 byte    0x01 = ML-KEM-1024 + NIP-44 conversation key, XChaCha20-Poly1305
kem_ct    1568      ML-KEM-1024 ciphertext
nonce     24        XChaCha20-Poly1305 nonce
sealed    variable  AEAD(padded plaintext), includes the 16-byte tag
```

base64-encoded for transport.

### Framing

- The first byte identifies the envelope version. The second selects the algorithm.
- Key derivation uses both the KEM secret and the NIP-44 conversation key.
- Associated data includes the version, algorithm and both public keys.
- Padding groups messages into size ranges. Ciphertext length still reveals the range.
- Envelope decryption returns one generic error on failure.

### Gift-wrapped message size

Measured on the complete `kind:1059` event, serialized as a relay sees it:

| message | classic NIP-17 | post-quantum | overhead | ratio |
|---|---|---|---|---|
| "hi" (2 chars) | 1,533 B | 4,605 B | +3,072 B | 3.0x |
| chat line (32) | 1,701 B | 4,605 B | +2,904 B | 2.7x |
| a tweet (280) | 2,213 B | 5,285 B | +3,072 B | 2.4x |
| a paragraph (1 KB) | 3,921 B | 7,333 B | +3,412 B | 1.9x |
| a long note (4 KB) | 11,429 B | 14,161 B | +2,732 B | 1.2x |
| a document (16 KB) | 38,737 B | 44,197 B | +5,460 B | 1.1x |

**~3 KB constant overhead, about 2.4x on a typical chat message.** At 100 messages a day that is **+300 KB/day, or +107 MB/year per conversation** — the number relay operators will care about, and the strongest argument anyone will make against adopting this.

Worth noting that NIP-59 is already expensive for its own reasons: a *classic* two-character "hi" costs 1,533 bytes. Gift wrap has a ~1.5 KB floor no matter what. Post-quantum raises that floor; it does not create it.

### Where the layering saves 16-28%

NIP-59 base64-encodes at every layer, so anything placed in the rumor is expanded by 4/3 three times over. Putting the envelope at the **seal** layer instead of inside the rumor removes an entire expansion of the 1568-byte ML-KEM ciphertext:

| message | envelope in rumor | envelope at seal | saved |
|---|---|---|---|
| "hi" | 5,969 B | 4,605 B | 1,364 B (22.9%) |
| a tweet (280) | 7,333 B | 5,285 B | 2,048 B (27.9%) |
| 1 KB | 8,701 B | 7,333 B | 1,368 B (15.7%) |
| 4 KB | 16,893 B | 14,161 B | 2,732 B (16.2%) |

This is a framing optimisation, not a cryptographic compromise — nothing is weakened, and it is arguably the more natural placement, since the seal is already where NIP-59 puts the rumor's confidentiality. The envelope replaces that layer's encryption rather than nesting inside it.

### Speed

**1.27 ms to encrypt, 1.60 ms to decrypt** a 280-byte message (Node 20, Apple silicon, average of 100).

## What this does not do

The envelope protects message content. Ordinary event authentication still relies on Nostr’s secp256k1 signatures. Relays still see the recipient of the outer gift wrap, the approximate message size and network timing. Applications must verify attestations, limit publication to the recipient’s inboxes and keep private keys out of logs and untrusted code.

## Parameter sets

The package uses ML-KEM-1024 and ML-DSA-87. The wire format and derivation labels above specify the supported combination.

## References

- [FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) — ML-KEM
- [FIPS 204](https://csrc.nist.gov/pubs/fips/204/final) — ML-DSA
- [NIP-06](https://github.com/nostr-protocol/nips/blob/master/06.md) — seed derivation
- [nips#1971](https://github.com/nostr-protocol/nips/issues/1971) — the discussion this responds to

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
