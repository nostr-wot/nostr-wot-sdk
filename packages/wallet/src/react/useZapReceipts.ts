'use client';

import { useEffect, useRef } from 'react';
import { publicKey } from 'nostr-wot-sdk';
import { useClient } from 'nostr-wot-sdk/react';
import { validateZapReceipt, type ValidatedZapReceipt } from '../zap-receipt';

/** Listen on this provider's relays only, until the account or client changes. */
export function useZapReceipts(
  pubkey: string | null,
  onReceipt: (receipt: ValidatedZapReceipt) => void,
): void {
  const client = useClient();
  const listener = useRef(onReceipt);
  useEffect(() => { listener.current = onReceipt; }, [onReceipt]);
  useEffect(() => {
    if (!pubkey) return;
    const key = publicKey(pubkey);
    return client.events.watch({kinds:[9735], '#p':[key], since:Math.floor(Date.now()/1000)}, event => {
      const receipt = validateZapReceipt(event, key);
      if (receipt) listener.current(receipt);
    });
  }, [client,pubkey]);
}
