"use client";

import { useEffect, useRef, useState } from "react";
import {
  Nip46Signer,
  type NostrConnectHandle,
  type NostrSigner,
} from "nostr-wot-sdk/signers";
import { generateSecretKey, nip19 } from "nostr-tools";
import QRCode from "qrcode";
import {
  localStorageSignerStorage,
  SIGNER_STORAGE_KEY_NIP46,
  type SignerStorage,
} from "../../signer-storage";
import { useSignerStorage } from "../../signer-storage-context";
import { Nip46ConnectionActions, type Nip46ConnectionOptions } from "./Nip46ConnectionActions";

type Persisted =
  | {
      kind: "bunker";
      uri: string;
      clientNsec: string;
    }
  | {
      kind: "nostrconnect";
      bunkerPubkey: string;
      relays: string[];
      clientNsec: string;
    };

async function readPersistedFrom(
  storage: SignerStorage,
): Promise<Persisted | null> {
  try {
    const raw = await storage.getItem(SIGNER_STORAGE_KEY_NIP46);
    return raw ? (JSON.parse(raw) as Persisted) : null;
  } catch {
    return null;
  }
}

async function writePersistedTo(
  storage: SignerStorage,
  p: Persisted,
): Promise<void> {
  try {
    await storage.setItem(SIGNER_STORAGE_KEY_NIP46, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

/** Public read helper. Defaults to plaintext localStorage. */
export async function readPersistedNip46(
  storage: SignerStorage = localStorageSignerStorage,
): Promise<{
  uri?: string;
  bunkerPubkey?: string;
  relays?: string[];
  clientNsec: string;
} | null> {
  return readPersistedFrom(storage);
}

/** Wipe the persisted NIP-46 record. */
export async function clearPersistedNip46(
  storage: SignerStorage = localStorageSignerStorage,
): Promise<void> {
  await storage.removeItem(SIGNER_STORAGE_KEY_NIP46);
}

// Default rendezvous relays for NIP-46 pairing. Two used to be enough but
// `relay.nsec.app` is frequently rate-limited; when both defaults are slow
// the QR pairing silently times out with no signal to the user. The
// extended set gives the bunker more fallback hops; consumers can still
// pass their own via `nostrConnectRelays` to override.
const DEFAULT_NOSTRCONNECT_RELAYS = [
  "wss://relay.nsec.app",
  "wss://relay.damus.io",
  "wss://relay.nostr.band",
  "wss://nos.lol",
  "wss://relay.primal.net",
];

/** Get-or-mint a stable client nsec across pairing attempts so the bunker
 *  remembers us. */
async function getOrMintClientNsec(
  storage: SignerStorage,
  defaultRelays: string[],
): Promise<string> {
  const existing = await readPersistedFrom(storage);
  if (existing?.clientNsec) return existing.clientNsec;
  const sk = generateSecretKey();
  const nsec = nip19.nsecEncode(sk);
  // Persist eagerly so a tab close mid-pairing doesn't lose the client identity.
  await writePersistedTo(storage, {
    kind: "nostrconnect",
    bunkerPubkey: "",
    relays: defaultRelays,
    clientNsec: nsec,
  });
  return nsec;
}

function nsecToBytes(nsec: string): Uint8Array {
  const decoded = nip19.decode(nsec);
  if (decoded.type !== "nsec") throw new Error("Invalid nsec");
  return decoded.data;
}

export interface Nip46MethodExtras {
  /** The bunker:// URI used to pair (paste mode), or a synthesized
   *  bunker URI built from the bunker pubkey + relays (QR mode). */
  bunkerUri?: string;
  /** The client-side nsec used during the nostrconnect handshake.
   *  Re-using this nsec lets the same client identity reconnect to
   *  the remote signer without re-authorizing. */
  clientNsec?: string;
}

export interface Nip46MethodProps {
  translate?: (source: string) => string;
  clearError?: () => void;
  retryQr?: number;
  onError: (msg: string) => void;
  onAttached: (
    signer: NostrSigner,
    pubkey: string,
    extras?: Nip46MethodExtras,
  ) => void | Promise<void>;
  onBack?: () => void;
  inline?: boolean;
  defaultMode?: "qr" | "paste";
  nostrConnectRelays?: string[];
  metadata?: { name?: string; url?: string; description?: string; image?: string };
  perms?: string;
  connectionOptions?: Nip46ConnectionOptions;
}

/** Build a synthetic `bunker://` URI from a bunker pubkey + relays so that
 *  callers (e.g. an app-side bridge) can re-connect later without needing
 *  the original QR handshake. Mirrors the format used by `tryRestoreNip46`. */
function synthesizeBunkerUri(bunkerPubkey: string, relays: string[]): string {
  return (
    `bunker://${bunkerPubkey}?` +
    relays.map((r) => `relay=${encodeURIComponent(r)}`).join("&")
  );
}

export function Nip46Method({
  translate: t = source => source,
  clearError,
  retryQr = 0,
  onError,
  onAttached,
  onBack,
  inline = false,
  defaultMode = "qr",
  nostrConnectRelays = DEFAULT_NOSTRCONNECT_RELAYS,
  metadata,
  perms,
  connectionOptions,
}: Nip46MethodProps) {
  const storage = useSignerStorage();
  const [stage, setStage] = useState<"button" | "form">(inline ? "form" : "button");
  const [mode, setMode] = useState<"qr" | "paste">(defaultMode);

  const [uri, setUri] = useState("");
  const [pasting, setPasting] = useState(false);

  const handleRef = useRef<NostrConnectHandle | null>(null);
  const attemptRef = useRef(0);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [qrUri, setQrUri] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [slowHint, setSlowHint] = useState(false);

  const [authChallenge, setAuthChallenge] = useState<string | null>(null);

  const startQr = async () => {
    const attempt = ++attemptRef.current;
    handleRef.current?.cancel();
    handleRef.current = null;
    const current = () => attemptRef.current === attempt;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    setWaiting(true);
    setFailed(false);
    setSlowHint(false);
    setAuthChallenge(null);
    try {
      const clientNsec = await getOrMintClientNsec(storage, nostrConnectRelays);
      // Effect cleanup can run while storage is pending (including StrictMode).
      // A stale setup must never create sockets, render a QR or finish login.
      if (!current()) return;
      const handle = Nip46Signer.startNostrConnect({
        relays: nostrConnectRelays,
        clientSecretKey: nsecToBytes(clientNsec),
        ...(metadata ? { metadata } : {}),
        ...(perms ? { perms } : {}),
        onAuthChallenge: (url) => { if (current()) setAuthChallenge(url); },
      });
      handleRef.current = handle;
      // Cancellation may reject ready while the QR renderer is still pending.
      void handle.ready.catch(() => {});
      // Keep modules on whole pixels with a four-module quiet zone.
      const qrWidth = (QRCode.create(handle.uri, { errorCorrectionLevel: "H" }).modules.size + 8) * 2;
      const svg = await QRCode.toString(handle.uri, { type: "svg", margin: 4, width: qrWidth, errorCorrectionLevel: "H" });
      if (!current()) return;
      setQrUri(handle.uri);
      setQrSvg(svg);
      slowTimer = setTimeout(() => { if (current()) setSlowHint(true); }, 10_000);
      const signer = await handle.ready;
      if (!current()) { await signer.close(); return; }
      const pubkey = await signer.getPublicKey();
      if (!current()) { await signer.close(); return; }
      const exportedClientNsec = signer.exportClientNsec();
      await writePersistedTo(storage, {
        kind: "nostrconnect",
        bunkerPubkey: signer.bunkerPubkey,
        relays: signer.relays,
        clientNsec: exportedClientNsec,
      });
      if (!current()) { await signer.close(); return; }
      // cancel() also closes an already paired signer. Once handed off, the
      // recipient owns its lifetime, even when it unmounts this QR panel.
      handleRef.current = null;
      await onAttached(signer, pubkey, {
        bunkerUri: synthesizeBunkerUri(signer.bunkerPubkey, signer.relays),
        clientNsec: exportedClientNsec,
      });
    } catch (err) {
      if (current()) {
        handleRef.current?.cancel();
        handleRef.current = null;
        setFailed(true);
        setAuthChallenge(null);
        setQrSvg(null);
        setQrUri(null);
        onError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      clearTimeout(slowTimer);
      if (current()) setWaiting(false);
    }
  };

  const cancelQr = () => {
    clearError?.();
    setPasting(false);
    attemptRef.current++;
    handleRef.current?.cancel();
    handleRef.current = null;
    setQrSvg(null);
    setQrUri(null);
    setWaiting(false);
    setSlowHint(false);
    setAuthChallenge(null);
  };

  useEffect(() => {
    if (stage === "form" && mode === "qr") {
      if (retryQr) cancelQr();
      void startQr();
    }
    return () => {
      attemptRef.current++;
      handleRef.current?.cancel();
      handleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, mode, retryQr]);

  const connectPaste = async () => {
    const trimmed = uri.trim();
    if (!trimmed.startsWith("bunker://")) {
      onError("Paste a bunker:// URI from your remote signer.");
      return;
    }
    setPasting(true);
    const attempt = ++attemptRef.current;
    const current = () => attemptRef.current === attempt;
    setAuthChallenge(null);
    try {
      const signer = await Nip46Signer.fromBunkerUri(trimmed, {
        onAuthChallenge: (url) => { if (current()) setAuthChallenge(url); },
      });
      if (!current()) { await signer.close(); return; }
      const clientNsec = signer.exportClientNsec();
      const pubkey = await signer.getPublicKey();
      if (!current()) { await signer.close(); return; }
      await writePersistedTo(storage, { kind: "bunker", uri: trimmed, clientNsec });
      if (!current()) { await signer.close(); return; }
      await onAttached(signer, pubkey, { bunkerUri: trimmed, clientNsec });
    } catch (err) {
      if (current()) onError(err instanceof Error ? err.message : String(err));
    } finally {
      if (current()) setPasting(false);
    }
  };

  if (stage === "button") {
    return (
      <button
        type="button"
        className="nui-method-button"
        onClick={() => setStage("form")}
      >
        <span className="nui-method-icon" aria-hidden>🔐</span>
        <span className="nui-method-text">
          <span className="nui-method-label">Remote signer (bunker)</span>
          <span className="nui-method-hint">NIP-46: Nostr WoT, Amber, or another NIP-46 signer</span>
        </span>
      </button>
    );
  }

  return (
    <div className="nui-nip46" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {onBack && (
        <button
          type="button"
          className="nui-back"
          onClick={() => {
            cancelQr();
            onBack();
          }}
        >
          ← Back
        </button>
      )}

      <div className="nui-tabs" role="tablist" aria-label={t("Remote signer connection method")} onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === "Home" ? "qr" : event.key === "End" ? "paste" : mode === "qr" ? "paste" : "qr";
        if (next !== mode) { cancelQr(); setMode(next); }
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next === "qr" ? 0 : 1]?.focus();
      }}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "qr"}
          tabIndex={mode === "qr" ? 0 : -1}
          className={`nui-tab ${mode === "qr" ? "nui-tab-active" : ""}`}
          onClick={() => {
            if (mode !== "qr") { cancelQr(); setMode("qr"); }
          }}
        >
          {t("Scan QR")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "paste"}
          tabIndex={mode === "paste" ? 0 : -1}
          className={`nui-tab ${mode === "paste" ? "nui-tab-active" : ""}`}
          onClick={() => {
            if (mode !== "paste") { cancelQr(); setMode("paste"); }
          }}
        >
          {connectionOptions?.labels?.pasteUri ?? "Paste URI"}
        </button>
      </div>

      {authChallenge && (
        <a
          href={authChallenge}
          target="_blank"
          rel="noreferrer noopener"
          className="nui-auth-banner"
        >
          <span style={{ fontWeight: 600 }}>{t("Action required")}</span>
          <span style={{ fontSize: 12, opacity: 0.85 }}>
            {t("Approve the request in your signer app, then this will continue automatically. Click to open ↗")}
          </span>
        </a>
      )}

      {mode === "qr" ? (
        <div className="nui-qr-wrap">
          {qrSvg ? (
            <>
              {qrUri && <Nip46ConnectionActions key={qrUri} uri={qrUri} qrSvg={qrSvg} onRetry={() => { cancelQr(); void startQr(); }} options={connectionOptions} />}
              <p className="nui-qr-hint">
                {connectionOptions?.labels?.signerHint ?? "Scan with Nostr WoT, Amber, or another NIP-46 signer."}
              </p>
              {slowHint && (
                <p className="nui-qr-slow-hint">
                  {t('Still waiting? Some signer apps default to "scan once" — try re-opening the scanner.')}
                </p>
              )}
            </>
          ) : failed && !waiting ? (
            <button type="button" className="nui-login-button" onClick={() => { cancelQr(); void startQr(); }}>
              {connectionOptions?.labels?.regenerate ?? "Regenerate connection code"}
            </button>
          ) : (
            <div style={{ textAlign: "center", color: "var(--nui-muted)" }}>
              <span className="nui-spinner" /> {t("Generating QR…")}
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label
            htmlFor="nui-bunker-uri"
            style={{ fontSize: 13, color: "var(--nui-muted)" }}
          >
            {t("Paste a bunker:// URI from your remote signer")}
          </label>
          <input
            id="nui-bunker-uri"
            type="password" autoComplete="off" spellCheck={false} autoCapitalize="none" autoCorrect="off"
            className="nui-input"
            value={uri}
            onChange={(e) => { clearError?.(); setUri(e.target.value); }}
            onKeyDown={e => { if (e.key === "Enter" && !pasting && uri.trim()) void connectPaste(); }}
            placeholder="bunker://abc...?relay=wss://..."
          />
          <button
            type="button"
            className="nui-login-button"
            onClick={connectPaste}
            disabled={pasting || !uri}
            style={{ width: "100%", justifyContent: "center" }}
          >
            {pasting ? (
              <>
                {t("Connecting")} <span className="nui-spinner" />
              </>
            ) : (
              t("Connect")
            )}
          </button>
        </div>
      )}
    </div>
  );
}

/** Helper for app-level silent-restore on mount. */
export async function tryRestoreNip46(
  storage: SignerStorage = localStorageSignerStorage,
): Promise<Nip46Signer | null> {
  const persisted = await readPersistedFrom(storage);
  if (!persisted) return null;
  try {
    const decoded = nip19.decode(persisted.clientNsec);
    if (decoded.type !== "nsec") return null;
    if (persisted.kind === "bunker" && persisted.uri) {
      return await Nip46Signer.fromBunkerUri(persisted.uri, {
        clientSecretKey: decoded.data,
      });
    }
    if (
      persisted.kind === "nostrconnect" &&
      persisted.bunkerPubkey &&
      persisted.relays &&
      persisted.relays.length > 0
    ) {
      const fakeBunkerUri =
        `bunker://${persisted.bunkerPubkey}?` +
        persisted.relays.map((r) => `relay=${encodeURIComponent(r)}`).join("&");
      return await Nip46Signer.fromBunkerUri(fakeBunkerUri, {
        clientSecretKey: decoded.data,
      });
    }
    return null;
  } catch {
    return null;
  }
}
