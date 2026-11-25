/** Facturación electrónica, tracking y devoluciones (Fase 5). Contratos y cálculos puros compartidos. */
import { includedIgvMinor } from './orders.js';

export const FiscalDocType = {
  FACTURA: 'FACTURA',
  BOLETA: 'BOLETA',
  NOTA_CREDITO: 'NOTA_CREDITO',
} as const;
export type FiscalDocType = (typeof FiscalDocType)[keyof typeof FiscalDocType];
export const FISCAL_DOC_LABELS: Record<FiscalDocType, string> = {
  FACTURA: 'Factura',
  BOLETA: 'Boleta de venta',
  NOTA_CREDITO: 'Nota de crédito',
};

export const InvoiceStatus = {
  ON_HOLD: 'ON_HOLD',
  PENDING: 'PENDING',
  ISSUING: 'ISSUING',
  SIMULATED: 'SIMULATED',
  ACCEPTED: 'ACCEPTED',
  OBSERVED: 'OBSERVED',
  REJECTED: 'REJECTED',
} as const;
export type InvoiceStatus = (typeof InvoiceStatus)[keyof typeof InvoiceStatus];
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  ON_HOLD: 'En espera',
  PENDING: 'Pendiente de emisión',
  ISSUING: 'Emitiendo',
  SIMULATED: 'Emitido (SIMULADO)',
  ACCEPTED: 'Aceptado',
  OBSERVED: 'Observado',
  REJECTED: 'Rechazado',
};
/** Estados con numeración asignada y respuesta del proveedor. SIMULATED nunca equivale a aceptación de SUNAT. */
export const INVOICE_ISSUED_STATUSES: readonly InvoiceStatus[] = [
  'SIMULATED',
  'ACCEPTED',
  'OBSERVED',
];

export const BuyerDocType = { DNI: 'DNI', RUC: 'RUC', CE: 'CE', NONE: 'NONE' } as const;
export type BuyerDocType = (typeof BuyerDocType)[keyof typeof BuyerDocType];

export const FISCAL_LIMITS = {
  /** Una boleta por un total mayor exige documento de identidad del comprador (validar con contador). */
  boletaWithoutIdMaxMinor: 70_000n,
  maxAttempts: 8,
} as const;

/** Series por defecto de cada emisor. Las notas de crédito siguen la serie del documento que corrigen. */
export const DEFAULT_SERIES: readonly { documentType: FiscalDocType; series: string }[] = [
  { documentType: 'FACTURA', series: 'F001' },
  { documentType: 'BOLETA', series: 'B001' },
  { documentType: 'NOTA_CREDITO', series: 'FC01' },
  { documentType: 'NOTA_CREDITO', series: 'BC01' },
];
export const creditNoteSeriesFor = (related: 'FACTURA' | 'BOLETA'): string =>
  related === 'FACTURA' ? 'FC01' : 'BC01';

export const formatInvoiceNumber = (series: string | null, number: number | null): string | null =>
  series && number ? `${series}-${String(number).padStart(8, '0')}` : null;

/** Factura si el comprador dio RUC; en cualquier otro caso, boleta. */
export const documentTypeFor = (docType: BuyerDocType): 'FACTURA' | 'BOLETA' =>
  docType === 'RUC' ? 'FACTURA' : 'BOLETA';

export interface InvoiceLineInput {
  description: string;
  quantity: number;
  /** Precio unitario con IGV incluido. */
  unitPriceMinor: bigint;
}
export interface InvoiceLine extends InvoiceLineInput {
  taxableBaseMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
}

/**
 * Líneas del comprobante con IGV incluido en el precio (base = total − IGV, IGV half-up por línea). Los totales del
 * documento son la SUMA de las líneas, de modo que base + IGV = total sin descuadres por redondeo.
 */
export function buildInvoiceLines(lines: InvoiceLineInput[]): {
  lines: InvoiceLine[];
  subtotalMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
} {
  const out = lines.map((l): InvoiceLine => {
    const totalMinor = l.unitPriceMinor * BigInt(l.quantity);
    const taxMinor = includedIgvMinor(totalMinor);
    return { ...l, totalMinor, taxMinor, taxableBaseMinor: totalMinor - taxMinor };
  });
  const sum = (f: (l: InvoiceLine) => bigint) => out.reduce((s, l) => s + f(l), 0n);
  return {
    lines: out,
    subtotalMinor: sum((l) => l.taxableBaseMinor),
    taxMinor: sum((l) => l.taxMinor),
    totalMinor: sum((l) => l.totalMinor),
  };
}

/* ---------------- Devoluciones y despachos ---------------- */

export const ReturnStatus = {
  REQUESTED: 'REQUESTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELED: 'CANCELED',
  RECEIVED: 'RECEIVED',
  REFUNDED: 'REFUNDED',
  CLOSED: 'CLOSED',
} as const;
export type ReturnStatus = (typeof ReturnStatus)[keyof typeof ReturnStatus];
export const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = {
  REQUESTED: 'Solicitada',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada',
  CANCELED: 'Cancelada',
  RECEIVED: 'Recibida',
  REFUNDED: 'Reembolsada',
  CLOSED: 'Cerrada',
};
export const RETURN_TRANSITIONS: Record<ReturnStatus, readonly ReturnStatus[]> = {
  REQUESTED: ['APPROVED', 'REJECTED', 'CANCELED'],
  APPROVED: ['RECEIVED', 'CANCELED'],
  RECEIVED: ['REFUNDED', 'CLOSED'],
  REJECTED: [],
  CANCELED: [],
  REFUNDED: [],
  CLOSED: [],
};
export const canTransitionReturn = (from: ReturnStatus, to: ReturnStatus): boolean =>
  RETURN_TRANSITIONS[from].includes(to);
/** Una devolución en estos estados reserva unidades del pedido: no se pueden devolver dos veces. */
export const RETURN_COMMITTED_STATUSES: readonly ReturnStatus[] = [
  'REQUESTED',
  'APPROVED',
  'RECEIVED',
  'REFUNDED',
  'CLOSED',
];
/** Excepto CLOSED (sin reembolso ni reposición), pero se mantiene reservado: el producto ya volvió. */

export const RETURN_REASONS = {
  DEFECTIVE: 'Producto defectuoso',
  WRONG_ITEM: 'Recibí un producto distinto',
  NOT_AS_DESCRIBED: 'No es como se describía',
  DAMAGED: 'Llegó dañado',
  CHANGED_MIND: 'Ya no lo quiero',
  OTHER: 'Otro motivo',
} as const;
export type ReturnReason = keyof typeof RETURN_REASONS;

export const OPERATIONS_LIMITS = {
  /** Plazo para pedir una devolución desde la entrega (política a validar con el negocio y asesoría legal). */
  returnWindowDays: 7,
  /** Un pedido pagado sin despachar pasado este plazo se marca con retraso. */
  dispatchSlaDays: 3,
} as const;

/** Evidencia de devoluciones: fotos JPEG/PNG o PDF, hasta 5 MB cada una y 6 por parte (comprador / vendedor). */
export const RETURN_EVIDENCE_LIMITS = { maxBytes: 5 * 1024 * 1024, maxPerSide: 6 } as const;

export const SHIPMENT_EVENT_STATUSES = {
  IN_TRANSIT: 'En tránsito',
  OUT_FOR_DELIVERY: 'En reparto',
  DELIVERY_FAILED: 'Entrega fallida',
  NOTE: 'Nota',
} as const;
export type ShipmentEventStatus = keyof typeof SHIPMENT_EVENT_STATUSES;

/** Unidades aún devolvibles de una línea (cantidad − ya comprometidas en otras devoluciones). */
export const returnableQuantity = (ordered: number, committed: number): number =>
  Math.max(0, ordered - committed);
