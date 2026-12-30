import { afterEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, type Event } from "nostr-tools";
import type { PublishResult, PublishSpec, QuerySpec, SubscribeSpec } from "nostr-wot-sdk/relay/hub";
import { PrivateKeySigner } from "@nostr-wot/identity/signing";
import { unwrapGiftWrap } from "../src";
import {
  _resetSession, fetchInboxRelays, getThread, publishInboxRelays, sendDM, sendDMWithReceipt,
  initDMSession, closeDMSession, clearDMSession, subscribeInbox, backfillInbox,
} from "../src/cache";

const sender = generateSecretKey();
const recipient = generateSecretKey();
const me = getPublicKey(sender);
const peer = getPublicKey(recipient);
const config = { myPubkey: me, signer: new PrivateKeySigner(sender), relays: ["wss://discovery.invalid"] };
const target = "wss://inbox.invalid";
const mine = "wss://own.invalid";

function inbox(relays: string[], key = recipient, created_at = 1, kind = 10050) {
  return finalizeEvent({
    kind, created_at, tags: relays.map(url => ["relay", url]), content: "",
  }, key);
}

const accepted = (url: string): PublishResult => ({ url, status: "ok", reason: null });
const rejected = (url: string): PublishResult => ({ url, status: "rejected", reason: "blocked" });

function transport(events: Event[]) {
  const query = vi.fn(async (_spec: QuerySpec) => ({
    events, complete: true, fromCache: false, perRelay: {},
  }));
  const publish = vi.fn(async ({ relays }: PublishSpec) => relays.map(accepted));
  const subscribe = vi.fn((_spec: SubscribeSpec) => ({
    keys: [], shared: false, release: vi.fn(), setPriority: vi.fn(),
  }));
  return { query, publish, subscribe, dispose: vi.fn() };
}

async function open(events: Event[]) {
  const own = transport(events);
  const session = await initDMSession({ ...config, transport: own });
  return { ...own, session };
}

afterEach(() => {
  _resetSession(me);
  vi.restoreAllMocks();
});

describe("DM relay delivery", () => {
  it("only targets valid relay tags from the newest signed inbox for this recipient", async () => {
    const otherKind = inbox(["wss://write.invalid"], recipient, 5, 10002);
    const forged = { ...JSON.parse(JSON.stringify(inbox([mine], recipient, 7))), sig: "0".repeat(128) };
    const { session, query, publish } = await open([
      inbox(["wss://old.invalid"]), inbox([mine], sender, 4), otherKind, forged,
      inbox([target, target, "https://bad.invalid", "wss://127.0.0.1"], recipient, 3),
    ]);
    const wrap = await sendDM({ ...session, discoverInboxRelays: false }, peer, "hello");
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      relays: session.relays, filters: [{ authors: [peer], kinds: [10050], limit: 1 }],
      cache: { mode: "bypass" }, signal: session.signal,
    }));
    expect(publish).toHaveBeenCalledExactlyOnceWith({ relays: [target], event: wrap, authMode: "never" });
    const { message } = await unwrapGiftWrap(new PrivateKeySigner(recipient), wrap);
    expect(getThread(me, peer)).toMatchObject([{ id: message.id, createdAt: message.created_at }]);
  });

  it("stops before signing when there is no inbox or a newer list has revoked all relays", async () => {
    const { session, publish } = await open([inbox([target]), inbox([], recipient, 2)]);
    const sign = vi.spyOn(session.signer, "signEvent");
    expect(await fetchInboxRelays(peer, session.relays, session.transport)).toEqual([]);
    await expect(sendDM(session, peer, "blocked")).rejects.toMatchObject({ code: "DM_INBOX_MISSING" });
    expect(sign).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(getThread(me, peer)).toEqual([]);
  });

  it("never falls back to session relays after discovery fails", async () => {
    const { session, query, publish } = await open([]);
    query.mockRejectedValueOnce(new Error("offline"));
    await expect(sendDM(session, peer, "blocked")).rejects.toMatchObject({ code: "DM_DISCOVERY_FAILED" });
    expect(publish).not.toHaveBeenCalled();
  });

  it("does not cache on rejection, missing acknowledgement or timeout", async () => {
    const { session, publish } = await open([inbox([target, mine])]);
    publish.mockResolvedValueOnce([rejected(target), { url: mine, status: "timeout", reason: null }]);
    await expect(sendDM(session, peer, "hello", { selfCopy: true })).rejects.toMatchObject({
      code: "DM_NOT_ACCEPTED",
      relays: [{ url: target, status: "rejected" }, { url: mine, status: "unreachable" }],
    });
    expect(publish).toHaveBeenCalledTimes(1);
    publish.mockResolvedValueOnce([]);
    await expect(sendDM(session, peer, "hello")).rejects.toMatchObject({ code: "DM_NOT_ACCEPTED" });
    expect(getThread(me, peer)).toEqual([]);
  });

  it("keeps both discovery and publication on the pool selected before discovery", async () => {
    const original = await open([inbox([target])]);
    const send = sendDM(original.session, peer, "hello");
    const replacement = await open([inbox([mine])]);
    await send;
    expect(original.publish).toHaveBeenCalledExactlyOnceWith({ relays: [target], event: expect.anything(), authMode: "never" });
    expect(replacement.publish).not.toHaveBeenCalled();
  });

  it("ignores nonstandard r tags and breaks equal timestamps using the lowest ID", async () => {
    const first = inbox([target]);
    const second = inbox([mine]);
    const records = [first, second].sort((a, b) => b.id.localeCompare(a.id));
    expect(await fetchInboxRelays(peer, config.relays, transport(records))).toEqual([records[1].tags[0][1]]);
    const legacyTag = finalizeEvent({ kind: 10050, content: "", tags: [["r", target]], created_at: 2 }, recipient);
    expect(await fetchInboxRelays(peer, config.relays, transport([first, legacyTag]))).toEqual([]);
  });

  it("reports partial acceptance and waits for an acknowledgement before updating the thread", async () => {
    const { session, publish } = await open([inbox([target, mine])]);
    let confirm!: (result: PublishResult[]) => void;
    let start!: () => void;
    const ready = new Promise<void>(resolve => { start = resolve; });
    publish.mockImplementationOnce(() => {
      start();
      return new Promise<PublishResult[]>(resolve => { confirm = resolve; });
    });
    const send = sendDMWithReceipt(session, peer, "hello");
    await ready;
    expect(getThread(me, peer)).toEqual([]);
    confirm([accepted(target), rejected(mine)]);
    expect((await send).relays).toEqual([
      { url: target, status: "accepted" }, { url: mine, status: "rejected", reason: "blocked" },
    ]);
    expect(getThread(me, peer)).toHaveLength(1);
  });

  it("separates a requested sender copy and preserves the rumor ID", async () => {
    const { session, publish } = await open([inbox([target]), inbox([mine], sender)]);
    const receipt = await sendDMWithReceipt(session, peer, "hello", { selfCopy: true });
    expect(receipt.selfCopy?.status).toBe("accepted");
    const [[{ relays: toPeer, event: wrap }], [{ relays: toSelf, event: copy }]] = publish.mock.calls;
    expect(toPeer).toEqual([target]);
    expect(toSelf).toEqual([mine]);
    expect(wrap.tags).toEqual([["p", peer]]);
    expect(copy.tags).toEqual([["p", me]]);
    expect(wrap.id).not.toBe(copy.id);
    const { message } = await unwrapGiftWrap(session.signer, copy);
    expect(message.id).toBe(getThread(me, peer)[0].id);
    expect(message.tags).toEqual([["p", peer]]);
  });

  it("never treats a rejected sender copy as a failed recipient delivery", async () => {
    const { session, publish } = await open([inbox([target]), inbox([mine], sender)]);
    publish.mockResolvedValueOnce([accepted(target)])
      .mockResolvedValueOnce([rejected(mine)]);
    const receipt = await sendDMWithReceipt(session, peer, "hello", { selfCopy: true });
    expect(receipt.relays).toEqual([{ url: target, status: "accepted" }]);
    expect(receipt.selfCopy).toEqual({
      status: "failed", code: "DM_NOT_ACCEPTED",
      relays: [{ url: mine, status: "rejected", reason: "blocked" }],
    });
    expect(getThread(me, peer)).toHaveLength(1);
  });

  it("reports a missing self inbox separately after recipient acceptance", async () => {
    const { session, publish } = await open([inbox([target])]);
    const { selfCopy } = await sendDMWithReceipt(session, peer, "hello", { selfCopy: true });
    expect(selfCopy).toMatchObject({ status: "failed", code: "DM_INBOX_MISSING" });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(getThread(me, peer)).toHaveLength(1);
  });

  it("rejects incompatible options before publishing", async () => {
    const { session, publish } = await open([inbox([target])]);
    const pq = { scheme: "pq" as const, recipientKemKey: "recipient" };
    await expect(sendDM(session, peer, "hi", { scheme: "nip04", pq })).rejects.toThrow();
    await expect(sendDM(session, peer, "hi", { selfCopy: true, pq })).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
  });

  it("does not claim a rejected inbox announcement was published", async () => {
    const { session, publish } = await open([]);
    publish.mockResolvedValueOnce([rejected(mine)]);
    await expect(publishInboxRelays(session.signer, session.relays, [mine], session.transport)).rejects.toMatchObject({ code: "DM_NOT_ACCEPTED" });
  });
});

describe("DM session ownership", () => {
  it("aborts pending discovery on logout without signing, publishing or disposing a borrowed hub", async () => {
    const { session, query, publish, dispose } = await open([]);
    const sign = vi.spyOn(session.signer, "signEvent");
    query.mockImplementationOnce(({ signal }) => new Promise((_, reject) => {
      signal!.addEventListener("abort", () => reject(signal!.reason), { once: true });
    }));
    const pending = sendDM(session, peer, "stop");
    closeDMSession(session);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await expect(sendDM(session, peer, "closed")).rejects.toMatchObject({ name: "AbortError" });
    expect(query).toHaveBeenCalledTimes(1);
    expect(sign).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
  });

  it("stops between async encryption and signing if the account changes", async () => {
    const { session, publish } = await open([inbox([target])]);
    const sign = vi.spyOn(session.signer, "signEvent");
    vi.spyOn(session.signer, "nip44Encrypt").mockImplementationOnce(async () => {
      closeDMSession(session);
      return "unused";
    });
    await expect(sendDM(session, peer, "stop")).rejects.toMatchObject({ name: "AbortError" });
    expect(sign).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("preserves a late acceptance but never repopulates a cleared thread or starts a self copy", async () => {
    const { session, publish, query } = await open([inbox([target]), inbox([mine], sender)]);
    publish.mockImplementationOnce(async () => {
      await clearDMSession(me);
      return [accepted(target)];
    });
    const receipt = await sendDMWithReceipt(session, peer, "bye", { selfCopy: true });
    expect(receipt.relays[0].status).toBe("accepted");
    expect(receipt.selfCopy).toMatchObject({ status: "failed" });
    expect(getThread(me, peer)).toEqual([]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("routes live and historical wraps to the same signed inbox and releases both live subscriptions", async () => {
    const { session, subscribe, query, dispose } = await open([inbox([mine], sender)]);
    const stop = subscribeInbox(session);
    await backfillInbox(session, { windows: 1 });
    const [legacy, wraps] = subscribe.mock.calls;
    expect(legacy[0].relays).toEqual(config.relays);
    expect(wraps[0].relays).toEqual([mine]);
    const history = query.mock.calls.map(([spec]) => spec).filter(spec => spec.filters[0].kinds?.[0] === 1059);
    expect(history).toHaveLength(1);
    expect(history[0].relays).toEqual([mine]);
    closeDMSession(session);
    stop();
    for (const handle of subscribe.mock.results) expect(handle.value.release).toHaveBeenCalledTimes(1);
    expect(dispose).not.toHaveBeenCalled();
  });

  it("uses the explicit incoming relay policy and suppresses live events after stop", async () => {
    const own = transport([]);
    const session = await initDMSession({ ...config, transport: own, discoverInboxRelays: false });
    const stop = subscribeInbox(session);
    await Promise.resolve();
    expect(own.query).not.toHaveBeenCalled();
    expect(own.subscribe.mock.calls[1][0].relays).toEqual(config.relays);
    stop();
    const decrypt = vi.spyOn(session.signer, "nip44Decrypt");
    own.subscribe.mock.calls[1][0].onEvent(inbox([], recipient, 1, 1059), config.relays[0]);
    expect(decrypt).not.toHaveBeenCalled();
  });

  it("cancels hydration and keeps persisted messages out of a signed-out cache", async () => {
    const controller = new AbortController();
    const storage = {
      load: async () => {
        controller.abort(new Error("signed out"));
        return { [peer]: [{ id: "old", fromPubkey: peer, partnerPubkey: peer, createdAt: 1,
          scheme: "nip17" as const, content: "old" }] };
      },
      save: vi.fn(),
    };
    await expect(initDMSession({ ...config, signal: controller.signal, storage })).rejects.toThrow("signed out");
    expect(getThread(me, peer)).toEqual([]);
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("allocates independent default hubs and closes only the session's own hub", async () => {
    const first = await initDMSession(config);
    const second = await initDMSession(config);
    expect(first.transport).not.toBe(second.transport);
    closeDMSession(first);
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(false);
    await clearDMSession(me);
    expect(second.signal.aborted).toBe(true);
  });
});
