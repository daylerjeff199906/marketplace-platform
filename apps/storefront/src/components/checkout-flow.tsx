'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  createApiClient,
  newIdempotencyKey,
  type BillingBody,
} from '@marketplace/api-client';
import {
  FULFILLMENT_LABELS,
  describeAttributes,
  formatMinor,
  formatWeight,
  type AddressDto,
  type QuoteDto,
} from '@marketplace/contracts';
import { Alert, Button, SelectField, Spinner, TextField, buttonClasses } from '@marketplace/ui';
import { AddressForm } from './address-form';

/**
 * Checkout en dos pasos: dirección -> cotización por vendedor -> confirmar. Todos los importes vienen de la API
 * (el navegador solo reenvía el total que vio para detectar cambios) y el stock se reserva al confirmar.
 */
export function CheckoutFlow({ initialAddresses }: { initialAddresses: AddressDto[] }) {
  const router = useRouter();
  const api = createApiClient({ app: 'storefront' }).buyer;
  const [addresses, setAddresses] = useState(initialAddresses);
  const [addressId, setAddressId] = useState<string | null>(
    (initialAddresses.find((a) => a.isDefault) ?? initialAddresses[0])?.id ?? null,
  );
  const [adding, setAdding] = useState(initialAddresses.length === 0);
  const [quote, setQuote] = useState<QuoteDto | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [changed, setChanged] = useState(false);
  // Comercios donde el comprador eligió «recojo en tienda» (el servidor valida que lo ofrezcan).
  const [pickupIds, setPickupIds] = useState<string[]>([]);
  const pickupKey = [...pickupIds].sort().join(',');
  // Datos opcionales del comprobante: RUC => factura; DNI => boleta a tu nombre; vacío => boleta de venta menor.
  const [billingKind, setBillingKind] = useState<'NONE' | 'DNI' | 'RUC'>('NONE');
  const [billingNumber, setBillingNumber] = useState('');
  const [billingName, setBillingName] = useState('');
  const billing: BillingBody | undefined =
    billingKind !== 'NONE' &&
    billingNumber.length === (billingKind === 'DNI' ? 8 : 11) &&
    /^\d+$/.test(billingNumber) &&
    billingName.trim().length >= 2
      ? { docType: billingKind, docNumber: billingNumber, name: billingName.trim() }
      : undefined;
  const billingKey = billing ? `${billing.docType}:${billing.docNumber}:${billing.name}` : '';
  // Una clave por intención (dirección elegida): un reintento tras un corte de red no duplica el checkout.
  const idempotencyKey = useRef(newIdempotencyKey());

  const loadQuote = useCallback(
    async (id: string, b?: BillingBody, pickup: string[] = []) => {
      setLoadingQuote(true);
      setError(null);
      try {
        setQuote(await api.quote(id, b, pickup));
      } catch (e) {
        setQuote(null);
        setError(
          e instanceof ApiError ? e : new ApiError(0, 'NETWORK', 'No pudimos calcular tu pedido.'),
        );
      } finally {
        setLoadingQuote(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    idempotencyKey.current = newIdempotencyKey();
    setChanged(false);
    if (addressId) void loadQuote(addressId, billing, pickupIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressId, billingKey, pickupKey, loadQuote]);

  async function confirm() {
    if (!addressId || !quote) return;
    setConfirming(true);
    setError(null);
    try {
      const checkout = await api.createCheckout(
        {
          addressId,
          expectedTotalMinor: quote.totalMinor,
          pickup: pickupIds,
          ...(billing ? { billing } : {}),
        },
        idempotencyKey.current,
      );
      router.push(`/checkout/${checkout.id}/pagos`);
      router.refresh(); // el carrito quedó convertido: actualiza el contador del encabezado
    } catch (e) {
      const err =
        e instanceof ApiError
          ? e
          : new ApiError(0, 'NETWORK', 'No pudimos confirmar tu pedido. Intenta de nuevo.');
      const details = err.details as { quote?: QuoteDto } | undefined;
      if (err.code === 'PRICE_CHANGED' && details?.quote) {
        // No se crea nada hasta que el comprador acepte el nuevo importe.
        setQuote(details.quote);
        setChanged(true);
        setError(null);
      } else {
        setError(err);
        if (err.code === 'CHECKOUT_PROBLEMS' && details?.quote) setQuote(details.quote);
        else if (addressId) void loadQuote(addressId, billing, pickupIds);
      }
    } finally {
      setConfirming(false);
    }
  }

  const blocked = !quote || quote.problems.length > 0 || quote.groups.length === 0;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <section aria-labelledby="direccion">
          <h2 id="direccion" className="mb-3 text-xl font-semibold">
            1. Dirección de entrega
          </h2>
          {addresses.length > 0 ? (
            <fieldset className="space-y-2">
              <legend className="sr-only">Elige una dirección</legend>
              {addresses.map((a) => (
                <label
                  key={a.id}
                  className={`flex cursor-pointer gap-3 rounded-panel border p-4 ${addressId === a.id ? 'border-obsidian bg-snow' : 'border-cloud bg-snow hover:bg-subtle'}`}
                >
                  <input
                    type="radio"
                    name="address"
                    className="mt-1 size-5 accent-obsidian"
                    checked={addressId === a.id}
                    onChange={() => setAddressId(a.id)}
                  />
                  <span>
                    <span className="block font-medium">
                      {a.recipientName} · {a.phone}
                    </span>
                    <span className="block text-steel">
                      {a.addressLine}, {a.department}
                    </span>
                    {a.reference ? (
                      <span className="block text-[13px] text-fog">Ref.: {a.reference}</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
          {adding ? (
            <div className="mt-3">
              <AddressForm
                defaultFirst={addresses.length === 0}
                onCancel={addresses.length > 0 ? () => setAdding(false) : undefined}
                onSaved={(a) => {
                  setAddresses((prev) => [
                    a,
                    ...prev.map((p) => ({ ...p, isDefault: a.isDefault ? false : p.isDefault })),
                  ]);
                  setAdding(false);
                  setAddressId(a.id);
                }}
              />
            </div>
          ) : (
            <Button className="mt-3" variant="secondary" onClick={() => setAdding(true)}>
              Agregar otra dirección
            </Button>
          )}
        </section>

        <section aria-labelledby="comprobante">
          <h2 id="comprobante" className="mb-3 text-xl font-semibold">
            Comprobante (opcional)
          </h2>
          <div className="space-y-3 rounded-panel border border-cloud bg-snow p-4">
            <SelectField
              label="Tipo de comprobante"
              value={billingKind}
              onChange={(e) => setBillingKind(e.target.value as 'NONE' | 'DNI' | 'RUC')}
              hint="Los pedidos de más de S/ 700 requieren DNI o RUC. Con RUC se emite factura; con DNI, boleta a tu nombre."
            >
              <option value="NONE">Boleta sin datos (hasta S/ 700)</option>
              <option value="DNI">Boleta con DNI</option>
              <option value="RUC">Factura con RUC</option>
            </SelectField>
            {billingKind !== 'NONE' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label={billingKind === 'DNI' ? 'DNI (8 dígitos)' : 'RUC (11 dígitos)'}
                  inputMode="numeric"
                  maxLength={billingKind === 'DNI' ? 8 : 11}
                  value={billingNumber}
                  onChange={(e) => setBillingNumber(e.target.value.replace(/\D/g, ''))}
                />
                <TextField
                  label={billingKind === 'DNI' ? 'Nombre completo' : 'Razón social'}
                  value={billingName}
                  onChange={(e) => setBillingName(e.target.value)}
                />
              </div>
            ) : null}
            {billingKind !== 'NONE' && !billing ? (
              <p className="text-[13px] text-fog">
                Completa los datos para incluirlos en tu comprobante.
              </p>
            ) : null}
          </div>
        </section>
      </div>

      <aside
        className="h-fit space-y-4 rounded-[12px] border border-cloud bg-snow p-6"
        aria-label="Resumen del pedido"
      >
        <h2 className="text-xl font-semibold">2. Resumen por vendedor</h2>
        <div aria-live="polite" className="space-y-3">
          {changed ? (
            <Alert tone="warn" title="El total cambió">
              Actualizamos los importes con los precios vigentes. Revisa y confirma de nuevo.
            </Alert>
          ) : null}
          {error ? (
            <Alert
              tone="err"
              title={
                error.code === 'CHECKOUT_PROBLEMS' ? 'Revisa tu carrito' : 'No se pudo continuar'
              }
            >
              {error.message}
            </Alert>
          ) : null}
        </div>

        {!addressId ? (
          <p className="text-steel">
            Agrega una dirección para calcular el envío: depende del departamento de destino y del
            peso de tu pedido.
          </p>
        ) : loadingQuote ? (
          <p className="flex items-center gap-2 text-steel">
            <Spinner /> Calculando envío y totales…
          </p>
        ) : quote ? (
          <>
            {quote.problems.length > 0 ? (
              <Alert tone="warn" title="Hay productos que no se pueden comprar">
                <ul className="list-disc pl-5">
                  {quote.problems.map((p) => (
                    <li key={`${p.listingId}-${p.message}`}>{p.message}</li>
                  ))}
                </ul>
                <p className="mt-2">
                  <Link href="/carrito" className="underline underline-offset-2">
                    Volver al carrito
                  </Link>
                </p>
              </Alert>
            ) : null}
            {quote.unavailable.map((g) => (
              <section
                key={g.merchant.id}
                className="rounded-panel border border-warn-fg/30 bg-warn-bg p-4"
              >
                <h3 className="font-semibold">{g.merchant.name}</h3>
                <p className="mt-1 text-[14px]">
                  {g.options.delivery.reason ?? 'No despacha a esta dirección.'}
                </p>
                <ul className="mt-2 space-y-1 text-[14px] text-steel">
                  {g.lines.map((l) => (
                    <li key={l.listingId}>
                      {l.quantity} × {l.productName}
                    </li>
                  ))}
                </ul>
                {g.options.pickup ? (
                  <label className="mt-3 flex cursor-pointer items-start gap-2 text-[14px]">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-obsidian"
                      checked={false}
                      onChange={() =>
                        setPickupIds((p) => (p.includes(g.merchant.id) ? p : [...p, g.merchant.id]))
                      }
                    />
                    <span>
                      Prefiero <strong>recoger en tienda</strong> (gratis)
                      <span className="block text-[13px] text-steel">
                        {g.options.pickup.addressLine}
                        {g.options.pickup.hours ? ` · ${g.options.pickup.hours}` : ''}
                      </span>
                    </span>
                  </label>
                ) : null}
              </section>
            ))}
            {quote.groups.map((g) => (
              <section key={g.merchant.id} className="rounded-panel border border-cloud p-4">
                <h3 className="font-semibold">{g.merchant.name}</h3>
                <ul className="mt-2 space-y-1 text-[14px]">
                  {g.lines.map((l) => (
                    <li key={l.listingId} className="flex justify-between gap-3">
                      <span className="text-steel">
                        {l.quantity} × {l.productName}
                        {Object.keys(l.variantAttributes).length
                          ? ` (${describeAttributes(l.variantAttributes)})`
                          : ''}
                      </span>
                      <span className="tabular-nums">{formatMinor(l.lineTotalMinor)}</span>
                    </li>
                  ))}
                </ul>
                {g.options.pickup ? (
                  <fieldset className="mt-3 space-y-2 border-t border-cloud pt-3 text-[14px]">
                    <legend className="mb-1 text-[13px] font-medium">¿Cómo lo recibes?</legend>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name={`fulfillment-${g.merchant.id}`}
                        className="mt-1 size-4 accent-obsidian"
                        checked={g.fulfillment === 'DELIVERY'}
                        onChange={() => setPickupIds((p) => p.filter((x) => x !== g.merchant.id))}
                      />
                      <span>
                        {FULFILLMENT_LABELS.DELIVERY}
                        <span className="block text-[13px] text-steel">
                          {g.options.delivery.available && g.options.delivery.costMinor !== null
                            ? BigInt(g.options.delivery.costMinor) === 0n
                              ? 'Gratis'
                              : formatMinor(g.options.delivery.costMinor)
                            : (g.options.delivery.reason ?? 'No disponible para esta dirección')}
                        </span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name={`fulfillment-${g.merchant.id}`}
                        className="mt-1 size-4 accent-obsidian"
                        checked={g.fulfillment === 'PICKUP'}
                        onChange={() =>
                          setPickupIds((p) =>
                            p.includes(g.merchant.id) ? p : [...p, g.merchant.id],
                          )
                        }
                      />
                      <span>
                        {FULFILLMENT_LABELS.PICKUP} <span className="text-steel">· Gratis</span>
                        <span className="block text-[13px] text-steel">
                          {g.options.pickup.addressLine}
                          {g.options.pickup.hours ? ` · ${g.options.pickup.hours}` : ''}
                        </span>
                        {g.options.pickup.instructions ? (
                          <span className="block text-[13px] text-fog">
                            {g.options.pickup.instructions}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  </fieldset>
                ) : null}
                <dl className="mt-3 space-y-1 border-t border-cloud pt-3 text-[14px]">
                  <div className="flex justify-between">
                    <dt className="text-steel">Subtotal</dt>
                    <dd className="tabular-nums">{formatMinor(g.subtotalMinor)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-steel">
                      {g.fulfillment === 'PICKUP' ? 'Recojo en tienda' : 'Envío'}
                      {g.fulfillment === 'DELIVERY' ? (
                        <span className="ml-1 text-[12px] text-fog">
                          (peso {formatWeight(g.billableGrams)})
                        </span>
                      ) : null}
                    </dt>
                    <dd className="tabular-nums">
                      {BigInt(g.shippingMinor) === 0n ? 'Gratis' : formatMinor(g.shippingMinor)}
                    </dd>
                  </div>
                  <div className="flex justify-between font-medium">
                    <dt>Total del pedido</dt>
                    <dd className="tabular-nums">{formatMinor(g.totalMinor)}</dd>
                  </div>
                  <div className="flex justify-between text-[12px] text-fog">
                    <dt>Incluye IGV (referencial)</dt>
                    <dd className="tabular-nums">{formatMinor(g.taxMinor)}</dd>
                  </div>
                </dl>
              </section>
            ))}
            {quote.groups.length > 0 ? (
              <div className="space-y-1 border-t border-cloud pt-3">
                <div className="flex justify-between text-steel">
                  <span>Productos</span>
                  <span className="tabular-nums">{formatMinor(quote.subtotalMinor)}</span>
                </div>
                <div className="flex justify-between text-steel">
                  <span>Envío</span>
                  <span className="tabular-nums">{formatMinor(quote.shippingMinor)}</span>
                </div>
                <div className="flex justify-between text-lg font-semibold">
                  <span>Total</span>
                  <span className="tabular-nums">{formatMinor(quote.totalMinor)}</span>
                </div>
              </div>
            ) : null}
            <Button
              className="w-full"
              onClick={() => void confirm()}
              loading={confirming}
              disabled={blocked}
            >
              Confirmar y reservar mi pedido
            </Button>
            <p className="text-[13px] text-fog">
              Al confirmar reservamos tu stock por 30 minutos. Recibirás un pedido por cada vendedor
              y pagarás cada uno por separado.
            </p>
          </>
        ) : (
          <Link href="/carrito" className={buttonClasses('secondary', 'md', 'w-full')}>
            Volver al carrito
          </Link>
        )}
      </aside>
    </div>
  );
}
