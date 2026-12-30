"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  noSignerStorage,
  type SignerStorage,
} from "./signer-storage";

const SignerStorageContext = createContext<SignerStorage>(
  noSignerStorage,
);

export function SignerStorageProvider({
  storage,
  children,
}: {
  storage: SignerStorage;
  children: ReactNode;
}) {
  return (
    <SignerStorageContext.Provider value={storage}>
      {children}
    </SignerStorageContext.Provider>
  );
}

/**
 * Read the active `SignerStorage`. Defaults to no persistence
 * when no provider is mounted (so login methods still work in
 * minimal apps).
 */
export function useSignerStorage(): SignerStorage {
  return useContext(SignerStorageContext);
}
