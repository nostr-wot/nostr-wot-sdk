"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  Nip07Signer,
  isNip07Available,
  type NostrSigner,
} from "nostr-wot-sdk/signers";

export interface Nip07MethodExtras {
  // Reserved for parity with other methods. NIP-07 has no extra material.
}

export function Nip07Method({
  onError,
  onAttached,
  icon,
  copy,
}: {
  copy?: { label: string; hint: string };
  onError: (msg: string) => void;
  onAttached: (
    signer: NostrSigner,
    pubkey: string,
    extras?: Nip07MethodExtras,
  ) => void | Promise<void>;
  /** Custom icon node rendered inside `nui-method-icon`. Defaults to a plug emoji. */
  icon?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  const click = async () => {
    if (!isNip07Available()) {
      onError(
        "No NIP-07 extension detected. Install the Nostr WoT extension (nostr-wot.com/download), Alby, nos2x or another Nostr signer and reload.",
      );
      return;
    }
    setBusy(true);
    try {
      const signer = new Nip07Signer();
      const pubkey = await signer.getPublicKey();
      if (button.current) await onAttached(signer, pubkey);
    } catch (err) {
      if (button.current) onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      ref={button}
      type="button"
      className="nui-method-button"
      onClick={click}
      data-busy={busy}
      disabled={busy}
    >
      <span className="nui-method-icon" aria-hidden>{icon ?? "🔌"}</span>
      <span className="nui-method-text">
        <span className="nui-method-label">
          {copy?.label ?? "Browser extension"}
          {busy && <span className="nui-spinner" style={{ marginLeft: 8 }} />}
        </span>
        <span className="nui-method-hint">{copy?.hint ?? "NIP-07: Nostr WoT, Alby, nos2x"}</span>
      </span>
    </button>
  );
}
