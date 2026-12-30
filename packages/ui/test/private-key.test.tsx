import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { verifyEvent } from 'nostr-tools';
import { afterEach, expect, it, vi } from 'vitest';
import type { NostrSigner } from 'nostr-wot-sdk/signers';
import { GenerateMethod, tryRestoreGeneratedOrImported } from '../src/login/methods/GenerateMethod';
import { ImportMethod } from '../src/login/methods/ImportMethod';

afterEach(cleanup);

it('generates, restores and imports the same ephemeral signer without configuring storage', async () => {
  const onError = vi.fn();
  const onAttached = vi.fn<(signer: NostrSigner, pubkey: string, extras?: { nsec: string }) => void>();
  const props = { onAttached, onError, onBack: vi.fn() };
  const view = render(<GenerateMethod {...props} />);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(onAttached).toHaveBeenCalledTimes(1));
  const [generated, pubkey, extras] = onAttached.mock.calls[0]!;
  expect(await generated.getPublicKey()).toBe(pubkey);
  expect(await tryRestoreGeneratedOrImported()).toBeNull();
  const restored = await tryRestoreGeneratedOrImported({
    getItem: () => extras!.nsec, setItem: vi.fn(), removeItem: vi.fn(),
  });
  expect(await restored?.getPublicKey()).toBe(pubkey);

  view.rerender(<ImportMethod {...props} />);
  fireEvent.change(screen.getByPlaceholderText(/nsec1/), { target: { value: extras!.nsec } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(onAttached).toHaveBeenCalledTimes(2));
  const [imported] = onAttached.mock.calls[1]!;
  expect(await imported.getPublicKey()).toBe(pubkey);
  const event = await imported.signEvent({ kind: 1, tags: [], content: 'test', created_at: 1 });
  expect(verifyEvent(event)).toBe(true);
  expect(event.pubkey).toBe(pubkey);
  expect(onError).not.toHaveBeenCalled();
});
