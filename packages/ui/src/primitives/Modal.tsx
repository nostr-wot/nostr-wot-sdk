"use client";

import { useContext, useEffect, useRef, type ReactNode } from "react";
import { ModalTheme } from '../modal-theme';
import { createPortal } from "react-dom";
import { cx, ms } from "../utils";
import type { ClassSlots, ModalSlot, StyleSlots } from "../types";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Show the X close button. Default true. */
  showClose?: boolean;
  closeLabel?: string;
  /** Close on overlay click. Default true. */
  closeOnOverlay?: boolean;
  /** Close on Escape. Default true. */
  closeOnEscape?: boolean;
  /** ARIA label for the dialog (announced by screen readers). */
  "aria-label"?: string;
  classes?: ClassSlots<ModalSlot>;
  styles?: StyleSlots<ModalSlot>;
}

/**
 * Portal-based modal. Renders into `document.body` so the overlay
 * always sits above the page. Handles ESC + overlay click + scroll
 * lock + focus restoration.
 */
export function Modal({
  open,
  onClose,
  children,
  showClose = true,
  closeLabel = "Close",
  closeOnOverlay = true,
  closeOnEscape = true,
  "aria-label": ariaLabel,
  classes,
  styles,
}: ModalProps) {
  const theme = useContext(ModalTheme);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    if (!dialog.current?.contains(document.activeElement)) {
      previouslyFocused.current = document.activeElement as HTMLElement | null;
      dialog.current?.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (closeOnEscape && e.key === "Escape") onClose();
      if (e.key !== "Tab" || !dialog.current) return;
      const items = Array.from(dialog.current.querySelectorAll<HTMLElement>(
        'button, a[href], input, select, textarea, [tabindex]',
      )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || (e.shiftKey ? index === 0 : index === items.length - 1)) {
        e.preventDefault();
        (items[e.shiftKey ? items.length - 1 : 0] ?? dialog.current).focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      previouslyFocused.current?.focus?.();
    };
  }, [open, closeOnEscape, onClose]);

  if (!open) return null;
  if (typeof document === "undefined") return null;

  // Preserve global host overrides when the page already supplies a theme root.
  const needsRoot = theme && !document.body.closest('[data-nui-root]');
  const overlay = (
    <div
      data-nui-root={needsRoot ? '' : undefined}
      data-nui-theme={needsRoot && theme !== 'system' ? theme : undefined}
      className={cx("nui-modal-overlay", classes?.overlay)}
      style={styles?.overlay}
      onClick={(e) => {
        if (!closeOnOverlay) return;
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        ref={dialog}
        tabIndex={-1}
        aria-modal="true"
        aria-label={ariaLabel}
        className={cx("nui-modal", classes?.modal)}
        style={ms({ position: "relative" }, styles?.modal)}
      >
        {showClose && (
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className={cx("nui-modal-close", classes?.close)}
            style={styles?.close}
          >
            ×
          </button>
        )}
        {children}
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
}
