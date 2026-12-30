import type { Event as NostrEvent, EventTemplate, Filter } from "nostr-tools";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import { parseRelayList } from "nostr-wot-sdk/data";
import {
  KIND_GIFT_WRAP,
  KIND_NIP04_DM,
  decryptNip04,
  unwrapGiftWrap,
} from "../index";
import { ingestMessage } from "./store";
import type { DMMessage, DMSession } from "./types";
import {
  KIND_NIP17_INBOX_RELAYS, latestRelayList, lookupInbox, publishWithReceipt, withTransport,
  type DMTransport,
} from "../delivery";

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
  transport?: DMTransport,
): Promise<NostrEvent> {
  const template: EventTemplate = {
    kind: KIND_NIP17_INBOX_RELAYS,
    created_at: Math.floor(Date.now() / 1000),
    content: "",
    tags: inboxRelays.map((url) => ["relay", url]),
  };
  const event = await signer.signEvent(template);
  await withTransport(transport, t => publishWithReceipt(t, publishRelays, event));
  return event;
}

/** Return the published inbox list or an empty array. Discovery relays are never added. */
export function fetchInboxRelays(
  pubkey: string,
  discoveryRelays: string[],
  transport?: DMTransport,
): Promise<string[]> {
  return withTransport(transport, t => lookupInbox(t, pubkey, discoveryRelays));
}

/** Live and historical inbox reads follow the same discovery policy. */
export async function receiveRelays(session: DMSession, signal: AbortSignal): Promise<string[]> {
  if (session.discoverInboxRelays === false) return session.relays;
  return lookupInbox(session.transport, session.myPubkey, session.relays, signal);
}

/** Subscribe until the returned teardown is called or the owning session closes. */
export function subscribeInbox(session: DMSession): () => void {
  session.signal.throwIfAborted();
  const { myPubkey, transport } = session;
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  session.signal.addEventListener("abort", stop, { once: true });
  signal.addEventListener("abort", () => session.signal.removeEventListener("abort", stop), { once: true });

  function listen(relays: string[], filters: Filter[]) {
    if (signal.aborted || !relays.length) return;
    const handle = transport.subscribe({
      relays, filters, priority: "dm",
      onEvent: event => { void ingestInboxEvent(session, event, signal); },
    });
    if (signal.aborted) handle.release();
    else signal.addEventListener("abort", () => handle.release(), { once: true });
  }

  try {
    listen(session.relays, [
      { kinds: [KIND_NIP04_DM], "#p": [myPubkey] },
      { kinds: [KIND_NIP04_DM], authors: [myPubkey] },
    ]);
  } catch (error) {
    stop();
    throw error;
  }
  void receiveRelays(session, signal)
    .then(relays => listen(relays, [{ kinds: [KIND_GIFT_WRAP], "#p": [myPubkey] }]))
    .catch(() => { /* no inbox subscription when discovery fails */ });
  return stop;
}

/** Returns the partner only when a new message was cached. */
export async function ingestInboxEvent(
  session: DMSession,
  event: NostrEvent,
  signal: AbortSignal,
): Promise<string | undefined> {
  if (signal.aborted) return;
  const { signer, myPubkey } = session;
  try {
    let message: DMMessage;
    if (event.kind === KIND_NIP04_DM) {
      const partner = event.pubkey === myPubkey ? event.tags.find(t => t[0] === "p")?.[1] : event.pubkey;
      if (!partner) return;
      message = {
        id: event.id, fromPubkey: event.pubkey, partnerPubkey: partner,
        content: await decryptNip04(signer, event, signal),
        createdAt: event.created_at, scheme: "nip04", raw: event,
      };
    } else if (event.kind === KIND_GIFT_WRAP) {
      const { message: rumor, senderPubkey } = await unwrapGiftWrap(signer, event, signal);
      const partner = senderPubkey === myPubkey ? rumor.tags.find(t => t[0] === "p")?.[1] : senderPubkey;
      if (!partner) return;
      message = {
        id: rumor.id, fromPubkey: senderPubkey, partnerPubkey: partner,
        content: rumor.content, createdAt: rumor.created_at, scheme: "nip17", raw: event,
      };
    } else return;
    if (!signal.aborted && ingestMessage(myPubkey, message)) return message.partnerPubkey;
  } catch {
    /* A mixed inbox can contain undecryptable events. */
  }
}

/** Legacy NIP-04 only. Never use NIP-65 outbox relays for a gift wrap. */
export function relaysForPartner(
  partnerPubkey: string,
  defaults: string[],
  transport?: DMTransport,
  signal?: AbortSignal,
): Promise<string[]> {
  return withTransport(transport, async t => {
    const event = await latestRelayList(t, partnerPubkey, defaults, 10002, signal).catch(() => undefined);
    signal?.throwIfAborted();
    return event ? [...new Set([...parseRelayList(event, "public").write, ...defaults])] : defaults;
  });
}
