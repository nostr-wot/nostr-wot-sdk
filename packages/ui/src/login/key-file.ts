import { getPublicKey, nip19 } from "nostr-tools";

/**
 * The backup file a new account downloads (`GenerateMethod`) and that
 * `ImportMethod` reads back: plain text, the nsec on its own line, so it
 * also works pasted whole into the key field.
 */
export function keyFileText(nsec: string, npub: string): string {
  return `Nostr private key (nsec)\n\n${nsec}\n\nPublic key (npub)\n\n${npub}\n\nKEEP THIS FILE PRIVATE. Anyone with the nsec can use your account.\nTo log in again, upload this file or paste the nsec.\n`;
}

/** `nostr-key-npub1abcdefg.txt`; with a `prefix` (the app's name), `<prefix>-<whole npub>.txt`. */
export function keyFileName(npub: string, prefix?: string): string {
  return prefix ? `${prefix}-${npub}.txt` : `nostr-key-${npub.slice(0, 12)}.txt`;
}

/** Saves the key file through a temporary link. */
export function downloadKeyFile(nsec: string, npub: string, prefix?: string): void {
  const blob = new Blob([keyFileText(nsec, npub)], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = keyFileName(npub, prefix);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const NSEC = /^nsec1[02-9ac-hj-np-z]{58}$/i;
const HEX = /^[0-9a-f]{64}$/i;

/** Accept one nsec or a bare hex secret. Never pick an arbitrary key from a multi-account file. */
export function extractSecretKey(text: string): { secretKey: Uint8Array; nsec: string } | null {
  const trimmed = text.trim();
  const lines = trimmed.split(/\r?\n/).map(line => line.trim());
  const candidates = lines.filter(line => /^nsec1/i.test(line) || HEX.test(line));
  if (candidates.length !== 1) return null;
  const [key] = candidates;
  try {
    let secretKey: Uint8Array;
    if (HEX.test(trimmed)) {
      secretKey = Uint8Array.from(trimmed.match(/../g)!, byte => parseInt(byte, 16));
    } else {
      if (!NSEC.test(key)) return null;
      const decoded = nip19.decode(key.toLowerCase());
      if (decoded.type !== "nsec") return null;
      secretKey = decoded.data;
    }
    const npub = nip19.npubEncode(getPublicKey(secretKey));
    if (lines.some(line => /^npub1/i.test(line) && line.toLowerCase() !== npub)) return null;
    return { secretKey, nsec: nip19.nsecEncode(secretKey) };
  } catch {
    return null;
  }
}
