'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  formatMinor,
  parseSolesToMinor,
  type CommissionRuleDto,
  type CommissionSimulationDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  DataTable,
  Dialog,
  EmptyState,
  SelectField,
  StatusBadge,
  TextField,
} from '@marketplace/ui';

const pct = (bps: number) => `${(bps / 100).toFixed(2).replace('.', ',')} %`;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { dateStyle: 'medium' });

interface MerchantOption {
  id: string;
  name: string;
}

/** Reglas de comisión versionadas: crear, activar/desactivar y simular. Las comisiones ya calculadas no cambian. */
export function CommissionManager({
  rules,
  merchants,
  categories,
  canManage,
}: {
  rules: CommissionRuleDto[];
  merchants: MerchantOption[];
  categories: MerchantOption[];
  canManage: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [sim, setSim] = useState<CommissionSimulationDto | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const rate = Number(String(d.get('rate') ?? '').replace(',', '.'));
    const fixedRaw = String(d.get('fixed') ?? '').trim();
    const fixed = fixedRaw ? parseSolesToMinor(fixedRaw) : '0';
    if (!Number.isFinite(rate) || rate < 0 || rate > 50 || !fixed) {
      setError(
        new ApiError(
          400,
          'VALIDATION_FAILED',
          'La tasa debe estar entre 0 y 50 %, y el cargo fijo ser un importe válido.',
          {},
        ),
      );
      return;
    }
    const validFrom = String(d.get('validFrom') ?? '');
    const validTo = String(d.get('validTo') ?? '');
    setPending(true);
    setError(null);
    try {
      await api.createCommissionRule({
        merchantId: String(d.get('merchantId') ?? '') || null,
        categoryId: String(d.get('categoryId') ?? '') || null,
        rateBps: Math.round(rate * 100),
        fixedFeeMinor: fixed,
        priority: Number(d.get('priority') ?? 0) || 0,
        validFrom: new Date(validFrom).toISOString(),
        validTo: validTo ? new Date(validTo).toISOString() : null,
      });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado.'),
      );
    } finally {
      setPending(false);
    }
  }

  async function toggle(rule: CommissionRuleDto) {
    setPending(true);
    try {
      await api.updateCommissionRule(rule.id, { isActive: !rule.isActive });
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado.'),
      );
    } finally {
      setPending(false);
    }
  }

  async function simulate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const base = parseSolesToMinor(String(d.get('base') ?? ''));
    const merchantId = String(d.get('merchantId') ?? '');
    if (!base || !merchantId) {
      setSimError('Elige un comercio e indica una base válida en soles.');
      return;
    }
    setSimError(null);
    try {
      setSim(
        await api.simulateCommission({
          merchantId,
          categoryId: String(d.get('categoryId') ?? '') || null,
          baseMinor: base,
        }),
      );
    } catch (err) {
      setSim(null);
      setSimError(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado.');
    }
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="reglas">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="reglas" className="text-lg font-semibold">
            Reglas vigentes
          </h2>
          {canManage ? (
            <Button
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Nueva regla
            </Button>
          ) : null}
        </div>
        {error && !open ? (
          <Alert tone="err" className="mb-3">
            {error.message}
          </Alert>
        ) : null}
        <DataTable<CommissionRuleDto>
          caption="Reglas de comisión"
          rows={rules}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              title="No hay reglas de comisión"
              description="Sin una regla aplicable, las ventas de terceros se calculan con 0 %. Crea una regla global."
            />
          }
          columns={[
            {
              key: 'scope',
              header: 'Alcance',
              cell: (r) =>
                (r.merchantName ?? r.categoryName)
                  ? [
                      r.merchantName && `Comercio: ${r.merchantName}`,
                      r.categoryName && `Categoría: ${r.categoryName}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Global',
            },
            { key: 'rate', header: 'Tasa', className: 'tabular-nums', cell: (r) => pct(r.rateBps) },
            {
              key: 'fixed',
              header: 'Cargo fijo',
              className: 'tabular-nums',
              cell: (r) => (BigInt(r.fixedFeeMinor) > 0n ? formatMinor(r.fixedFeeMinor) : '—'),
            },
            {
              key: 'prio',
              header: 'Prioridad',
              className: 'tabular-nums',
              cell: (r) => r.priority,
            },
            {
              key: 'valid',
              header: 'Vigencia',
              cell: (r) =>
                `${fmtDate(r.validFrom)} → ${r.validTo ? fmtDate(r.validTo) : 'sin fin'}`,
            },
            {
              key: 'state',
              header: 'Estado',
              cell: (r) => (
                <StatusBadge tone={r.isActive ? 'ok' : 'info'}>
                  {r.isActive ? 'Activa' : 'Inactiva'}
                </StatusBadge>
              ),
            },
            ...(canManage
              ? [
                  {
                    key: 'act',
                    header: 'Acción',
                    cell: (r: CommissionRuleDto) => (
                      <Button variant="ghost" onClick={() => void toggle(r)} disabled={pending}>
                        {r.isActive ? 'Desactivar' : 'Activar'}
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
        <p className="mt-2 text-[13px] text-fog">
          Una regla nueva solo afecta a las comisiones que se calculen desde su vigencia: las ya
          calculadas conservan la regla congelada.
        </p>
      </section>

      <section aria-labelledby="sim" className="rounded-panel border border-cloud bg-snow p-5">
        <h2 id="sim" className="text-lg font-semibold">
          Simulador
        </h2>
        <p className="mb-3 text-[13px] text-steel">
          Calcula qué comisión se aplicaría hoy a una base de ventas, sin crear nada.
        </p>
        <form noValidate onSubmit={(e) => void simulate(e)} className="grid gap-3 sm:grid-cols-4">
          <SelectField label="Comercio" name="merchantId" required defaultValue="">
            <option value="">Elige…</option>
            {merchants.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Categoría (opcional)" name="categoryId" defaultValue="">
            <option value="">Sin categoría</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Base en soles"
            name="base"
            inputMode="decimal"
            placeholder="100,00"
            required
          />
          <div className="flex items-end">
            <Button type="submit">Simular</Button>
          </div>
        </form>
        {simError ? (
          <Alert tone="err" className="mt-3">
            {simError}
          </Alert>
        ) : null}
        {sim ? (
          <Alert tone="info" title={`Comisión: ${formatMinor(sim.feeMinor)}`} className="mt-3">
            Tasa {pct(sim.rateBps)}
            {BigInt(sim.fixedFeeMinor) > 0n ? ` + fijo ${formatMinor(sim.fixedFeeMinor)}` : ''}{' '}
            sobre {formatMinor(sim.baseMinor)}. {sim.note}
          </Alert>
        ) : null}
      </section>

      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Nueva regla de comisión"
        description="Gana la regla más específica (comercio + categoría, luego comercio, luego categoría, luego global) y, a igual alcance, la de mayor prioridad. No se permiten reglas activas solapadas del mismo alcance."
      >
        <form noValidate onSubmit={(e) => void create(e)} className="space-y-3">
          {error ? <Alert tone="err">{error.message}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Comercio (vacío = todos)" name="merchantId" defaultValue="">
              <option value="">Todos</option>
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </SelectField>
            <SelectField label="Categoría (vacío = todas)" name="categoryId" defaultValue="">
              <option value="">Todas</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Tasa (%) — máx. 50"
              name="rate"
              inputMode="decimal"
              required
              placeholder="10"
            />
            <TextField
              label="Cargo fijo por pedido (S/)"
              name="fixed"
              inputMode="decimal"
              placeholder="0,00"
            />
            <TextField
              label="Vigente desde"
              name="validFrom"
              type="date"
              required
              defaultValue={today}
            />
            <TextField label="Vigente hasta (opcional)" name="validTo" type="date" />
            <TextField
              label="Prioridad"
              name="priority"
              type="number"
              min={0}
              max={1000}
              defaultValue={0}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Crear regla
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
