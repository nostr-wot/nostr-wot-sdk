"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
} from "nostr-tools";
import type { NostrSigner } from "nostr-wot-sdk/signers";
import { getPool } from "nostr-wot-sdk/data";
import {
  noSignerStorage,
  SIGNER_STORAGE_KEY_NSEC,
  type SignerStorage,
} from "../../signer-storage";
import { useSignerStorage } from "../../signer-storage-context";
import { downloadKeyFile } from "../key-file";

export interface GenerateMethodExtras {
  /** The freshly generated nsec (bech32). */
  nsec: string;
}

export interface GenerateMethodProps {
  /** Trusted host UI, in place of the built-in backup and profile forms. Never persist or log nsec.
   * The host owns profile publication. The SDK still enforces download and acknowledgement. */
  renderSetup?: (controls: {
    nsec: string;
    downloaded: boolean;
    download: () => void;
    acknowledged: boolean;
    acknowledge: (checked: boolean) => void;
    back: () => void;
    finish: () => Promise<void>;
  }) => ReactNode;
  showRememberToggle?: boolean;
  onError: (msg: string) => void;
  onAttached: (
    signer: NostrSigner,
    pubkey: string,
    extras?: GenerateMethodExtras,
  ) => void | Promise<void>;
  onBack: () => void;
  /** When true, asks for name/about/picture and publishes a kind-0 after the user backs up their key. */
  profileSetup?: boolean;
  /** Relays to publish the profile to. Defaults to a small built-in set. */
  profileRelays?: string[];
  /** When true, the key file (a .txt with the nsec, which `ImportMethod` reads back) is the
   *  step's main action and Continue stays off until it has been downloaded. Default false. */
  requireKeyDownload?: boolean;
  /** Names the key file `<prefix>-<npub>.txt` (an app's name, say). Default `nostr-key-<npub start>.txt`. */
  keyFilePrefix?: string;
}

const DEFAULT_PROFILE_RELAYS = [
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.nostr.band",
  "wss://purplepag.es",
];

export function GenerateMethod({
  renderSetup,
  showRememberToggle = true,
  onError,
  onAttached,
  onBack,
  profileSetup = false,
  profileRelays = DEFAULT_PROFILE_RELAYS,
  requireKeyDownload = false,
  keyFilePrefix,
}: GenerateMethodProps) {
  const storage = useSignerStorage();
  const [acknowledged, setAcknowledged] = useState(false);
  const canRemember = showRememberToggle && storage !== noSignerStorage;
  const [downloaded, setDownloaded] = useState(false);
  const [remember, setRemember] = useState(false);
  const [step, setStep] = useState<"backup" | "profile">("backup");
  const [publishing, setPublishing] = useState(false);

  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [picture, setPicture] = useState("");

  const generated = useMemo(() => {
    const sk = generateSecretKey();
    const pk = getPublicKey(sk);
    const nsec = nip19.nsecEncode(sk);
    const npub = nip19.npubEncode(pk);
    return { sk, pk, nsec, npub };
  }, []);

  const copy = (val: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(val);
    }
  };

  const download = () => {
    downloadKeyFile(generated.nsec, generated.npub, keyFilePrefix);
    if (requireKeyDownload) setAcknowledged(false);
    setDownloaded(true);
  };
  const acknowledge = (checked: boolean) => {
    setAcknowledged(checked && (!requireKeyDownload || downloaded));
  };

  const attach = async () => {
    const { PrivateKeySigner } = await import("@nostr-wot/identity/signing");
    if (canRemember && remember) {
      try {
        await storage.setItem(SIGNER_STORAGE_KEY_NSEC, generated.nsec);
      } catch {
        /* ignore quota */
      }
    }
    const signer = new PrivateKeySigner(generated.sk);
    await onAttached(signer, generated.pk, { nsec: generated.nsec });
  };

  const continueToNext = async () => {
    try {
      if (profileSetup) {
        setStep("profile");
        return;
      }
      await attach();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const submitProfile = async (skipped: boolean) => {
    setPublishing(true);
    try {
      if (!skipped) {
        const content: Record<string, string> = {};
        if (name.trim()) {
          content.name = name.trim();
          content.display_name = name.trim();
        }
        if (about.trim()) content.about = about.trim();
        if (picture.trim()) content.picture = picture.trim();
        if (Object.keys(content).length > 0) {
          const event = finalizeEvent(
            {
              kind: 0,
              created_at: Math.floor(Date.now() / 1000),
              tags: [],
              content: JSON.stringify(content),
            },
            generated.sk,
          );
          try {
            const pool = getPool();
            await Promise.allSettled(pool.publish(profileRelays, event));
          } catch {
            /* relay publish failures are non-fatal — the user is still logged in */
          }
        }
      }
      await attach();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishing(false);
    }
  };

  if (renderSetup) {
    return renderSetup({
      nsec: generated.nsec, downloaded, download, acknowledged, acknowledge, back: onBack,
      finish: async () => {
        if (acknowledged && (!requireKeyDownload || downloaded)) await attach();
      },
    });
  }

  if (step === "profile") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          Set up your profile
        </h3>
        <p style={{ margin: 0, fontSize: 13, color: "var(--nui-muted)" }}>
          Optional. You can fill these in later from any Nostr client.
        </p>

        <div className="nui-profile-fields">
          <span className="nui-profile-field-label">Display name</span>
          <input
            className="nui-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Satoshi"
            autoFocus
          />
        </div>

        <div className="nui-profile-fields">
          <span className="nui-profile-field-label">About</span>
          <input
            className="nui-input"
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            placeholder="Builder, chef, occasional cyclist."
          />
        </div>

        <div className="nui-profile-fields">
          <span className="nui-profile-field-label">Picture URL</span>
          <input
            className="nui-input"
            value={picture}
            onChange={(e) => setPicture(e.target.value)}
            placeholder="https://example.com/avatar.jpg"
            type="url"
          />
        </div>

        <button
          type="button"
          className="nui-login-button"
          onClick={() => void submitProfile(false)}
          disabled={publishing}
          style={{ width: "100%", justifyContent: "center" }}
        >
          {publishing ? (
            <>
              Publishing <span className="nui-spinner" />
            </>
          ) : (
            "Save profile and continue"
          )}
        </button>
        <button
          type="button"
          className="nui-profile-skip"
          onClick={() => void submitProfile(true)}
          disabled={publishing}
        >
          Skip for now
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" className="nui-back" onClick={onBack}>
        ← Back
      </button>

      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Your new key</h3>
      <p style={{ margin: 0, fontSize: 13, color: "var(--nui-muted)" }}>
        Back this up <strong>before</strong> you continue. Lose it and your
        identity is gone — there's no recovery.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 12, color: "var(--nui-muted)", fontWeight: 500 }}>
          Public key (npub)
        </span>
        <div className="nui-key-display">{generated.npub}</div>
        <button
          type="button"
          className="nui-back"
          style={{ alignSelf: "flex-end" }}
          onClick={() => copy(generated.npub)}
        >
          Copy npub
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 12, color: "var(--nui-muted)", fontWeight: 500 }}>
          Private key (nsec) — keep secret
        </span>
        <div className="nui-key-display">{generated.nsec}</div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="nui-back" onClick={() => copy(generated.nsec)}>
            Copy nsec
          </button>
          {!requireKeyDownload && (
            <button type="button" className="nui-back" onClick={download}>
              Download .txt
            </button>
          )}
        </div>
      </div>

      {requireKeyDownload && (
        <button
          type="button"
          className="nui-login-button nui-key-download"
          data-done={downloaded}
          onClick={download}
          style={{ width: "100%", justifyContent: "center" }}
        >
          {downloaded ? "Download again" : "⬇ Download your key file"}
        </button>
      )}
      {requireKeyDownload && !downloaded && (
        <p className="nui-key-download-hint" style={{ margin: 0, fontSize: 13, color: "var(--nui-muted)" }}>
          Download the file to continue. Keep it private and check where it was saved.
        </p>
      )}

      <label className="nui-warning" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <input
          type="checkbox"
          checked={acknowledged}
          disabled={requireKeyDownload && !downloaded}
          onChange={(e) => acknowledge(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span>
          I have backed up my nsec. I understand that losing it means losing
          access to this account permanently.
        </span>
      </label>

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
        onClick={continueToNext}
        disabled={!acknowledged || (requireKeyDownload && !downloaded)}
        style={{ width: "100%", justifyContent: "center" }}
      >
        Continue
      </button>
    </div>
  );
}

/** Read a remembered nsec from storage; returns a signer or null. */
export async function tryRestoreGeneratedOrImported(
  storage: SignerStorage = noSignerStorage,
): Promise<NostrSigner | null> {
  try {
    const nsec = await storage.getItem(SIGNER_STORAGE_KEY_NSEC);
    if (!nsec) return null;
    const decoded = nip19.decode(nsec);
    if (decoded.type !== "nsec") return null;
    const { PrivateKeySigner } = await import("@nostr-wot/identity/signing");
    return new PrivateKeySigner(decoded.data);
  } catch {
    return null;
  }
}

export async function clearPersistedNsec(
  storage: SignerStorage = noSignerStorage,
): Promise<void> {
  await storage.removeItem(SIGNER_STORAGE_KEY_NSEC);
}
