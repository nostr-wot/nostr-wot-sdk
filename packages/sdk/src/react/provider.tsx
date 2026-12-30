'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { NostrClient } from '../client';
import { NostrSessionProvider, type NostrSessionProviderProps } from '../data/react/session-context';

const ClientContext = createContext<NostrClient | null>(null);

export interface NostrProviderProps {
  /** The application owns this client and chooses when to close it. */
  client: NostrClient;
  children: ReactNode;
  session?: Omit<NostrSessionProviderProps, 'children'>;
}

/** Supply a client and a signer session scoped to that client. */
export function NostrProvider({ client, children, session }: NostrProviderProps) {
  // A replacement client must never inherit the previous client's active signer.
  const [scope, setScope] = useState({ client, key: 0 });
  if (scope.client !== client) setScope({ client, key: scope.key + 1 });

  return (
    <ClientContext.Provider value={client}>
      <NostrSessionProvider key={scope.key} {...session}>{children}</NostrSessionProvider>
    </ClientContext.Provider>
  );
}

export function useClient(): NostrClient {
  const client = useContext(ClientContext);
  if (!client) throw new Error('Wrap the component in <NostrProvider client={client}>');
  return client;
}
