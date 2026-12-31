// Shared 100% Flat Soft Oat White Slide-Up Bottom Sheet rendered in document.body Portal (z-index 9999/10000)
import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ModalPortal, useBodyScrollLock } from './ModalPortal';

export interface FlatBottomSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onSubmit?: (e: React.FormEvent) => void | Promise<void>;
  primaryLabel?: string;
  submitLabel?: string;
  primaryIcon?: React.ReactNode;
  primaryVariant?: 'green' | 'dark' | 'crimson';
  submitTone?: 'green' | 'dark' | 'crimson';
  headerSaveLabel?: string;
  busy?: boolean;
  saving?: boolean;
  disabled?: boolean;
  footerHint?: string;
  helperNote?: string;
  hideFooter?: boolean;
  children: React.ReactNode;
}

export const FlatBottomSheet: React.FC<FlatBottomSheetProps> = ({
  open,
  title,
  subtitle,
  onClose,
  onSubmit,
  primaryLabel,
  submitLabel,
  primaryIcon,
  primaryVariant,
  submitTone,
  headerSaveLabel = 'Save',
  busy = false,
  saving = false,
  disabled = false,
  footerHint,
  helperNote,
  hideFooter = false,
  children,
}) => {
  const isBusy = busy || saving;
  const resolvedPrimaryLabel = hideFooter ? undefined : (primaryLabel ?? submitLabel);
  const resolvedVariant = primaryVariant ?? submitTone ?? 'green';
  const resolvedHint = footerHint ?? helperNote;
  const [rendered, setRendered] = useState(open);

  useBodyScrollLock(rendered);

  useEffect(() => {
    if (open) {
      setRendered(true);
      return;
    }
    if (!rendered) return;
    const t = window.setTimeout(() => setRendered(false), 260);
    return () => window.clearTimeout(t);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isBusy, onClose]);

  if (!rendered) return null;

  const ctaClass =
    resolvedVariant === 'crimson'
      ? 'bg-[#A63A3A] hover:bg-[#8E3030] text-[#F8F6F0]'
      : resolvedVariant === 'dark'
      ? 'bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0]'
      : 'bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0]';

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSubmit && !isBusy && !disabled) {
      void onSubmit(e);
    }
  };

  const content = (
    <div
      className={`relative z-[10000] flex flex-col max-h-[90vh] w-full max-w-lg mx-auto bg-[#F8F6F0] rounded-t-2xl sm:rounded-2xl overflow-hidden border border-[#E4DFD3] ${
        open ? 'tokra-sheet-in' : 'tokra-sheet-out'
      }`}
    >
      {/* Top Drag Handle */}
      <div className="pt-2.5 pb-1 flex justify-center shrink-0">
        <span className="w-10 h-1 rounded-full bg-[#CFC8B8]" aria-hidden="true" />
      </div>

      {/* Sheet Header: X | Centered Title | Fresh Leaf Save */}
      <div className="px-5 py-3 flex items-center justify-between gap-2 border-b border-[#E4DFD3] shrink-0">
        <button
          type="button"
          onClick={onClose}
          disabled={isBusy}
          aria-label={`Close ${title}`}
          className="w-9 h-9 -ms-1.5 flex items-center justify-center text-[#1E2420] hover:text-[#2E7D32] disabled:opacity-40 shrink-0"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="min-w-0 text-center">
          <h2 className="text-base font-bold text-[#1E2420] tracking-tight truncate">{title}</h2>
          {subtitle && (
            <p className="text-[11px] text-[#5B635D] truncate mt-0.5">{subtitle}</p>
          )}
        </div>

        {onSubmit ? (
          <button
            type="submit"
            disabled={isBusy || disabled}
            className="min-w-[44px] h-9 text-sm font-bold text-[#2E7D32] hover:text-[#256628] text-right disabled:opacity-40 shrink-0"
          >
            {isBusy ? '...' : headerSaveLabel}
          </button>
        ) : (
          <span className="w-9 shrink-0" aria-hidden="true" />
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-5 py-5 space-y-5">
        {children}
      </div>

      {/* Footer: Cancel + Solid CTA + Subtle Caption */}
      {resolvedPrimaryLabel && (
        <div className="px-5 pt-3.5 pb-5 border-t border-[#E4DFD3] bg-[#F8F6F0] space-y-2 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="min-h-[46px] px-4 text-sm font-semibold text-[#5B635D] hover:text-[#1E2420] disabled:opacity-40 shrink-0"
            >
              Cancel
            </button>
            <button
              type={onSubmit ? 'submit' : 'button'}
              disabled={isBusy || disabled}
              className={`flex-1 min-h-[46px] px-4 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${ctaClass}`}
            >
              {primaryIcon}
              <span>{isBusy ? 'Saving...' : resolvedPrimaryLabel}</span>
            </button>
          </div>
          {resolvedHint && (
            <p className="text-[11px] text-center text-[#5B635D] leading-snug">{resolvedHint}</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <ModalPortal>
      <div
        className={`fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/45 touch-none p-0 sm:p-4 no-print ${
          open ? 'tokra-backdrop-in' : 'tokra-backdrop-out'
        }`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => {
          if (e.target === e.currentTarget && !isBusy) onClose();
        }}
      >
        {onSubmit ? (
          <form onSubmit={handleFormSubmit} className="relative z-[10000] w-full flex justify-center">
            {content}
          </form>
        ) : (
          content
        )}
      </div>
    </ModalPortal>
  );
};

export default FlatBottomSheet;
