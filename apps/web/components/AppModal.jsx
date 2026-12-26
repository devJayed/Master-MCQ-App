'use client';

import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

/** Shared accessible modal shell for review, editing, and confirmation flows. */
export default function AppModal({
  open,
  title,
  eyebrow,
  onClose,
  children,
  footer,
  size = 'max-w-3xl',
  labelledBy,
}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  const generatedId = useId();
  const titleId = labelledBy || `app-modal-title-${generatedId}`;
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector('button, input, textarea, select, [tabindex="0"]')?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current?.();
      }
      if (event.key !== 'Tab') return;
      const controls = dialogRef.current?.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex="0"]'
      );
      if (!controls?.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 grid place-items-center bg-neutral/65 p-3 backdrop-blur-sm md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`flex max-h-[92dvh] w-full ${size} flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-2xl`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-base-300 px-5 py-4">
          <div className="min-w-0">
            {eyebrow && (
              <p className="text-[10px] font-bold tracking-widest text-primary uppercase">
                {eyebrow}
              </p>
            )}
            <h2 id={titleId} className="mt-1 font-display text-xl font-bold">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-circle btn-ghost btn-sm shrink-0"
            onClick={onClose}
            aria-label="বন্ধ করুন"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">{children}</div>
        {footer && (
          <footer className="flex shrink-0 justify-end gap-2 border-t border-base-300 px-5 py-3">
            {footer}
          </footer>
        )}
      </section>
    </div>
  );
}
