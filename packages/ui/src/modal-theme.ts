import { createContext } from 'react';
import type { NostrSessionProviderProps } from './session-shell';

// React context follows a portal; the provider wrapper's CSS variables do not.
export const ModalTheme = createContext<NostrSessionProviderProps['theme']>(undefined);
