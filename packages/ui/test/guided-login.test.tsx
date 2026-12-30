import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools';
import { Nip46Signer } from 'nostr-wot-sdk/signers';
import { GuidedLoginModal, type GuidedLoginModalProps } from '../src/login/GuidedLoginModal';
import { useProfileShare, type ProfileSnapshot } from '../src/login/profile';
import { NostrSessionProvider } from '../src/session-shell';
import { SIGNER_STORAGE_KEY_NIP46, SIGNER_STORAGE_KEY_NSEC } from '../src/signer-storage';

vi.mock('qrcode', () => ({ default: { create: () => ({ modules: { size: 101 } }), toString: async () => '<div>QR</div>' } }));
type Props = GuidedLoginModalProps<ProfileSnapshot>;
const label = (label: string) => ({ label, hint: '' });
const click = (text: string) => fireEvent.click(screen.getByText(text));
const guide: Props['guide'] = {
  methods: { generate: label('Create'), import: label('Import'), nip46: label('Remote'), nip07: label('Extension') },
  stepHeader: () => null, fileIcon: null, translate: s => s, errorMessage: s => s,
  closeLabel: 'Close', dialogLabel: 'Welcome',
  setup: s => <><button onClick={s.download}>Download</button><button onClick={() => s.acknowledge(true)}>Confirm</button>
    <button onClick={s.finish}>Next</button></>,
};
const profile: NonNullable<Props['profile']> = {
  required: true, publish: async () => ({ metadata: {} }), errorMessage: () => 'Failed',
  render: s => <><span>{s.pubkey}</span><span>{s.error}</span>
    <input aria-label="name" value={s.name} onChange={e => s.setName(e.target.value)} />
    <button onClick={s.back}>Back</button><button onClick={s.publish}>Publish</button>
    {s.skip && <button onClick={s.skip}>Skip</button>}
    <button onClick={s.enter}>{s.ready ? 'Enter' : 'Premature'}</button></>,
};
function modal(props: Partial<Props>) {
  return <StrictMode><NostrSessionProvider autoRestore={false}>
    <GuidedLoginModal open onClose={vi.fn()} guide={guide} profile={profile} onComplete={vi.fn()} {...props} />
  </NostrSessionProvider></StrictMode>;
}
function create() {
  click('Create'); click('Download'); click('Confirm'); click('Next');
}
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:backup'); URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

it('keeps one key through backup, requires a name and successful publication, and retries without logging in early', async () => {
  const publish = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({ metadata: {} });
  const onComplete = vi.fn();
  render(modal({ profile: { ...profile, publish }, onComplete }));
  create();
  const key = (await screen.findByText(/^[a-f0-9]{64}$/)).textContent;
  click('Back'); click('Next');
  expect(await screen.findByText(key!)).toBeTruthy();
  expect(screen.queryByText('Skip')).toBeNull();
  click('Premature'); click('Publish');
  expect(publish).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('name'), { target: { value: '  reader  ' } });
  click('Publish'); await screen.findByText('Failed');
  expect(onComplete).not.toHaveBeenCalled();
  click('Publish'); await screen.findByText('Enter'); click('Enter');
  await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
  expect(publish.mock.calls[1][0]).toMatchObject({ name: 'reader', pubkey: key });
  expect(onComplete.mock.calls[0][0]).not.toHaveProperty('nsec');
  expect(localStorage.getItem(SIGNER_STORAGE_KEY_NSEC)).toBeNull();
});

it('shows a single localized status during entry and keeps the profile on failure', async () => {
  let fail!: (error: Error) => void;
  const onComplete = vi.fn(() => new Promise<void>((_, reject) => { fail = reject; }));
  render(modal({ onComplete, pendingLabel: 'Entrando…', profile: { ...profile, required: false } }));
  create(); await screen.findByText('Skip'); click('Skip'); click('Enter');
  expect((await screen.findByRole('status')).textContent).toBe('Entrando…');
  expect(screen.queryByText('Enter')).toBeNull();
  fail(new Error('Offline'));
  await screen.findByText('Offline');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('Enter')).toBeTruthy();
});

it('carries the provider theme through the portal without resetting page-level tokens', () => {
  const show = () => <NostrSessionProvider theme="la-crypta" autoRestore={false}>
    <GuidedLoginModal open onClose={vi.fn()} guide={guide} onComplete={vi.fn()} />
  </NostrSessionProvider>;
  const app = render(show());
  const root = () => screen.getByRole('dialog').closest('[data-nui-root]');
  expect(root()?.getAttribute('data-nui-theme')).toBe('la-crypta');
  document.body.setAttribute('data-nui-root', '');
  try { app.rerender(show()); expect(root()).toBe(document.body); }
  finally { document.body.removeAttribute('data-nui-root'); }
});

it('announces pending account lookup and aborts on dismissal', async () => {
  const isMissing = vi.fn((_key: string, _signal: AbortSignal) => new Promise<boolean>(() => {}));
  render(modal({ profile: { ...profile, isMissing }, guide: { ...guide, translate: s => s === 'Signing in…' ? 'Entrando…' : s } }));
  await importFile();
  expect((await screen.findByRole('status')).textContent).toBe('Entrando…');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(isMissing.mock.calls[0][1].aborted).toBe(true);
});

it('allows a host to offer optional setup', async () => {
  const onComplete = vi.fn();
  render(modal({ profile: { ...profile, required: false }, onComplete }));
  create(); await screen.findByText('Skip'); click('Skip'); click('Enter');
  await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
});

async function importFile() {
  click('Import');
  const file = new File([nip19.nsecEncode(generateSecretKey())], 'backup.txt');
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } });
}

it('resets the picker on switch and blocks another identity before signing', async () => {
  const onComplete = vi.fn(), onMismatch = vi.fn();
  const app = render(modal({ signing: { pubkey: getPublicKey(generateSecretKey()), onMismatch },
    methods: ['generate', 'import'], onComplete, confirmImport: s => <button onClick={s.confirm}>Trust</button> }));
  expect(screen.queryByText('Create')).toBeNull();
  await importFile(); await screen.findByText('Trust');
  expect(onMismatch).not.toHaveBeenCalled();
  click('Trust'); await waitFor(() => expect(onMismatch).toHaveBeenCalledOnce());
  expect(onComplete).not.toHaveBeenCalled();
  click('Import'); app.rerender(modal({ onComplete }));
  expect(screen.getByText('Create')).toBeTruthy();
  expect(document.querySelector('input[type=file]')).toBeNull();
});

it('does not offer to overwrite metadata when an existing profile lookup fails', async () => {
  const onComplete = vi.fn();
  render(modal({ onComplete, profile: { ...profile, isMissing: async () => { throw Error('offline'); } } }));
  await importFile(); await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
  expect(screen.queryByText('Publish')).toBeNull();
});

function remote() {
  const signer = { close: vi.fn(), getPublicKey: async () => getPublicKey(generateSecretKey()),
    exportClientNsec: () => nip19.nsecEncode(generateSecretKey()), bunkerPubkey: 'a'.repeat(64), relays: ['wss://example.org'] };
  vi.spyOn(Nip46Signer, 'startNostrConnect').mockReturnValue({
    uri: 'nostrconnect://example', ready: Promise.resolve(signer), cancel: signer.close,
  } as unknown as ReturnType<typeof Nip46Signer.startNostrConnect>);
  return signer;
}

it('keeps the paired signer available after leaving QR and closes it after optional setup', async () => {
  const signer = remote(), onComplete = vi.fn();
  render(modal({ onComplete, profile: { ...profile, isMissing: async () => true } }));
  click('Remote'); await screen.findByText('Skip');
  expect(signer.close).not.toHaveBeenCalled();
  expect(localStorage.getItem(SIGNER_STORAGE_KEY_NIP46)).toBeNull();
  click('Skip'); click('Enter'); await waitFor(() => expect(signer.close).toHaveBeenCalledOnce());
  expect(onComplete.mock.calls[0][0].signer).toBe(signer);
});

it('disposes a paired signer and ignores a late profile lookup after close', async () => {
  const signer = remote(), onComplete = vi.fn();
  let resolve!: (missing: boolean) => void;
  const isMissing = vi.fn(() => new Promise<boolean>(done => { resolve = done; }));
  const app = render(modal({ onComplete, profile: { ...profile, isMissing } }));
  click('Remote'); await waitFor(() => expect(isMissing).toHaveBeenCalledOnce());
  app.rerender(modal({ open: false }));
  await act(async () => resolve(false));
  expect(onComplete).not.toHaveBeenCalled();
  expect(signer.close).toHaveBeenCalledOnce();
});

it('distinguishes copying an npub, unavailable sharing and a cancelled share', async () => {
  const key = getPublicKey(generateSecretKey()), fallback = vi.fn();
  const { result } = renderHook(() => useProfileShare(key, npub => `https://example.org/${npub}`, fallback));
  const write = vi.fn();
  vi.stubGlobal('navigator', { clipboard: { writeText: write } });
  try {
    await act(() => result.current.copyNpub());
    expect(write).toHaveBeenCalledWith(nip19.npubEncode(key));
    await act(() => result.current.share('profile'));
    expect(write).toHaveBeenCalledWith(`https://example.org/${nip19.npubEncode(key)}`);
    navigator.share = vi.fn().mockRejectedValue({ name: 'AbortError' });
    await act(() => result.current.share('profile'));
    expect(write).toHaveBeenCalledTimes(2);
    expect(fallback).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});
