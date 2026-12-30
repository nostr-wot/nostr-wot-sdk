import { expect, it } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import { createAuthService } from '../src';

it('issues a session only for a matching signed challenge and configured destination', async () => {
  const url = 'https://example.invalid/verify';
  const service = createAuthService({ secret: crypto.randomUUID(), expectedVerifyUrl: url });
  const { challenge } = await service.issue();
  const key = generateSecretKey();
  const request = (u: string, method: string) => finalizeEvent({
    kind: 27235, created_at: Math.floor(Date.now()/1000), content: '',
    tags: [['u', u], ['method', method], ['challenge', challenge]],
  }, key);
  expect(await service.verify(request(url + '/', 'POST'))).toMatchObject({ reason: 'url_mismatch' });
  expect(await service.verify(request(url, 'GET'))).toMatchObject({ reason: 'method_mismatch' });
  const event = request(url, 'POST');
  const result = await service.verify(event);
  if (!('jwt' in result)) throw Error(result.reason);
  expect(await service.verifyJwt(result.jwt)).toMatchObject({ pubkey: event.pubkey });
});
