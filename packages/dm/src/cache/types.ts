import type { Event as NostrEvent } from "nostr-tools";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import type { PqSealOptions } from "../index";
import type { DMTransport } from "../delivery";

export type DMMessage = {
  /** Source event id (kind 4 for NIP-04, kind 14 inner for NIP-17). */
  id: string;
  /** "self" or partner pubkey — who sent this message. */
  fromPubkey: string;
  /** Always the partner. For self-sent messages this is the recipient. */
  partnerPubkey: string;
  /** Decrypted plaintext. */
  content: string;
  /** Unix seconds. For NIP-17, the inner event's created_at (NOT the
   *  randomized wrap timestamp). */
  createdAt: number;
  /** Standard the message was carried over. */
  scheme: "nip04" | "nip17";
  /** The original on-the-wire event (for re-decrypt / debugging). Not
   *  persisted by default — strip before serialising to avoid leaking
   *  metadata. */
  raw?: NostrEvent;
};

export type DMConversation = {
  partnerPubkey: string;
  /** Most recent message timestamp (Unix sec). 0 if no messages yet. */
  lastMessageAt: number;
  /** Quick-render preview — first 80 chars of the most recent message. */
  preview: string;
  /** Total messages cached locally for this partner. */
  messageCount: number;
};

export interface DMSession {
  /** The logged-in user's hex pubkey. */
  myPubkey: string;
  /** Signer used for outbound encryption + inbound decryption. */
  signer: NostrSigner;
  /** NIP-17 discovery and legacy NIP-04 relays. Never a fallback for gift-wrap publication. */
  relays: string[];
  /** Optional persistence backend; in-memory only if absent. */
  storage?: DMStorage;
  /** Auto-discover the user's incoming relays (kind 10050). Sends always use signed inboxes. */
  discoverInboxRelays?: boolean;
  /** Bound when this session is created. The caller owns any injected transport. */
  readonly transport: DMTransport;
  readonly signal: AbortSignal;
  close(): void;
}

/**
 * Optional persistence layer. The default in-memory cache lives only
 * for the page lifetime; provide your own to persist across reloads.
 *
 * Privacy note: persisted plaintext sits unencrypted at rest unless
 * your impl encrypts. For sensitive use, layer NIP-44 derived KEK
 * encryption around the JSON before writing.
 */
export interface DMStorage {
  load(myPubkey: string): Promise<Record<string, DMMessage[]>>;
  save(myPubkey: string, conversations: Record<string, DMMessage[]>): Promise<void>;
}

export type SendDMOptions = {
  /** "nip17" (default) for sealed messages, "nip04" for legacy. */
  scheme?: "nip04" | "nip17";
  /**
   * Seal with a post-quantum envelope instead of plain NIP-44 (nip17 scheme only —
   * nip04 has no post-quantum path and rejects this option). Threaded straight
   * through to `sealAndGiftWrap`'s `pq` option, and from there to
   * `session.signer.nip44Encrypt` — `sendDM` never touches key material.
   *
   * The caller supplies the recipient's ML-KEM-1024 public key (base64), normally
   * read from their `kind:10203` attestation. `sendDM` does not fetch attestations
   * itself; that stays with the application, which has already decided the peer
   * supports post-quantum before setting this. The signer must support it
   * (`PrivateKeySigner` and a post-quantum-aware `Nip07Signer` extension do;
   * `Nip46Signer` currently does not — see its class doc).
   */
  pq?: PqSealOptions;
  /** Opt in to a separately sealed sender copy. With pq, supply the sender’s own KEM key. */
  selfCopy?: boolean | { pq: PqSealOptions };
};
