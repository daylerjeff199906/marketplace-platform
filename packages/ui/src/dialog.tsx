'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';

/** Diálogo modal nativo (<dialog>): foco atrapado, Esc cierra, backdrop accesible. Radio 20px. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** `lg` (40 rem) para formularios con dos columnas. */
  size?: 'md' | 'lg';
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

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
      aria-labelledby={titleId}
      className={`m-auto rounded-panel border border-cloud bg-snow p-0 text-obsidian ${size === 'lg' ? 'w-[min(40rem,calc(100vw-2rem))]' : 'w-[min(32rem,calc(100vw-2rem))]'}`}
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-xl font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="-mr-2 -mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-button text-steel hover:bg-paper hover:text-obsidian"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        {description ? <p className="mt-1 text-steel">{description}</p> : null}
        <div className="mt-4">{children}</div>
      </div>
    </dialog>
  );
}
