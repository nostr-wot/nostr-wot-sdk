import { verifyEvent, type Event, type SimplePool } from "nostr-tools";
import { parseInboxRelayList } from "nostr-wot-sdk/data";

export const KIND_NIP17_INBOX_RELAYS = 10050;
export type DMTransport = Pick<SimplePool, "querySync" | "publish">;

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
  pool: DMTransport,
  pubkey: string,
  discoveryRelays: string[],
): Promise<string[]> {
  if (!discoveryRelays.length) return [];
  let events: Event[];
  try {
    events = await pool.querySync(
      discoveryRelays,
      { kinds: [KIND_NIP17_INBOX_RELAYS], authors: [pubkey], limit: 1 },
      { maxWait: 5000 },
    );
  } catch {
    throw new DMDeliveryError("DM_DISCOVERY_FAILED");
  }

  let newest: Event | undefined;
  for (const event of events) {
    if (event.kind !== KIND_NIP17_INBOX_RELAYS || event.pubkey !== pubkey) continue;
    if (!verifyEvent(event)) continue;
    // NIP-01 breaks timestamp ties in favor of the lowest event ID.
    if (!newest || event.created_at > newest.created_at ||
        (event.created_at === newest.created_at && event.id < newest.id)) newest = event;
  }
  if (!newest) return [];
  // The shared parser also accepts legacy "r" tags. NIP-17 routing is stricter.
  const tags = newest.tags.filter(tag => tag[0] === "relay");
  return parseInboxRelayList({ ...newest, tags }, "public");
}

export async function publishWithReceipt(
  pool: DMTransport,
  relays: string[],
  event: Event,
): Promise<DMRelayReceipt[]> {
  let outcomes: PromiseSettledResult<string>[];
  try {
    outcomes = await Promise.allSettled(pool.publish(relays, event));
  } catch {
    throw new DMDeliveryError("DM_NOT_ACCEPTED", relays.map(url => ({ url, status: "unreachable" })));
  }

  const receipts = relays.map((url, index): DMRelayReceipt => {
    const outcome = outcomes[index];
    if (!outcome) return { url, status: "unreachable" };
    if (outcome.status === "rejected") {
      const reason = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
      return { url, status: "rejected", reason };
    }
    // nostr-tools SimplePool can resolve a connection failure as a string.
    if (typeof outcome.value !== "string" || outcome.value.startsWith("connection failure:")) {
      return { url, status: "unreachable", reason: outcome.value };
    }
    return { url, status: "accepted" };
  });
  if (!receipts.some(r => r.status === "accepted")) throw new DMDeliveryError("DM_NOT_ACCEPTED", receipts);
  return receipts;
}
