import { getEventHash, type Event, type UnsignedEvent } from "nostr-tools";
import { buildChatMessage, encryptNip04, sealAndGiftWrap } from "../index";
import {
  DMDeliveryError, lookupInbox, publishWithReceipt, type DMSendReceipt,
} from "../delivery";
import { relaysForPartner } from "./inbox";
import { ingestMessage } from "./store";
import type { DMSession, SendDMOptions } from "./types";

async function sendSelfCopy(
  session: DMSession,
  message: UnsignedEvent,
  options: SendDMOptions,
): Promise<DMSendReceipt["selfCopy"]> {
  try {
    const relays = await lookupInbox(session.transport, session.myPubkey, session.relays, session.signal);
    session.signal.throwIfAborted();
    if (!relays.length) throw new DMDeliveryError("DM_INBOX_MISSING");
    const copy = await sealAndGiftWrap(session.signer, session.myPubkey, message, {
      signal: session.signal,
      pq: typeof options.selfCopy === "object" ? options.selfCopy.pq : undefined,
    });
    session.signal.throwIfAborted();
    return { status: "accepted", relays: await publishWithReceipt(session.transport, relays, copy) };
  } catch (error) {
    return error instanceof DMDeliveryError
      ? { status: "failed", code: error.code, relays: error.relays }
      : { status: "failed", code: "DM_SELF_COPY_FAILED", relays: [] };
  }
}

/** Publish the DM and cache only after at least one recipient relay acknowledges it. */
export async function sendDMWithReceipt(
  session: DMSession,
  partnerPubkey: string,
  content: string,
  options: SendDMOptions = {},
): Promise<DMSendReceipt> {
  const { signal, transport } = session;
  signal.throwIfAborted();
  const scheme = options.scheme ?? "nip17";
  if (scheme === "nip04" && (options.pq || options.selfCopy)) {
    throw new Error("Post-quantum sealing and separate sender copies require NIP-17");
  }
  if (options.pq && options.selfCopy && (options.selfCopy === true || !options.selfCopy.pq)) {
    throw new Error("A post-quantum sender copy requires the sender's own KEM key");
  }
  const targets = scheme === "nip04"
    ? await relaysForPartner(partnerPubkey, session.relays, transport, signal)
    : await lookupInbox(transport, partnerPubkey, session.relays, signal);
  signal.throwIfAborted();
  if (!targets.length && scheme !== "nip04") throw new DMDeliveryError("DM_INBOX_MISSING");

  const inner = scheme === "nip04" ? undefined : buildChatMessage(session.myPubkey, partnerPubkey, content);
  const event = inner
    ? await sealAndGiftWrap(session.signer, partnerPubkey, inner, { pq: options.pq, signal })
    : await encryptNip04(session.signer, partnerPubkey, content, signal);
  signal.throwIfAborted();
  // A publish already handed to a relay cannot be recalled. Report its acknowledgement
  // even after logout, without restoring the cache or starting a second publication.
  const relays = await publishWithReceipt(transport, targets, event);
  if (!signal.aborted) ingestMessage(session.myPubkey, {
    id: inner ? getEventHash(inner) : event.id,
    fromPubkey: session.myPubkey,
    partnerPubkey,
    content,
    createdAt: inner?.created_at ?? event.created_at,
    scheme,
    raw: event,
  });

  const receipt: DMSendReceipt = { event, relays };
  if (inner && options.selfCopy && partnerPubkey !== session.myPubkey) {
    receipt.selfCopy = await sendSelfCopy(session, inner, options);
  }
  return receipt;
}

/** Event-only compatibility API. Use sendDMWithReceipt for per-relay outcomes. */
export async function sendDM(
  session: DMSession,
  partnerPubkey: string,
  content: string,
  options: SendDMOptions = {},
): Promise<Event> {
  return (await sendDMWithReceipt(session, partnerPubkey, content, options)).event;
}
