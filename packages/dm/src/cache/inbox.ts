import type { Event as NostrEvent, EventTemplate } from "nostr-tools";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import { fetchRelayList, getPool, sharedCoalescer } from "nostr-wot-sdk/data";
import {
  KIND_GIFT_WRAP,
  KIND_NIP04_DM,
  decryptNip04,
  unwrapGiftWrap,
} from "../index";
import { ingestMessage } from "./store";
import type { DMMessage, DMSession } from "./types";
import { KIND_NIP17_INBOX_RELAYS, lookupInbox, publishWithReceipt } from "../delivery";

export { KIND_NIP17_INBOX_RELAYS };

/**
 * Publish a kind-10050 event listing the relays the user wants to
 * receive NIP-17 DMs on. Other clients sending us gift-wrapped DMs look
 * up this event to know where to publish.
 *
 * Single-shot: typically called once on DM-session bootstrap, or on
 * signer attach.
 */
export async function publishInboxRelays(
  signer: NostrSigner,
  publishRelays: string[],
  inboxRelays: string[],
): Promise<NostrEvent> {
  const template: EventTemplate = {
    kind: KIND_NIP17_INBOX_RELAYS,
    created_at: Math.floor(Date.now() / 1000),
    content: "",
    tags: inboxRelays.map((url) => ["relay", url]),
  };
  const pool = getPool();
  const event = await signer.signEvent(template);
  await publishWithReceipt(pool, publishRelays, event);
  return event;
}

/** Return the published inbox list or an empty array. Discovery relays are never added. */
export function fetchInboxRelays(pubkey: string, discoveryRelays: string[]): Promise<string[]> {
  return lookupInbox(getPool(), pubkey, discoveryRelays);
}

/**
 * Subscribe to inbound DMs (both NIP-04 kind-4 and NIP-17 kind-1059
 * gift wraps). Each event is decrypted with the session's signer and
 * pushed into the cache. Returns a teardown function.
 *
 * NIP-04 uses the session relays. Gift wraps use the discovered inbox,
 * or explicit session relays when the host disables receive discovery.
 */
export function subscribeInbox(session: DMSession): () => void {
  const myPk = session.myPubkey;
  let inboxRelays: string[] = session.relays;
  let unsubA: (() => void) | null = null;
  let unsubB: (() => void) | null = null;
  let unsubC: (() => void) | null = null;
  let cancelled = false;

  void (async () => {
    if (session.discoverInboxRelays !== false) {
      inboxRelays = await fetchInboxRelays(myPk, session.relays).catch(() => []);
    }
    if (cancelled) return;

    // NIP-04 inbound: kind 4 with #p == me
    unsubA = sharedCoalescer.enqueue({
      filters: [{ kinds: [KIND_NIP04_DM], "#p": [myPk] }],
      relays: session.relays,
      onEvent: (e) => void handleNip04(session, e),
    });

    // NIP-04 outbound (so we see our own messages echoed by relays): authored by me
    unsubB = sharedCoalescer.enqueue({
      filters: [{ kinds: [KIND_NIP04_DM], authors: [myPk] }],
      relays: session.relays,
      onEvent: (e) => void handleNip04(session, e),
    });

    // NIP-17 inbound: kind 1059 with #p == me
    if (!inboxRelays.length) return;
    unsubC = sharedCoalescer.enqueue({
      filters: [{ kinds: [KIND_GIFT_WRAP], "#p": [myPk] }],
      relays: inboxRelays,
      onEvent: (e) => void handleGiftWrap(session, e),
    });
  })();

  return () => {
    cancelled = true;
    unsubA?.();
    unsubB?.();
    unsubC?.();
  };
}

async function handleNip04(session: DMSession, event: NostrEvent): Promise<void> {
  try {
    const plaintext = await decryptNip04(session.signer, event);
    const partnerPk =
      event.pubkey === session.myPubkey
        ? event.tags.find((t) => t[0] === "p")?.[1]
        : event.pubkey;
    if (!partnerPk) return;
    const msg: DMMessage = {
      id: event.id,
      fromPubkey: event.pubkey,
      partnerPubkey: partnerPk,
      content: plaintext,
      createdAt: event.created_at,
      scheme: "nip04",
      raw: event,
    };
    ingestMessage(session.myPubkey, msg);
  } catch {
    /* decryption failure (likely a different recipient); skip */
  }
}

async function handleGiftWrap(session: DMSession, event: NostrEvent): Promise<void> {
  try {
    const { message, senderPubkey } = await unwrapGiftWrap(session.signer, event);
    const partnerPk =
      senderPubkey === session.myPubkey
        ? message.tags.find((t) => t[0] === "p")?.[1]
        : senderPubkey;
    if (!partnerPk) return;
    const msg: DMMessage = {
      id: message.id,
      fromPubkey: senderPubkey,
      partnerPubkey: partnerPk,
      content: message.content,
      createdAt: message.created_at,
      scheme: "nip17",
      raw: event,
    };
    ingestMessage(session.myPubkey, msg);
  } catch {
    /* not addressed to us, or decrypt failed; skip */
  }
}

/**
 * Re-fetch a partner's NIP-65 write relays (outbox model) and merge
 * with the session's defaults. Legacy NIP-04 only. Never use these for NIP-17.
 */
export async function relaysForPartner(
  partnerPubkey: string,
  defaults: string[],
): Promise<string[]> {
  const list = await fetchRelayList(partnerPubkey, defaults).catch(() => null);
  if (!list || list.write.length === 0) return defaults;
  return [...new Set([...list.write, ...defaults])];
}
