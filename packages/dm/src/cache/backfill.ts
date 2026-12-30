import type { Filter } from "nostr-tools";
import { KIND_GIFT_WRAP, KIND_NIP04_DM } from "../index";
import { ingestInboxEvent, receiveRelays } from "./inbox";
import type { DMSession } from "./types";

export interface BackfillOptions {
  /** Number of 30-day windows to walk back. Default 12 (≈1 year). */
  windows?: number;
  /** Per-window event ceiling per filter. Default 200. */
  limit?: number;
  /** Stop early once at least this many distinct partners are seen. */
  minPartners?: number;
  /** Override the inbox relay set used for the walk. */
  relays?: string[];
  /** Hard wallclock budget across all windows (ms). Default 30s. */
  timeoutMs?: number;
  /** Skip NIP-04 walk (only walk gift wraps). */
  nip17Only?: boolean;
}

export interface BackfillResult {
  /** Distinct partner pubkeys discovered (does not include `myPubkey`). */
  partners: string[];
  /** Newly ingested messages after deduplication. */
  ingested: number;
  /** Number of windows actually walked before stop conditions hit. */
  windowsWalked: number;
}

/**
 * Walk past kind-4 + kind-1059 events in `windows` 30-day buckets,
 * decrypt each, ingest into the cache, and return the set of partners
 * seen. Designed for one-shot bootstrap, NOT live subscriptions.
 *
 * Stop conditions (whichever fires first):
 *   - `windows` buckets exhausted
 *   - `minPartners` distinct partners seen
 *   - `timeoutMs` budget expired
 *   - empty bucket (no events older than `until`) → assume nothing more
 */
export async function backfillInbox(
  session: DMSession,
  opts: BackfillOptions = {},
): Promise<BackfillResult> {
  const windows = opts.windows ?? 12;
  const limit = opts.limit ?? 200;
  const { signal, transport } = session;
  signal.throwIfAborted();
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const minPartners = opts.minPartners ?? Infinity;

  const partners = new Set<string>();
  let ingested = 0;
  let until = Math.floor(Date.now() / 1000);
  const deadline = Date.now() + timeoutMs;
  let walked = 0;
  const inbox = opts.relays ?? await receiveRelays(session, signal);
  const legacy = opts.relays ?? session.relays;
  signal.throwIfAborted();

  for (let i = 0; i < windows; i++) {
    if (Date.now() >= deadline) break;
    if (partners.size >= minPartners) break;
    walked++;

    const since = until - 30 * 24 * 3600;
    const remaining = Math.max(1000, deadline - Date.now());
    const perFilterTimeout = Math.min(8000, remaining);

    const read = async (relays: string[], filters: Filter[]) => {
      if (!relays.length) return [];
      const result = await transport.query({
        filters, relays, maxWaitMs: perFilterTimeout, signal, cache: { mode: "bypass" },
      });
      return result.events;
    };

    const [wraps, classic] = await Promise.all([
      read(inbox, [{ kinds: [KIND_GIFT_WRAP], "#p": [session.myPubkey], since, until, limit }]),
      opts.nip17Only ? [] : read(legacy, [
        { kinds: [KIND_NIP04_DM], "#p": [session.myPubkey], since, until, limit },
        { kinds: [KIND_NIP04_DM], authors: [session.myPubkey], since, until, limit },
      ]),
    ]);
    signal.throwIfAborted();
    if (!wraps.length && !classic.length) break;
    for (const event of [...wraps, ...classic]) {
      const partner = await ingestInboxEvent(session, event, signal);
      signal.throwIfAborted();
      if (partner) {
        partners.add(partner);
        ingested++;
      }
    }

    until = since;
  }

  return { partners: Array.from(partners), ingested, windowsWalked: walked };
}
