'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Diálogo modal nativo (<dialog>): foco atrapado, Esc cierra, backdrop accesible. Radio 20px. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      aria-labelledby="dialog-title"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-panel border border-cloud bg-snow p-0 text-obsidian"
    >
      <div className="p-6">
        <h2 id="dialog-title" className="text-xl font-semibold">
          {title}
        </h2>
        {description ? <p className="mt-1 text-steel">{description}</p> : null}
        <div className="mt-4">{children}</div>
      </div>
    </dialog>
  );
}
