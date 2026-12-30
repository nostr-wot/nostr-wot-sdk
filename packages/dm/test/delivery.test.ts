import { afterEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, type Event, type Filter, type SimplePool } from "nostr-tools";
import { resetPool, setPool } from "nostr-wot-sdk/data";
import { PrivateKeySigner } from "nostr-wot-sdk/signers";
import { unwrapGiftWrap } from "../src";
import {
  _resetSession, fetchInboxRelays, getThread, publishInboxRelays, sendDM, sendDMWithReceipt,
} from "../src/cache";

const sender = generateSecretKey();
const recipient = generateSecretKey();
const me = getPublicKey(sender);
const peer = getPublicKey(recipient);
const session = { myPubkey: me, signer: new PrivateKeySigner(sender), relays: ["wss://discovery.invalid"] };
const target = "wss://inbox.invalid";
const mine = "wss://own.invalid";

function inbox(relays: string[], key = recipient, created_at = 1, kind = 10050) {
  return finalizeEvent({
    kind, created_at, tags: relays.map(url => ["relay", url]), content: "",
  }, key);
}

function transport(events: Event[]) {
  const querySync = vi.fn(async (_relays: string[], _filter: Filter) => events);
  const publish = vi.fn((relays: string[], _event: Event) => relays.map(() => Promise.resolve("")));
  setPool({ querySync, publish } as unknown as SimplePool);
  return { querySync, publish };
}

afterEach(() => {
  resetPool();
  _resetSession(me);
  vi.restoreAllMocks();
});

describe("DM relay delivery", () => {
  it("only targets valid relay tags from the newest signed inbox for this recipient", async () => {
    const otherKind = inbox(["wss://write.invalid"], recipient, 5, 10002);
    const forged = { ...JSON.parse(JSON.stringify(inbox([mine], recipient, 7))), sig: "0".repeat(128) };
    const { querySync, publish } = transport([
      inbox(["wss://old.invalid"]), inbox([mine], sender, 4), otherKind, forged,
      inbox([target, target, "https://bad.invalid", "wss://127.0.0.1"], recipient, 3),
    ]);
    const wrap = await sendDM({ ...session, discoverInboxRelays: false }, peer, "hello");
    expect(querySync).toHaveBeenCalledWith(session.relays, { authors: [peer], kinds: [10050], limit: 1 }, expect.anything());
    expect(publish).toHaveBeenCalledExactlyOnceWith([target], wrap);
    const { message } = await unwrapGiftWrap(new PrivateKeySigner(recipient), wrap);
    expect(getThread(me, peer)).toMatchObject([{ id: message.id, createdAt: message.created_at }]);
  });

  it("stops before signing when there is no inbox or a newer list has revoked all relays", async () => {
    const { publish } = transport([inbox([target]), inbox([], recipient, 2)]);
    const sign = vi.spyOn(session.signer, "signEvent");
    expect(await fetchInboxRelays(peer, session.relays)).toEqual([]);
    await expect(sendDM(session, peer, "blocked")).rejects.toMatchObject({ code: "DM_INBOX_MISSING" });
    expect(sign).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(getThread(me, peer)).toEqual([]);
  });

  it("never falls back to session relays after discovery fails", async () => {
    const { querySync, publish } = transport([]);
    querySync.mockRejectedValueOnce(new Error("offline"));
    await expect(sendDM(session, peer, "blocked")).rejects.toMatchObject({ code: "DM_DISCOVERY_FAILED" });
    expect(publish).not.toHaveBeenCalled();
  });

  it("does not cache on rejection, missing acknowledgement or a resolved connection failure", async () => {
    const { publish } = transport([inbox([target, mine])]);
    publish.mockReturnValueOnce([Promise.reject(new Error("blocked")), Promise.resolve("connection failure: offline")]);
    await expect(sendDM(session, peer, "hello", { selfCopy: true })).rejects.toMatchObject({
      code: "DM_NOT_ACCEPTED",
      relays: [{ url: target, status: "rejected" }, { url: mine, status: "unreachable" }],
    });
    expect(publish).toHaveBeenCalledTimes(1);
    publish.mockReturnValueOnce([]);
    await expect(sendDM(session, peer, "hello")).rejects.toMatchObject({ code: "DM_NOT_ACCEPTED" });
    expect(getThread(me, peer)).toEqual([]);
  });

  it("keeps both discovery and publication on the pool selected before discovery", async () => {
    const original = transport([inbox([target])]);
    const send = sendDM(session, peer, "hello");
    const replacement = transport([inbox([mine])]);
    await send;
    expect(original.publish).toHaveBeenCalledExactlyOnceWith([target], expect.anything());
    expect(replacement.publish).not.toHaveBeenCalled();
  });

  it("ignores nonstandard r tags and breaks equal timestamps using the lowest ID", async () => {
    const first = inbox([target]);
    const second = inbox([mine]);
    const records = [first, second].sort((a, b) => b.id.localeCompare(a.id));
    transport(records);
    expect(await fetchInboxRelays(peer, session.relays)).toEqual([records[1].tags[0][1]]);
    const legacyTag = finalizeEvent({ kind: 10050, content: "", tags: [["r", target]], created_at: 2 }, recipient);
    transport([first, legacyTag]);
    expect(await fetchInboxRelays(peer, session.relays)).toEqual([]);
  });

  it("reports partial acceptance and waits for an acknowledgement before updating the thread", async () => {
    const { publish } = transport([inbox([target, mine])]);
    let confirm!: (value: string) => void;
    let start!: () => void;
    const ready = new Promise<void>(resolve => { start = resolve; });
    publish.mockImplementationOnce(() => {
      start();
      return [new Promise<string>(resolve => { confirm = resolve; }), Promise.reject("blocked")];
    });
    const send = sendDMWithReceipt(session, peer, "hello");
    await ready;
    expect(getThread(me, peer)).toEqual([]);
    confirm("ok");
    expect((await send).relays).toEqual([
      { url: target, status: "accepted" }, { url: mine, status: "rejected", reason: "blocked" },
    ]);
    expect(getThread(me, peer)).toHaveLength(1);
  });

  it("separates a requested sender copy and preserves the rumor ID", async () => {
    const { publish } = transport([inbox([target]), inbox([mine], sender)]);
    const receipt = await sendDMWithReceipt(session, peer, "hello", { selfCopy: true });
    expect(receipt.selfCopy?.status).toBe("accepted");
    const [[toPeer, wrap], [toSelf, copy]] = publish.mock.calls;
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
    const { publish } = transport([inbox([target]), inbox([mine], sender)]);
    publish.mockImplementationOnce(() => [Promise.resolve("")])
      .mockImplementationOnce(() => [Promise.reject(new Error("blocked"))]);
    const receipt = await sendDMWithReceipt(session, peer, "hello", { selfCopy: true });
    expect(receipt.relays).toEqual([{ url: target, status: "accepted" }]);
    expect(receipt.selfCopy).toEqual({
      status: "failed", code: "DM_NOT_ACCEPTED",
      relays: [{ url: mine, status: "rejected", reason: "blocked" }],
    });
    expect(getThread(me, peer)).toHaveLength(1);
  });

  it("reports a missing self inbox separately after recipient acceptance", async () => {
    const { publish } = transport([inbox([target])]);
    const { selfCopy } = await sendDMWithReceipt(session, peer, "hello", { selfCopy: true });
    expect(selfCopy).toMatchObject({ status: "failed", code: "DM_INBOX_MISSING" });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(getThread(me, peer)).toHaveLength(1);
  });

  it("rejects incompatible options before publishing", async () => {
    const { publish } = transport([inbox([target])]);
    const pq = { scheme: "pq" as const, recipientKemKey: "recipient" };
    await expect(sendDM(session, peer, "hi", { scheme: "nip04", pq })).rejects.toThrow();
    await expect(sendDM(session, peer, "hi", { selfCopy: true, pq })).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
  });

  it("does not claim a rejected inbox announcement was published", async () => {
    const { publish } = transport([]);
    publish.mockImplementationOnce(() => [Promise.reject("blocked")]);
    await expect(publishInboxRelays(session.signer, session.relays, [mine])).rejects.toMatchObject({ code: "DM_NOT_ACCEPTED" });
  });
});
