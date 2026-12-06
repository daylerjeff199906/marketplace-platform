'use client';

import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Dialog } from './dialog';
import { Alert } from './feedback';
import { Button } from './primitives';

/**
 * Diálogo de confirmación para acciones destructivas o difíciles de revertir. El error del servidor
 * (por ejemplo «ya tuvo ventas») se muestra DENTRO del diálogo, sin cerrarlo.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'danger',
  pending = false,
  error,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` pinta la confirmación de rojo; `neutral` usa el botón principal. */
  tone?: 'danger' | 'neutral';
  pending?: boolean;
  error?: string | null;
  /** Detalle de lo que ocurrirá (lista, advertencias). */
  children?: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onClose={pending ? () => undefined : onClose}
      title={title}
      description={description}
    >
      <div className="space-y-4">
        {children ? (
          <div className="flex gap-3 rounded-input border border-cloud bg-paper p-3 text-[13px] text-steel">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn-fg" aria-hidden="true" />
            <div className="space-y-1">{children}</div>
          </div>
        ) : null}
        {error ? (
          <Alert tone="err" title="No se pudo completar la acción">
            {error}
          </Alert>
        ) : null}
        <div className="flex justify-end gap-3 border-t border-cloud pt-4">
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={pending}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
