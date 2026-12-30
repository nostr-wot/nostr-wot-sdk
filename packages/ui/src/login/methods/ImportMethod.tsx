"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import { noSignerStorage, SIGNER_STORAGE_KEY_NSEC } from "../../signer-storage";
import { useSignerStorage } from "../../signer-storage-context";
import { extractSecretKey } from "../key-file";

export interface ImportMethodExtras {
  /** The imported nsec (bech32). When the user pasted hex, this is the
   *  bech32 encoding of those bytes. */
  nsec: string;
}

export function ImportMethod({
  showRememberToggle = true,
  onError,
  onAttached,
  onBack,
  allowKeyFile = true,
  guide,
  clearError,
}: {
  showRememberToggle?: boolean;
  guide?: { fileIcon: ReactNode; translate: (source: string) => string };
  clearError?: () => void;
  onError: (msg: string) => void;
  onAttached: (
    signer: NostrSigner,
    pubkey: string,
    extras?: ImportMethodExtras,
  ) => void | Promise<void>;
  onBack: () => void;
  /** Offer "Upload key file" next to the field: a .txt holding the nsec, such as the
   *  one `GenerateMethod` downloads. Default true. */
  allowKeyFile?: boolean;
}) {
  const storage = useSignerStorage();
  const [value, setValue] = useState("");
  const canRemember = showRememberToggle && storage !== noSignerStorage;
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const t = guide?.translate ?? ((source: string) => source);

  const submit = async (raw: string = value) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const key = extractSecretKey(trimmed);
      if (!key) throw new Error("Paste an nsec1… or a 64-char hex private key.");
      const { secretKey, nsec } = key;
      const { PrivateKeySigner } = await import("@nostr-wot/identity/signing");
      if (!mounted.current) return;
      const signer = new PrivateKeySigner(secretKey);
      if (canRemember && remember) {
        try {
          await storage.setItem(SIGNER_STORAGE_KEY_NSEC, nsec);
        } catch {
          /* ignore */
        }
      }
      const pubkey = await signer.getPublicKey();
      if (mounted.current) await onAttached(signer, pubkey, { nsec });
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nui-import" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!guide && <button type="button" className="nui-back" onClick={onBack}>
        ← Back
      </button>}

      <p className="nui-warning">
        {t("⚠️ Pasting your private key into a web page is risky. Prefer a browser extension (NIP-07) or a remote signer (NIP-46) when possible.")}
      </p>

      {allowKeyFile && (
        <>
          <button
            type="button"
            className="nui-method-button nui-key-file-button"
            onClick={() => fileInput.current?.click()}
            disabled={busy}
          >
            <span className="nui-method-icon" aria-hidden>{guide?.fileIcon ?? "📄"}</span>
            <span className="nui-method-text">
              <span className="nui-method-label">{t("Upload key file")}</span>
              <span className="nui-method-hint">{t("The .txt you saved when you created the account")}</span>
            </span>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".txt,text/plain"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 64 * 1024) { onError("That file is too big to be a key file."); return; }
              clearError?.();
              setBusy(true);
              void file.text().then((text) => {
                if (!mounted.current) return;
                if (!extractSecretKey(text)) { setBusy(false); onError("No private key (nsec) found in that file."); return; }
                void submit(text);
              }, () => { if (mounted.current) { setBusy(false); onError("Couldn't read that file."); } });
            }}
          />
          <div className="nui-divider">{t("or")}</div>
        </>
      )}

      <input
        className="nui-input"
        type="password"
        autoFocus={!guide}
        autoComplete="off" spellCheck={false} autoCapitalize="none" autoCorrect="off"
        aria-label={t("Paste private key")}
        placeholder={t("nsec1… or 64-char hex")}
        value={value}
        onChange={(e) => { clearError?.(); setValue(e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !busy) void submit(); }}
      />

      {canRemember && <label
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          fontSize: 13,
          color: "var(--nui-muted)",
        }}
      >
        <input
          type="checkbox"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
        />
        Remember on this device
      </label>}

      <button
        type="button"
        className="nui-login-button"
        onClick={() => void submit()}
        disabled={busy || !value.trim()}
        style={{ width: "100%", justifyContent: "center" }}
      >
        {busy ? <>{t("Signing in")} <span className="nui-spinner" /></> : t("Sign in")}
      </button>
    </div>
  );
}
