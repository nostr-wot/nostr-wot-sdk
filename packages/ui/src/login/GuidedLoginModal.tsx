"use client";

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { NostrSigner } from 'nostr-wot-sdk/signers';
import { Modal } from '../primitives/Modal';
import { SIGNER_STORAGE_KEY_NIP46, type SignerStorage } from '../signer-storage';
import { SignerStorageProvider } from '../signer-storage-context';
import { LoginWidgetContent, type LoginWidgetProps } from './LoginWidget';
import { SignInProgress } from './SignInProgress';
import { useProfileDraft, type LoginAccount, type ProfilePublisher, type ProfileSnapshot } from './profile';

interface Navigation {
  back: () => void;
  busy: boolean;
  error: string;
}

export interface ProfileSetupControls<T extends ProfileSnapshot> extends Navigation, ReturnType<typeof useProfileDraft> {
  pubkey: string;
  generated: boolean;
  initial: T | null;
  ready: boolean;
  publish: () => Promise<void>;
  skip?: () => void;
  enter: () => Promise<void>;
}

interface Setup<T extends ProfileSnapshot> {
  /** Only applies to newly generated keys. Defaults to optional. */
  required?: boolean;
  /** Only a confirmed true offers setup to an existing account. */
  isMissing?: (pubkey: string, signal: AbortSignal) => Promise<boolean>;
  publish: ProfilePublisher<T>;
  errorMessage: (err: unknown) => string;
  render: (controls: ProfileSetupControls<T>) => ReactNode;
}

export interface GuidedLoginModalProps<T extends ProfileSnapshot> extends Pick<LoginWidgetProps,
  'title' | 'subtitle' | 'slots' | 'methods' | 'existingAccountLabel' | 'hideUnavailableNip07' |
  'keyFilePrefix' | 'allowKeyFile' | 'methodIcons' | 'noExtensionCta' | 'nip46Mode' | 'nip46Relays' |
  'nip46Metadata' | 'nip46Perms' | 'nip46Connection'> {
  open: boolean;
  onClose: () => void;
  /** Default true. Disable when the host replaces the dialog on success. */
  closeOnSuccess?: boolean;
  guide: NonNullable<LoginWidgetProps['guide']>;
  /** Signing mode excludes generation and bypasses onboarding. */
  signing?: { pubkey: string; onMismatch: () => void };
  profile?: Setup<T>;
  confirmImport?: (controls: { back: () => void; confirm: () => Promise<void> }) => ReactNode;
  pendingLabel?: ReactNode;
  /** Await all work here. The dialog owns the signer and disposes it on exit. */
  onComplete: (account: LoginAccount) => Promise<void>;
}

function ProfileStep<T extends ProfileSnapshot>({ account, setup, back, finish, progress }: {
  progress: ReactNode;
  account: LoginAccount; setup: Setup<T>; back: () => void; finish: () => Promise<void>;
}) {
  const draft = useProfileDraft();
  const [initial, setInitial] = useState<T | null>(null);
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [entering, setEntering] = useState(false);
  const locked = useRef(false);
  const generated = account.method === 'generate';
  const canSkip = !generated || !setup.required || !!initial;
  const busy = draft.busy || working;
  async function run(entering: boolean) {
    const name = draft.name.trim();
    if (busy || locked.current || account.signal.aborted) return;
    if (entering ? !ready || !canSkip : ready || !name) return;
    locked.current = true;
    draft.setError(''); setWorking(true);
    try {
      if (entering) {
        setEntering(true);
        try { return await finish(); } finally { setEntering(false); }
      }
      const result = await setup.publish({ ...account, initial, name, about: draft.about.trim(),
        images: draft.images, onboarding: true });
      if (!account.signal.aborted) { setInitial(result); draft.setImages({}); setReady(true); }
    } catch (err) {
      if (!account.signal.aborted) draft.setError(entering && err instanceof Error ? err.message : setup.errorMessage(err));
    } finally { locked.current = false; setWorking(false); }
  }
  if (entering) return progress;
  return setup.render({ ...draft, pubkey: account.pubkey, generated, initial, busy, ready,
    publish: () => run(false), enter: () => run(true),
    skip: canSkip ? () => { if (!busy) { draft.setError(''); setReady(true); } } : undefined,
    back: () => {
      if (busy) return;
      draft.setError('');
      if (ready) setReady(false);
      else if (initial) setReady(true); // Keep the published snapshot for subsequent edits.
      else back();
    },
  });
}

function pairingStorage(): SignerStorage {
  let pairing: string | null = null;
  return {
    getItem: key => key === SIGNER_STORAGE_KEY_NIP46 ? pairing : null,
    setItem(key, value) { if (key === SIGNER_STORAGE_KEY_NIP46) pairing = value; },
    removeItem(key) { if (key === SIGNER_STORAGE_KEY_NIP46) pairing = null; },
  };
}

async function dispose(signer: NostrSigner) {
  try { await signer.close?.(); } catch { /* A disconnected signer may already be closed. */ }
}

export function GuidedLoginModal<T extends ProfileSnapshot>(props: GuidedLoginModalProps<T>) {
  return props.open ? <Dialog key={props.signing ? `sign:${props.signing.pubkey}` : 'login'} {...props} /> : null;
}

function Dialog<T extends ProfileSnapshot>({ open, onClose, closeOnSuccess = true, guide, signing, profile, confirmImport,
  onComplete, pendingLabel, methods, ...widget }: GuidedLoginModalProps<T>) {
  const [storage] = useState(pairingStorage);
  const [step, setStep] = useState<'picker' | 'confirm' | 'profile' | 'pending'>('picker');
  const [error, setError] = useState('');
  const [retryQr, setRetryQr] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const active = useRef<{ account: LoginAccount; controller: AbortController }>();
  const submitting = useRef(false);
  const live = useRef(true);
  const cancelRetry = () => clearTimeout(timer.current);
  function release() {
    cancelRetry();
    const current = active.current;
    active.current = undefined;
    submitting.current = false;
    current?.controller.abort();
    if (current) void dispose(current.account.signer);
    storage.removeItem(SIGNER_STORAGE_KEY_NIP46);
  }
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; release(); };
  }, [storage]);
  function back() { release(); setError(''); setStep('picker'); }
  function close() { live.current = false; release(); onClose(); }
  function retry(message: string) {
    cancelRetry();
    if (live.current && retryQr < 3 && /subscription closed before (?:the )?connection was established/i.test(message)) {
      timer.current = setTimeout(() => setRetryQr(n => n + 1), 250 * 2 ** retryQr);
    }
  }
  async function complete(account: LoginAccount) {
    if (account.signal.aborted) return;
    if (signing && (account.pubkey !== signing.pubkey || await account.signer.getPublicKey() !== signing.pubkey)) {
      if (!account.signal.aborted) { back(); signing.onMismatch(); }
      return;
    }
    if (account.signal.aborted) return;
    await onComplete(account);
    if (!account.signal.aborted) {
      if (closeOnSuccess) close(); else release();
    }
  }
  async function proceed(account: LoginAccount) {
    if (account.signal.aborted || submitting.current) return;
    submitting.current = true;
    setStep('pending');
    try {
      const missing = !signing && await profile?.isMissing?.(account.pubkey, account.signal).catch(() => false);
      if (account.signal.aborted) return;
      if (missing === true) setStep('profile');
      else await complete(account);
    } catch (err) {
      if (account.signal.aborted) return;
      back(); setError(guide.errorMessage(err instanceof Error ? err.message : String(err)));
    }
  }
  async function candidate({ signer, pubkey, method }: Omit<LoginAccount, 'signal'>) {
    cancelRetry();
    if (!live.current || active.current || (signing && method === 'generate')) return dispose(signer);
    const controller = new AbortController();
    const account = { signer, pubkey, method, signal: controller.signal };
    active.current = { account, controller };
    setError('');
    if (method === 'generate' && profile) setStep('profile');
    else if (method === 'import' && confirmImport) setStep('confirm');
    else await proceed(account);
  }

  const account = active.current?.account;
  const progress = <SignInProgress>{pendingLabel ?? guide.translate('Signing in…')}</SignInProgress>;
  const setup = step === 'profile' && profile && account ?
    <ProfileStep account={account} setup={profile} back={back} finish={() => complete(account)} progress={progress} /> : null;
  // Keep GenerateMethod mounted so Back returns to the same downloaded key.
  const panel = step === 'confirm' && confirmImport && account ?
    confirmImport({ back, confirm: () => proceed(account) }) :
    step === 'pending' ? progress :
    account?.method !== 'generate' ? setup : null;
  return <SignerStorageProvider storage={storage}>
    <Modal open={open} onClose={close} aria-label={guide.dialogLabel} closeLabel={guide.closeLabel} closeOnOverlay={false}>
      {panel ? <div className="nui-widget">{panel}</div> : <LoginWidgetContent {...widget}
        layout="create-first" requireKeyDownload showRememberToggle={false}
        methods={signing ? (methods ?? ['nip07', 'import', 'nip46']).filter(m => m !== 'generate') : methods}
        slots={{ ...widget.slots, beforeMethods: <>{widget.slots?.beforeMethods}{error && <p role="alert" className="nui-error">{error}</p>}</> }}
        guide={{ ...guide, retryQr, cancelRetry, setup: controls => setup ?? guide.setup(controls) }}
        onError={retry} onCandidate={candidate} />}
    </Modal>
  </SignerStorageProvider>;
}
