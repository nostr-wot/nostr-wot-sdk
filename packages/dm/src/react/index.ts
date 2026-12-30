"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  initDMSession,
  subscribeInbox,
  sendDMWithReceipt,
  type DMSendReceipt,
  type DMTransport,
  _sessionState,
  getUnreadCount,
  getUnreadCounts,
  subscribeReadCursors,
  type DMConversation,
  type DMMessage,
  type DMSession,
} from "../cache";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import { useSigner as useSessionSigner } from "nostr-wot-sdk/react";
import type { DMStorage, SendDMOptions } from "../cache/types";

import { readCursorSnapshot } from "../cache/read-cursors";

const emptyMessages: DMMessage[] = [];
const emptyConversations: DMConversation[] = [];
const emptyCounts: Record<string, number> = {};

export interface UseDMSessionArgs {
  /** Override the session signer. If omitted, reads from `<NostrProvider>`. */
  signer?: NostrSigner | null;
  relays: string[];
  /** A stable, caller-owned relay transport. */
  transport?: DMTransport;
  /** The storage adapter is captured when the signer or relay configuration changes. */
  storage?: DMStorage;
  discoverInboxRelays?: boolean;
}

/**
 * Bootstrap a DM session for the active signer. Returns the session
 * handle (or null while initializing) plus a `sendDM` callback bound to
 * this session. Auto-subscribes to the inbox on mount, tears down on
 * unmount.
 */
export function useDMSession(args: UseDMSessionArgs): {
  session: DMSession | null;
  error: Error | null;
  sendDM: (partner: string, content: string, opts?: SendDMOptions) => Promise<void>;
  sendDMWithReceipt: (partner: string, content: string, opts?: SendDMOptions) => Promise<DMSendReceipt>;
} {
  const ctxSigner = useSessionSigner() as NostrSigner | null;
  const signer = args.signer === undefined ? ctxSigner : args.signer;
  const [active, setSession] = useState<DMSession | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const relayKey = JSON.stringify(args.relays);
  const session = active && !active.signal.aborted && active.signer === signer &&
    active.discoverInboxRelays === args.discoverInboxRelays &&
    (!args.transport || args.transport === active.transport) &&
    JSON.stringify(active.relays) === relayKey ? active : null;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setSession(null);
    setError(null);
    if (!signer) return;
    void (async () => {
      try {
        const myPubkey = await signer.getPublicKey();
        const built = await initDMSession({
          myPubkey, signer, relays: args.relays, transport: args.transport,
          storage: args.storage, discoverInboxRelays: args.discoverInboxRelays, signal,
        });
        signal.throwIfAborted();
        subscribeInbox(built);
        setSession(built);
      } catch (cause) {
        if (signal.aborted) return;
        controller.abort();
        setError(cause instanceof Error ? cause : new Error(String(cause)));
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signer, relayKey, args.transport, args.discoverInboxRelays]);

  const actions = useMemo(() => {
    const send = async (partner: string, content: string, opts?: SendDMOptions) => {
      if (!session) throw new Error("DM session not yet initialized");
      return sendDMWithReceipt(session, partner, content, opts);
    };
    return {
      sendDMWithReceipt: send,
      sendDM: async (partner: string, content: string, opts?: SendDMOptions) => {
        await send(partner, content, opts);
      },
    };
  }, [session]);

  return { session, error, ...actions };
}

/**
 * Subscribe to the message list for one partner. Re-renders whenever a
 * new message lands in that thread.
 */
export function useThread(myPubkey: string | null, partnerPubkey: string | null): DMMessage[] {
  const state = myPubkey ? _sessionState(myPubkey) : null;
  return useSyncExternalStore(
    (cb) => {
      if (!state || !partnerPubkey) return () => {};
      return state.messages.subscribe(partnerPubkey, () => cb());
    },
    () => {
      if (!state || !partnerPubkey) return emptyMessages;
      return state.messages.get(partnerPubkey).value ?? emptyMessages;
    },
    () => emptyMessages,
  );
}

/**
 * Subscribe to the conversation list (one entry per distinct partner,
 * sorted by lastMessageAt desc).
 */
export function useConversations(myPubkey: string | null): DMConversation[] {
  const state = myPubkey ? _sessionState(myPubkey) : null;
  return useSyncExternalStore(
    (cb) => {
      if (!state) return () => {};
      return state.conversations.subscribe(state.myPubkey, () => cb());
    },
    () => {
      if (!state) return emptyConversations;
      return state.conversations.get(state.myPubkey).value ?? emptyConversations;
    },
    () => emptyConversations,
  );
}

/**
 * Subscribe to the unread count for a single partner. Re-renders when
 * either a new message lands or the read cursor advances.
 */
export function useUnreadCount(
  myPubkey: string | null,
  partnerPubkey: string | null,
): number {
  const state = myPubkey ? _sessionState(myPubkey) : null;
  return useSyncExternalStore(
    (cb) => {
      if (!myPubkey || !partnerPubkey || !state) return () => {};
      const offCursors = subscribeReadCursors(myPubkey, cb);
      const offMessages = state.messages.subscribe(partnerPubkey, () => cb());
      return () => {
        offCursors();
        offMessages();
      };
    },
    () =>
      myPubkey && partnerPubkey ? getUnreadCount(myPubkey, partnerPubkey) : 0,
    () => 0,
  );
}

/**
 * Subscribe to all unread counts for `myPubkey`. Returns an object keyed
 * by partner pubkey → count. Updates on cursor changes or new messages
 * for any partner.
 */
export function useUnreadCounts(
  myPubkey: string | null,
): Record<string, number> {
  const conversations = useConversations(myPubkey);
  const cursors = useReadCursors(myPubkey);
  return useMemo(() => myPubkey ? getUnreadCounts(myPubkey) : emptyCounts, [myPubkey, conversations, cursors]);
}

/**
 * Subscribe to the raw read-cursor map for `myPubkey`. Updates on every
 * `setReadCursor` / `markRead` call.
 */
export function useReadCursors(
  myPubkey: string | null,
): Record<string, number> {
  return useSyncExternalStore(
    (cb) => {
      if (!myPubkey) return () => {};
      return subscribeReadCursors(myPubkey, cb);
    },
    () => (myPubkey ? readCursorSnapshot(myPubkey) : emptyCounts),
    () => emptyCounts,
  );
}
