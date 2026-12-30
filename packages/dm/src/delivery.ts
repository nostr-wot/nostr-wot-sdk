import { verifyEvent, type Event } from "nostr-tools";
import type { ClientTransport, PublishResult } from "nostr-wot-sdk";
import { createNostrRelayFactory, createRelayHub } from "nostr-wot-sdk/relay/hub";
import { parseInboxRelayList } from "nostr-wot-sdk/data";

export const KIND_NIP17_INBOX_RELAYS = 10050;
export type DMTransport = ClientTransport;

/** A private, unauthenticated transport, never the SDK's page-wide hub. */
export function createDMHub() {
  const hub = createRelayHub({ relayFactory: createNostrRelayFactory() });
  hub.setIdentity({ id: "session", pubkey: null, signer: null, authPolicy: "never-auth" });
  return hub;
}

/** Standalone helpers borrow the caller's transport or own a short-lived hub. */
export async function withTransport<T>(
  transport: DMTransport | undefined,
  task: (transport: DMTransport) => Promise<T>,
): Promise<T> {
  if (transport) return task(transport);
  const hub = createDMHub();
  try {
    return await task(hub);
  } finally {
    hub.dispose();
  }
}

export type DMRelayReceipt = {
  url: string;
  status: "accepted" | "rejected" | "unreachable";
  reason?: string;
};

const messages = {
  DM_DISCOVERY_FAILED: "Could not query the recipient's DM inbox",
  DM_INBOX_MISSING: "No usable NIP-17 inbox for this recipient",
  DM_NOT_ACCEPTED: "No relay acknowledged the event",
};

export class DMDeliveryError extends Error {
  constructor(
    readonly code: keyof typeof messages,
    readonly relays: DMRelayReceipt[] = [],
  ) {
    super(messages[code]);
    this.name = "DMDeliveryError";
  }
}

export interface DMSendReceipt {
  /** The event addressed to the recipient. Relay acceptance does not confirm receipt by the user. */
  event: Event;
  relays: DMRelayReceipt[];
  /** A failed self copy must never prompt a retry of an already accepted recipient wrap. */
  selfCopy?:
    | { status: "accepted"; relays: DMRelayReceipt[] }
    | { status: "failed"; code: DMDeliveryError["code"] | "DM_SELF_COPY_FAILED"; relays: DMRelayReceipt[] };
}

/**
 * Discovery relays only locate a signed kind 10050. They never supplement its
 * destinations, including when the newest list is empty or has been revoked.
 */
export async function lookupInbox(
  transport: DMTransport,
  pubkey: string,
  discoveryRelays: string[],
  signal?: AbortSignal,
): Promise<string[]> {
  const newest = await latestRelayList(transport, pubkey, discoveryRelays, KIND_NIP17_INBOX_RELAYS, signal);
  if (!newest) return [];
  // The shared parser also accepts legacy "r" tags. NIP-17 routing is stricter.
  const tags = newest.tags.filter(tag => tag[0] === "relay");
  return parseInboxRelayList({ ...newest, tags }, "public");
}

export async function latestRelayList(
  transport: DMTransport,
  pubkey: string,
  relays: string[],
  kind: number,
  signal?: AbortSignal,
): Promise<Event | undefined> {
  signal?.throwIfAborted();
  if (!relays.length) return;
  let events: readonly Event[];
  try {
    const result = await transport.query({
      relays, filters: [{ kinds: [kind], authors: [pubkey], limit: 1 }],
      maxWaitMs: 5000, cache: { mode: "bypass" }, signal,
    });
    signal?.throwIfAborted();
    if (!result.complete && !result.events.length) throw new DMDeliveryError("DM_DISCOVERY_FAILED");
    events = result.events;
  } catch {
    signal?.throwIfAborted();
    throw new DMDeliveryError("DM_DISCOVERY_FAILED");
  }
  let newest: Event | undefined;
  for (const event of events) {
    if (event.kind !== kind || event.pubkey !== pubkey || !verifyEvent(event)) continue;
    // NIP-01 breaks timestamp ties in favor of the lowest event ID.
    if (!newest || event.created_at > newest.created_at ||
        (event.created_at === newest.created_at && event.id < newest.id)) newest = event;
  }
  return newest;
}

export async function publishWithReceipt(
  transport: DMTransport,
  relays: string[],
  event: Event,
): Promise<DMRelayReceipt[]> {
  let outcomes: readonly PublishResult[];
  try {
    outcomes = await transport.publish({ relays, event, authMode: "never" });
  } catch {
    throw new DMDeliveryError("DM_NOT_ACCEPTED", relays.map(url => ({ url, status: "unreachable" })));
  }
  const receipts = outcomes.map(({ url, status, reason }): DMRelayReceipt => ({
    url,
    status: status === "ok" ? "accepted" : status === "rejected" ? "rejected" : "unreachable",
    ...(reason ? { reason } : {}),
  }));
  if (!receipts.some(r => r.status === "accepted")) throw new DMDeliveryError("DM_NOT_ACCEPTED", receipts);
  return receipts;
}
