# @nostr-wot/wallet

[Online documentation](https://nostrwot.com/docs/sdk/wallet) · [Package guide](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-guide.md) · [Migrate to v4](https://github.com/nostr-wot/nostr-wot-sdk/blob/main/docs/package-migration.md)

Use Nostr Wallet Connect (NIP-47) for invoice payments and NIP-57 for zaps. Treat the full connection URI as a secret. Never include it in logs, screenshots or client bundles.

| Module | Standard | Use case |
|---|---|---|
| `NwcClient` | NIP-47 Nostr Wallet Connect | Pay invoices, get balance, list transactions via a remote wallet daemon over Nostr |
| `buildZapRequest` / `requestZapInvoice` | NIP-57 zaps | Build LNURL+zap-request flow for tipping notes / profiles |

## Install

```bash
npm install @nostr-wot/wallet nostr-wot-sdk nostr-tools
```

## NIP-47 — Nostr Wallet Connect

Use a protected connection URI issued by a wallet. The root client uses the first relay in the URI. Pass a pool when you need explicit control over socket lifetime. This example reads a balance without making a payment.

```ts
import { NwcClient, parseNwcUri } from "@nostr-wot/wallet";
import { SimplePool } from "nostr-tools";

export async function readBalance(uri: string) {
  const pool = new SimplePool();
  const connection = parseNwcUri(uri);
  try {
    const wallet = new NwcClient(connection, pool);
    const { balance } = await wallet.getBalance();
    return balance; // millisatoshis
  } finally {
    pool.close([connection.relay]);
  }
}
```

For an existing pool, `NwcClient.fromUri(uri, pool)` combines parsing and construction. The wallet must publish a capabilities event. Keep a shared pool open until its owner finishes.

### Invoice methods

| Root client call | Behavior |
| --- | --- |
| `wallet.makeInvoice(1000, "test")` | Request an invoice for 1,000 **satoshis**. The client converts this to millisatoshis for the wallet. |
| `wallet.lookupInvoice(paymentHash)` | Check an existing invoice, including its settlement status when available. |
| `wallet.payInvoice(invoice)` | Submit a BOLT11 string after explicit approval. Returns `preimage` and optional `fees_paid`. |
| `wallet.call("list_transactions", { limit: 50 })` | Make a lower-level request when the wallet supports that method. |

An ambiguous response to `payInvoice` can mean a payment already happened. Check the wallet before attempting another payment. See [caller-owned NWC transport](#caller-owned-nwc-transport) for typed outcomes.

## NIP-57 — Zaps

Supply the recipient’s Lightning address from their profile. `requestZapInvoice` resolves LNURL metadata, requests a kind 9734 signature and calls the provider for a BOLT11 invoice. Show the payment details for review before asking the wallet to pay it.

```ts
import { requestZapInvoice } from "@nostr-wot/wallet";
import { Nip07Signer } from "nostr-wot-sdk/signers";

export function requestNoteZap(recipientPubkey: string, lud16: string, eventId: string) {
  const signer = new Nip07Signer();
  return requestZapInvoice(signer, {
    recipientPubkey,
    amountMsats: 21_000, // 21 sats
    comment: "great post",
    relays: ["wss://relay.damus.io"],
    lud16, // required Lightning address
    eventId, // omit for a profile zap
  });
}
```

The result contains `invoice` and `zapRequest`. Requesting an invoice does not pay it. A provider may publish a kind 9735 receipt on the listed relays after settlement. React callers can install React and use `useZapReceipts(pubkey, onReceipt)` from `@nostr-wot/wallet/react` inside the SDK’s `NostrProvider` for notifications on the current client’s explicit relays.

### Lower-level

```ts
import { buildZapRequest } from "@nostr-wot/wallet";

const { event, encoded } = await buildZapRequest(signer, {
  recipientPubkey,
  amountMsats: 21_000,
  comment: "...",
  relays,
  eventId,
});

// Append `?nostr=${encoded}&amount=${amountMsats}&comment=...` to the
// recipient's LNURL-pay callback yourself, parse the invoice from
// the JSON response.
```

## License

GNU General Public License version 3 only (`GPL-3.0-only`) — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Caller-owned NWC transport

Import `NwcClient`, `parseNwcUri`, and `NwcTransport` from `@nostr-wot/wallet/nwc` when an application already owns its relay connections. The client accepts a parsed connection and a transport with `subscribe`, `publish`, and `query` methods. It does not create sockets. The optional `createPoolNwcTransport` adapts an existing `nostr-tools` pool.

The protocol client reads the wallet's info event, negotiates NIP-44 when advertised (otherwise NIP-04), waits for the answer subscription to become ready, and adds request expiration. URI parsing accepts WSS relays and WS only for localhost or loopback development endpoints, rejects embedded credentials, validates the client secret, and retains up to three distinct relays.

`NwcError.outcome` is `not-paid` only when no relay could have received the request or the wallet explicitly rejected it. `unknown` means a payment may have completed. Never automatically submit a second payment. The transport's `publish` must return `false` only when it can make that no-delivery guarantee; an ambiguous failure must remain unknown. Timeouts, malformed replies, and transport exceptions after sending are unknown outcomes.

The root client delegates to the same protocol implementation. For a multi-relay connection, use `parseNwcUri` and `NwcClient` from the same `@nostr-wot/wallet/nwc` entry point. The root parser returns the single-relay shape.
