import type { ReactNode } from 'react';

/** One announcement for the whole handoff. The ring is indeterminate. */
export function SignInProgress({ children }: { children: ReactNode }) {
  return <div className="nui-signing-in" role="status" aria-atomic="true">
    <span className="nui-signing-emblem" aria-hidden="true">
      <svg viewBox="0 0 32 32" width="36" height="36" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 3 27 7v8c0 6-4 11-11 14C9 26 5 21 5 15V7Z" />
        <circle cx="16" cy="14" r="2.6" /><path d="M16 17v4" />
      </svg>
    </span>
    <div>{children}</div>
  </div>;
}
