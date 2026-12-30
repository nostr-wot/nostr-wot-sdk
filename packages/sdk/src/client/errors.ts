import { npubToHex } from '../data/addresses';

export class ClientError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'ClientError';
  }
}

export function publicKey(value: string): string {
  const key = typeof value === 'string' && npubToHex(value);
  if (!key) throw new ClientError('INVALID_PUBLIC_KEY', 'Expected a hex public key or npub');
  return key;
}
