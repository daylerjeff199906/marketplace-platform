'use client';

import { Button } from '@marketplace/ui';

export function PrintButton() {
  return (
    <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
      Imprimir
    </Button>
  );
}
