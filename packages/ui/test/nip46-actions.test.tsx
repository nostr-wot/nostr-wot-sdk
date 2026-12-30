import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { StrictMode } from 'react';
import { SignerStorageProvider } from '../src/signer-storage-context';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Nip46Signer } from 'nostr-wot-sdk/signers';
import { Nip46Method } from '../src/login/methods/Nip46Method';
import { LoginModal } from '../src/login/LoginModal';
import { NostrSessionProvider } from '../src/session-shell';
import type { Nip46ConnectionOptions } from '../src/login/methods/Nip46ConnectionActions';

vi.mock('qrcode', () => ({ default: { create: () => ({ modules: { size: 101 } }), toString: vi.fn().mockResolvedValue('<div>QR</div>') } }));
const labels = { openSigner: 'Abrir firmante', pasteUri: 'Usar URI', copyUri: 'Copiar URI', copied: 'Copiado', copyFailed: 'No se pudo copiar', fallbackHint: 'Pega la URI en el firmante' };

function Signer({ generation = 0, options }: { generation?: number; options?: Nip46ConnectionOptions }) {
  return <Nip46Method key={generation} inline connectionOptions={options} onAttached={vi.fn()} onError={vi.fn()} />;
}

beforeEach(() => {
  let generation = 0;
  vi.spyOn(Nip46Signer, 'startNostrConnect').mockImplementation(() => {
    let reject!: (reason: Error) => void;
    return {
      uri: `nostrconnect://pairing-${++generation}`,
      ready: new Promise((_, fail) => { reject = fail; }),
      cancel: () => reject(new Error('cancelled')),
    } as ReturnType<typeof Nip46Signer.startNostrConnect>;
  });
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android 15');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('native NIP-46 connection actions', () => {
  it('centers the independent retry target over the code even with legacy host offsets', async ({ onTestFinished }) => {
    const sheet = document.createElement('style');
    sheet.textContent = readFileSync(join(import.meta.dirname, '../src/styles.css'), 'utf8') +
      '.host .nui-qr-retry { left: 100%; top: 0; margin-left: 6px; transform: none; }';
    document.head.append(sheet);
    onTestFinished(() => sheet.remove());
    render(<div className="host"><Signer options={{ labels: { regenerate: 'Regenerar código' } }} /></div>);
    const retry = await screen.findByRole('button', { name: 'Regenerar código' });
    const copy = screen.getByRole('button', { name: 'Copy connection URI from QR code' });
    expect(retry.parentElement).toBe(copy.parentElement);
    const surface = getComputedStyle(copy.parentElement!);
    const overlay = getComputedStyle(retry);
    expect(surface.display).toBe('grid');
    expect(surface.placeItems).toBe('center');
    expect(overlay.gridArea).toBe('1 / 1');
    expect(getComputedStyle(copy).gridArea).toBe(overlay.gridArea);
    expect(getComputedStyle(screen.getByRole('link')).boxSizing).toBe('border-box');
    expect(overlay.position).toBe('static');
    expect(overlay.marginLeft).toBe('0px');
    expect([overlay.width, overlay.height]).toEqual(['44px', '44px']);
  });

  it('drops a failed pairing and retries without leaving the signer screen', async () => {
    let reject!: (err: Error) => void;
    vi.mocked(Nip46Signer.startNostrConnect).mockImplementationOnce(() => ({
      uri: 'nostrconnect://failed', cancel: vi.fn(), ready: new Promise((_, fail) => { reject = fail; }),
    } as ReturnType<typeof Nip46Signer.startNostrConnect>));
    render(<Signer />);
    await screen.findByRole('link');
    reject(new Error('offline'));
    await waitFor(() => expect(screen.queryByRole('link')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate connection code' }));
    expect((await screen.findByRole('link')).getAttribute('href')).not.toBe('nostrconnect://failed');
  });

  it('copies from the QR and regenerates without copying the cancelled URI', async () => {
    const copyUri = vi.fn().mockResolvedValue(true);
    render(<Signer options={{ copyUri }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy connection URI from QR code' }));
    await screen.findByRole('status');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied'));
    expect(copyUri).toHaveBeenCalledWith('nostrconnect://pairing-1');
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate connection code' }));
    await waitFor(() => expect(screen.getByRole('link').getAttribute('href')).toBe('nostrconnect://pairing-2'));
    expect(copyUri).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copy connection URI from QR code' }));
    await waitFor(() => expect(copyUri).toHaveBeenLastCalledWith('nostrconnect://pairing-2'));
  });

  it('keeps the selected tab active and supports keyboard mode changes', async () => {
    render(<Signer />);
    await screen.findByRole('link');
    fireEvent.click(screen.getByRole('tab', { name: 'Scan QR' }));
    expect(Nip46Signer.startNostrConnect).toHaveBeenCalledTimes(1);
    const qr = screen.getByRole('tab', { name: 'Scan QR' });
    fireEvent.keyDown(qr, { key: 'ArrowRight' });
    const paste = screen.getByRole('tab', { name: 'Paste URI' });
    expect(document.activeElement).toBe(paste);
    expect(paste.getAttribute('aria-selected')).toBe('true');
    expect(qr.tabIndex).toBe(-1);
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.keyDown(paste, { key: 'Home' });
    await screen.findByRole('link');
    expect(document.activeElement).toBe(qr);
    expect(Nip46Signer.startNostrConnect).toHaveBeenCalledTimes(2);
  });

  it('cancels old attempts on retry, mode change and unmount', async () => {
    const cancels: ReturnType<typeof vi.fn>[] = [];
    vi.mocked(Nip46Signer.startNostrConnect).mockImplementation(() => {
      const cancel = vi.fn();
      cancels.push(cancel);
      return { uri: `nostrconnect://retry-${cancels.length}`, ready: new Promise(() => {}), cancel } as ReturnType<typeof Nip46Signer.startNostrConnect>;
    });
    const { unmount } = render(<Signer />);
    await screen.findByRole('link');
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate connection code' }));
    await waitFor(() => expect(cancels).toHaveLength(2));
    expect(cancels[0]).toHaveBeenCalledTimes(1);
    await screen.findByRole('link');
    fireEvent.click(screen.getByRole('tab', { name: 'Paste URI' }));
    expect(cancels[1]).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Scan QR' }));
    await screen.findByRole('link');
    unmount();
    expect(cancels[2]).toHaveBeenCalledTimes(1);
  });

  it('creates one QR attempt in StrictMode and cancels it on unmount', async () => {
    const { unmount } = render(<StrictMode><Signer /></StrictMode>);
    await screen.findByRole('link', { name: 'Open in signer app' });
    expect(Nip46Signer.startNostrConnect).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('does not create a pairing after unmount while storage is pending', async () => {
    let release!: (value: null) => void;
    const storage = { getItem: () => new Promise<null>(resolve => { release = resolve; }), setItem: vi.fn(), removeItem: vi.fn() };
    const { unmount } = render(<SignerStorageProvider storage={storage}><Signer /></SignerStorageProvider>);
    unmount();
    release(null);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(Nip46Signer.startNostrConnect).not.toHaveBeenCalled();
  });

  it('forwards connection options through the modal and widget', async () => {
    render(<NostrSessionProvider autoRestore={false}><LoginModal open onClose={vi.fn()} methods={['nip46']} nip46Connection={{ labels }} /></NostrSessionProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Remote signer/ }));
    expect(await screen.findByRole('link', { name: labels.openSigner })).toBeDefined();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: labels.pasteUri })).toBeDefined();
  });

  it('renders one platform-customized link and copies the original current pairing URI', async () => {
    const copyUri = vi.fn().mockResolvedValue(true);
    const signerHref = vi.fn((uri: string, userAgent: string) => userAgent.includes('Android') ? uri.replace('nostrconnect:', 'intent:') : uri);
    const options = { labels, signerHref, copyUri, copyOnOpen: true };
    const { rerender } = render(<Signer options={options} />);
    const link = await screen.findByRole('link', { name: labels.openSigner });
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(link.getAttribute('href')).toBe('intent://pairing-1');
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    await waitFor(() => expect(copyUri).toHaveBeenLastCalledWith('nostrconnect://pairing-1'));
    await screen.findByRole('button', { name: labels.copied });
    rerender(<Signer generation={1} options={options} />);
    const copy = await screen.findByRole('button', { name: labels.copyUri });
    fireEvent.click(copy);
    await waitFor(() => expect(copyUri).toHaveBeenLastCalledWith('nostrconnect://pairing-2'));
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link').getAttribute('href')).toBe('intent://pairing-2');
  });

  it('updates translated labels natively and removes QR actions in paste mode', async () => {
    const { rerender } = render(<Signer options={{ labels }} />);
    await screen.findByRole('link', { name: labels.openSigner });
    expect(screen.getByRole('tab', { name: labels.pasteUri })).toBeDefined();
    rerender(<Signer options={{ labels: { ...labels, openSigner: 'Open signer', pasteUri: 'Use URI' } }} />);
    expect(screen.getByRole('link', { name: 'Open signer' })).toBeDefined();
    fireEvent.click(screen.getByRole('tab', { name: 'Use URI' }));
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: labels.copyUri })).toBeNull();
  });

  it.each([false, 'throw'])('reports clipboard failure without an unhandled rejection (%s)', async (outcome) => {
    const copyUri = vi.fn(async () => { if (outcome === 'throw') throw new Error('denied'); return false; });
    render(<Signer options={{ labels, copyUri }} />);
    fireEvent.click(await screen.findByRole('button', { name: labels.copyUri }));
    expect(await screen.findByRole('button', { name: labels.copyFailed })).toBeDefined();
  });

  it('reports unavailable default clipboard and keeps the standard signer URL', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    render(<Signer />);
    const link = await screen.findByRole('link', { name: 'Open in signer app' });
    expect(link.getAttribute('href')).toBe('nostrconnect://pairing-1');
    fireEvent.click(screen.getByRole('button', { name: 'Copy connect URI' }));
    expect(await screen.findByRole('button', { name: 'Could not copy' })).toBeDefined();
  });
});

it('keeps pairing material out of browser storage by default', async () => {
  const save = vi.spyOn(Storage.prototype, 'setItem');
  render(<Signer />);
  await screen.findByRole('link', { name: 'Open in signer app' });
  expect(save).not.toHaveBeenCalled();
});
