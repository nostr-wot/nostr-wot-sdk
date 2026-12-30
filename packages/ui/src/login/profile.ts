"use client";

import { useEffect, useRef, useState } from 'react';
import { nip19 } from 'nostr-tools';
import type { NostrSigner } from 'nostr-wot-sdk/signers';
import type { LoginMethodId } from '../types';

export interface LoginAccount {
  signer: NostrSigner;
  pubkey: string;
  method: LoginMethodId;
  signal: AbortSignal;
}

export interface ProfileSnapshot {
  metadata: Record<string, unknown>;
}

export type ProfilePublisher<T extends ProfileSnapshot> = (request: LoginAccount & {
  initial: T | null;
  name: string;
  about?: string;
  images: Partial<Record<'picture' | 'banner', Blob | string>>;
  onboarding: boolean;
}) => Promise<T>;

export function useProfileDraft() {
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [images, setImages] = useState<Parameters<ProfilePublisher<ProfileSnapshot>>[0]['images']>({});
  const [preparing, setPreparing] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  return { name, setName, about, setAbout, images, setImages, preparing, setPreparing,
    error, setError, busy: Object.values(preparing).some(Boolean) };
}

/** Keep the draft mounted across both pickers. Only a matching signer may save it. */
export function useProfileEditor<T extends ProfileSnapshot>({ pubkey, read, publish, errorMessage, readError, wrongAccount }: {
  pubkey: string;
  read: (key: string) => Promise<T | null>;
  publish: ProfilePublisher<T>;
  errorMessage: (err: unknown) => string;
  readError: string;
  wrongAccount: string;
}) {
  const draft = useProfileDraft();
  const { name, about, images, setName, setAbout, setImages, setError } = draft;
  const [snapshot, setSnapshot] = useState<{ key: string; value: T | null }>();
  const initial = snapshot?.key === pubkey ? snapshot.value : undefined;
  const [stage, setStage] = useState<'edit' | 'sign' | 'switch' | 'saved'>('edit');
  const reader = useRef(read);
  useEffect(() => { reader.current = read; }, [read]);
  useEffect(() => {
    let live = true;
    setSnapshot(undefined);
    setStage('edit'); setImages({}); setName(''); setAbout(''); setError('');
    reader.current(pubkey).then(value => {
      if (!live) return;
      const m = value?.metadata ?? {};
      setName([m.display_name, m.displayName, m.name].find((v): v is string => typeof v === 'string' && !!v.trim()) ?? '');
      setAbout(typeof m.about === 'string' ? m.about : '');
      setSnapshot({ key: pubkey, value });
    }).catch(() => { if (live) setError(readError); });
    return () => { live = false; };
  }, [pubkey, readError, setName, setAbout, setImages, setError]);

  function back() { setStage('edit'); }
  function mismatch() { setError(wrongAccount); back(); }
  async function save(account: LoginAccount) {
    if (stage !== 'sign' || initial === undefined || account.signal.aborted) return;
    if (account.method === 'generate' || account.pubkey !== pubkey) return mismatch();
    try {
      await publish({ ...account, initial, name: name.trim(), images, onboarding: false,
        about: about === (initial?.metadata.about ?? '') ? undefined : about.trim() });
      if (!account.signal.aborted) setStage('saved');
    } catch (err) {
      if (!account.signal.aborted) { setError(errorMessage(err)); back(); }
    }
  }
  return { ...draft, initial, stage, back, save, mismatch,
    switchAccount: () => { if (!draft.busy) setStage('switch'); },
    sign: () => {
      if (stage === 'edit' && initial !== undefined && !draft.busy && name.trim()) {
        setError(''); setStage('sign');
      }
    },
  };
}

/** A share cancellation must never silently change the clipboard. */
export function useProfileShare(pubkey: string, profileURL: (npub: string) => string, fallback: (value: string) => void) {
  const npub = nip19.npubEncode(pubkey);
  const url = profileURL(npub);
  const [copied, setCopied] = useState('');
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(value); }
    catch { fallback(value); }
  }
  async function share(title: string) {
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; }
      catch (err) { if ((err as Error)?.name === 'AbortError') return; }
    }
    await copy(url);
  }
  return { npub, url, copied, copyNpub: () => copy(npub), share };
}
