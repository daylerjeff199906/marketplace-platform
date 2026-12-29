'use client';

import { ImageOff } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  parseSolesToMinor,
  type ListingDto,
  type SalePaymentMethodValue,
} from '@marketplace/contracts';
import type { PickedCustomer } from './customer-picker';

export interface SaleLine {
  key: number;
  listing: ListingDto;
  warehouseId: string;
  quantity: string;
  price: string;
}

/** 1250 → «12,50»: el precio de la oferta como texto editable. */
const soles = (minor: string) => (Number(minor) / 100).toFixed(2).replace('.', ',');

function useDraftState() {
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [discount, setDiscount] = useState('');
  /** Vacío = hoy. */
  const [soldOn, setSoldOn] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<SalePaymentMethodValue>('CASH');
  const [notes, setNotes] = useState('');
  // Una clave por venta: si se reenvía (doble clic, red lenta) el servidor no descuenta dos veces.
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const patch = (key: number, change: Partial<SaleLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  function add(listing: ListingDto, warehouseId: string) {
    const current = lines.find((l) => l.listing.id === listing.id);
    if (current) {
      patch(current.key, { quantity: String((Number.parseInt(current.quantity, 10) || 0) + 1) });
      return;
    }
    setLines((ls) => [
      ...ls,
      { key: nextKey, listing, warehouseId, quantity: '1', price: soles(listing.priceMinor) },
    ]);
    setNextKey((n) => n + 1);
  }

  const parsed = lines.map((l) => ({
    qty: Number.parseInt(l.quantity, 10),
    price: parseSolesToMinor(l.price),
  }));
  const lineTotals = parsed.map((p) =>
    p.price !== null && Number.isInteger(p.qty) && p.qty > 0 ? BigInt(p.qty) * BigInt(p.price) : 0n,
  );
  const subtotal = lineTotals.reduce((a, b) => a + b, 0n);
  const units = parsed.reduce((n, p) => n + (p.qty > 0 ? p.qty : 0), 0);
  const discountMinor = discount.trim() === '' ? '0' : parseSolesToMinor(discount);
  const discountValue = discountMinor === null ? 0n : BigInt(discountMinor);
  const total = subtotal > discountValue ? subtotal - discountValue : 0n;

  /** Lo que impide registrar la venta, o `null` si está completa. */
  function problem(): string | null {
    if (lines.length === 0) return 'Agrega al menos un producto a la venta.';
    const bad = lines.find((l, i) => {
      const p = parsed[i]!;
      return !l.warehouseId || !Number.isInteger(p.qty) || p.qty < 1 || p.price === null;
    });
    if (bad) {
      return `Revisa «${bad.listing.product.name}»: necesita una cantidad entera y un precio (puede ser 0,00).`;
    }
    if (discountMinor === null) return 'El descuento no es un importe válido.';
    if (discountValue > subtotal) return 'El descuento no puede ser mayor que el subtotal.';
    return null;
  }

  return {
    lines,
    setLines,
    patch,
    add,
    problem,
    customer,
    setCustomer,
    discount,
    setDiscount,
    soldOn,
    setSoldOn,
    paymentMethod,
    setPaymentMethod,
    notes,
    setNotes,
    idempotencyKey,
    totals: { parsed, lineTotals, subtotal, units, discountMinor, discountValue, total },
  };
}

const DraftContext = createContext<ReturnType<typeof useDraftState> | null>(null);

/**
 * Venta en preparación, compartida entre la página de productos y la de confirmación. Vive solo en
 * memoria: al salir de «Nueva venta» (o recargar) se descarta.
 */
export function SaleDraftProvider({ children }: { children: ReactNode }) {
  return <DraftContext.Provider value={useDraftState()}>{children}</DraftContext.Provider>;
}

export function useSaleDraft() {
  const draft = useContext(DraftContext);
  if (!draft) throw new Error('useSaleDraft necesita SaleDraftProvider');
  return draft;
}

export function LineImage({ mediaId }: { mediaId: string | null }) {
  return (
    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-input border border-cloud bg-paper">
      {mediaId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/v1/seller/media/${mediaId}?size=thumb`}
          alt=""
          className="size-full object-cover"
        />
      ) : (
        <ImageOff className="size-4 text-fog" aria-hidden="true" />
      )}
    </span>
  );
}
