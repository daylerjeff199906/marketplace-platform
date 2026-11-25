'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, createApiClient, newIdempotencyKey } from '@marketplace/api-client';
import {
  IDENTITY_DOC_TYPE_LABELS,
  SELLER_KIND_LABELS,
  type IdentityDocType,
  type SellerKind,
  type SellerMerchantDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  CheckboxField,
  IdentityStatusBadge,
  SelectField,
  TextField,
  TextareaField,
} from '@marketplace/ui';
import { ResendVerification } from '@marketplace/ui/auth';

const STEPS = ['Tu negocio', 'Ubicación', 'Identidad', 'Cobros', 'Revisar y enviar'] as const;

const KIND_HELP: Record<SellerKind, string> = {
  INDIVIDUAL: 'Vendes por tu cuenta, recién empiezas o no tienes empresa constituida.',
  BUSINESS: 'Tienes una empresa o negocio formal (con RUC).',
  ONLINE_STORE: 'Tienes una tienda online, marca o emprendimiento digital.',
};

const slugify = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

/** Primer paso a mostrar: lo obligatorio que falta o, si no, hasta donde llegó la persona la última vez. */
function startStep(m: SellerMerchantDto | null): number {
  if (!m) return 0;
  if (!m.address) return 1;
  return Math.min(4, Math.max(2, m.onboardingStep));
}

export function OnboardingWizard({
  initial,
  emailVerified,
}: {
  initial: SellerMerchantDto | null;
  emailVerified: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' });
  const [merchant, setMerchant] = useState<SellerMerchantDto | null>(initial);
  const [step, setStep] = useState(startStep(initial));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [slug, setSlug] = useState(initial?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [kind, setKind] = useState<SellerKind>(initial?.sellerKind ?? 'INDIVIDUAL');
  const [accepted, setAccepted] = useState(Boolean(initial?.termsAcceptedAt));
  // La misma clave para todos los reintentos del alta: la API no duplica el comercio.
  const idempotencyKey = useRef(newIdempotencyKey());

  const fe = (name: string) => error?.fieldErrors[name]?.[0];

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e
          : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado. Intenta de nuevo.'),
      );
    } finally {
      setPending(false);
    }
  }

  function go(next: number) {
    setError(null);
    setStep(next);
  }

  function saveBusiness(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void run(async () => {
      const body = {
        name: String(d.get('name')),
        contactEmail: String(d.get('contactEmail')),
        contactPhone: String(d.get('contactPhone')),
        sellerKind: kind,
      };
      const saved = merchant
        ? await api.seller.updateCurrent(body)
        : await api.seller.createMerchant({ ...body, slug }, idempotencyKey.current);
      setMerchant(saved);
      go(1);
    });
  }

  function saveLocation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const reference = String(d.get('reference') ?? '').trim();
    const description = String(d.get('description') ?? '').trim();
    void run(async () => {
      const saved = await api.seller.updateCurrent({
        description: description === '' ? null : description,
        address: {
          ubigeo: String(d.get('ubigeo')),
          addressLine: String(d.get('addressLine')),
          reference: reference === '' ? null : reference,
        },
        onboardingStep: 2,
      });
      setMerchant(saved);
      go(2);
    });
  }

  /** Identidad: OPCIONAL. Con número queda «por verificar»; sin número se sigue igual. */
  function saveIdentity(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const number = String(d.get('docNumber') ?? '').trim();
    void run(async () => {
      if (number !== '') {
        await api.seller.putIdentity({ type: String(d.get('docType')) as IdentityDocType, number });
      }
      setMerchant(await api.seller.updateCurrent({ onboardingStep: 3 }));
      go(3);
    });
  }

  function skipIdentity() {
    void run(async () => {
      setMerchant(await api.seller.updateCurrent({ onboardingStep: 3 }));
      go(3);
    });
  }

  function continuePayments() {
    void run(async () => {
      setMerchant(await api.seller.updateCurrent({ onboardingStep: 4 }));
      go(4);
    });
  }

  function submit() {
    void run(async () => {
      if (!merchant?.termsAcceptedAt) await api.seller.updateCurrent({ acceptTerms: true });
      await api.seller.submit();
      router.push('/onboarding/status');
      router.refresh();
    });
  }

  return (
    <div>
      {!emailVerified ? (
        <Alert
          tone="warn"
          title="Confirma tu correo para enviar la solicitud"
          className="mb-6"
          action={<ResendVerification audience="SELLER" />}
        >
          Puedes completar los datos ahora; el envío a revisión requiere el correo confirmado.
        </Alert>
      ) : null}

      <ol aria-label="Pasos del registro" className="mb-8 flex flex-wrap gap-2">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? 'step' : undefined}
            className={`flex items-center gap-2 rounded-badge border px-3 py-1.5 text-[13px] ${i === step ? 'border-obsidian bg-obsidian text-snow' : 'border-cloud bg-snow text-steel'}`}
          >
            <span className="font-medium">{i + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      {error ? (
        <Alert tone="err" title="No pudimos guardar este paso" className="mb-6">
          {error.message}
        </Alert>
      ) : null}

      {step === 0 ? (
        <form
          onSubmit={saveBusiness}
          noValidate
          className="space-y-4"
          aria-label="Datos del negocio"
        >
          <fieldset>
            <legend className="mb-2 text-sm font-medium">¿Cómo vendes?</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(SELLER_KIND_LABELS) as SellerKind[]).map((k) => (
                <label
                  key={k}
                  className={`block cursor-pointer rounded-input border p-3 text-sm ${kind === k ? 'border-obsidian bg-snow' : 'border-cloud bg-snow text-steel'}`}
                >
                  <input
                    type="radio"
                    name="sellerKind"
                    value={k}
                    checked={kind === k}
                    onChange={() => setKind(k)}
                    className="sr-only"
                  />
                  <span className="block font-medium text-obsidian">{SELLER_KIND_LABELS[k]}</span>
                  <span className="mt-1 block text-[13px]">{KIND_HELP[k]}</span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-[13px] text-fog">
              Es una referencia para nosotros: no te exige tener empresa ni RUC para empezar.
            </p>
          </fieldset>
          <TextField
            label="Nombre de tu tienda"
            name="name"
            defaultValue={merchant?.name ?? ''}
            required
            error={fe('name')}
            onChange={(e) => !slugTouched && setSlug(slugify(e.target.value))}
          />
          <TextField
            label="Identificador de tu tienda (URL)"
            name="slug"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(slugify(e.target.value));
            }}
            readOnly={Boolean(merchant)}
            required
            hint={
              merchant
                ? 'No se puede cambiar después de crear el comercio.'
                : 'Solo minúsculas, números y guiones. Aparecerá en la dirección de tu tienda.'
            }
            error={fe('slug')}
          />
          <TextField
            label="Correo de contacto"
            name="contactEmail"
            type="email"
            defaultValue={merchant?.contactEmail ?? ''}
            required
            error={fe('contactEmail')}
          />
          <TextField
            label="Teléfono o WhatsApp de contacto"
            name="contactPhone"
            type="tel"
            defaultValue={merchant?.contactPhone ?? ''}
            placeholder="+51 999 999 999"
            required
            error={fe('contactPhone')}
          />
          <Actions pending={pending} nextLabel="Guardar y continuar" />
        </form>
      ) : null}

      {step === 1 ? (
        <form onSubmit={saveLocation} noValidate className="space-y-4" aria-label="Ubicación">
          <TextareaField
            label="Cuéntanos qué vendes (opcional)"
            name="description"
            defaultValue={merchant?.description ?? ''}
            maxLength={1000}
            error={fe('description')}
          />
          <TextField
            label="Ubigeo (6 dígitos)"
            name="ubigeo"
            inputMode="numeric"
            maxLength={6}
            defaultValue={merchant?.address?.ubigeo ?? ''}
            placeholder="150101"
            required
            hint="Código INEI de distrito, desde donde despachas."
            error={fe('address.ubigeo')}
          />
          <TextField
            label="Dirección de despacho"
            name="addressLine"
            defaultValue={merchant?.address?.addressLine ?? ''}
            required
            error={fe('address.addressLine')}
          />
          <TextField
            label="Referencia (opcional)"
            name="reference"
            defaultValue={merchant?.address?.reference ?? ''}
            error={fe('address.reference')}
          />
          <Actions pending={pending} nextLabel="Guardar y continuar" onBack={() => go(0)} />
        </form>
      ) : null}

      {step === 2 ? (
        <form onSubmit={saveIdentity} noValidate className="space-y-4" aria-label="Identidad">
          <Alert title="Este paso es opcional">
            Puedes empezar sin documento: armarás tu tienda y la verás publicada, pero{' '}
            <strong>no podrás recibir pedidos hasta verificar tu identidad</strong>. Si lo informas
            ahora, quedará <strong>por verificar</strong> y el equipo de la plataforma lo revisará.
            Solo validamos el formato; no consultamos RENIEC ni SUNAT por ti.
          </Alert>
          {merchant?.identityDoc ? (
            <p className="flex items-center gap-2 text-sm">
              Documento informado: {IDENTITY_DOC_TYPE_LABELS[merchant.identityDoc.type]}{' '}
              {merchant.identityDoc.number}
              <IdentityStatusBadge status={merchant.identityDoc.status} />
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
            <SelectField
              label="Tipo de documento"
              name="docType"
              defaultValue={merchant?.identityDoc?.type ?? 'DNI'}
            >
              {(Object.keys(IDENTITY_DOC_TYPE_LABELS) as IdentityDocType[]).map((t) => (
                <option key={t} value={t}>
                  {IDENTITY_DOC_TYPE_LABELS[t]}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Número (opcional)"
              name="docNumber"
              inputMode="text"
              maxLength={20}
              defaultValue={merchant?.identityDoc?.number ?? ''}
              hint="DNI: 8 dígitos · CE: 9 a 12 caracteres · RUC: 11 dígitos."
              error={fe('number')}
            />
          </div>
          <p className="text-[13px] text-fog">
            Cuando tu tienda sea aprobada podrás subir además una foto o PDF de respaldo.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button variant="secondary" onClick={() => go(1)} disabled={pending}>
              Volver
            </Button>
            <Button variant="secondary" onClick={skipIdentity} disabled={pending}>
              Omitir por ahora
            </Button>
            <Button type="submit" loading={pending}>
              Guardar y continuar
            </Button>
          </div>
        </form>
      ) : null}

      {step === 3 ? (
        <div className="space-y-5">
          <Alert title="Cómo cobrarás">
            Los pagos llegan <strong>directo a tu cuenta</strong> de Mercado Pago; la plataforma no
            guarda tu dinero. Conectarás tu cuenta desde <em>Configuración › Pagos</em> cuando tu
            tienda esté aprobada, así que no hace falta hacerlo ahora.
          </Alert>
          <section
            aria-labelledby="que-sigue"
            className="rounded-panel border border-cloud bg-snow p-5"
          >
            <h2 id="que-sigue" className="text-lg font-semibold">
              Qué podrás hacer en cada etapa
            </h2>
            <ul className="mt-3 space-y-2 text-[15px] text-steel">
              <li>
                <strong className="text-obsidian">Aprobada tu tienda:</strong> cargas tus productos,
                stock y tarifas, y tu catálogo se muestra en la tienda.
              </li>
              <li>
                <strong className="text-obsidian">Identidad verificada + cobro conectado:</strong>{' '}
                los compradores ya pueden comprarte.
              </li>
            </ul>
          </section>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => go(2)} disabled={pending}>
              Volver
            </Button>
            <Button onClick={continuePayments} loading={pending}>
              Entendido, continuar
            </Button>
          </div>
        </div>
      ) : null}

      {step === 4 && merchant ? (
        <div className="space-y-5">
          <dl className="divide-y divide-cloud rounded-panel border border-cloud bg-snow">
            <Row label="Tienda" value={`${merchant.name} (${merchant.slug})`} />
            <Row label="Tipo" value={SELLER_KIND_LABELS[merchant.sellerKind]} />
            <Row label="Contacto" value={`${merchant.contactEmail} · ${merchant.contactPhone}`} />
            <Row
              label="Dirección"
              value={
                merchant.address
                  ? `${merchant.address.addressLine} (ubigeo ${merchant.address.ubigeo})`
                  : 'Falta completar'
              }
            />
            <Row
              label="Identidad"
              value={
                merchant.identityDoc ? (
                  <span className="flex flex-wrap items-center gap-2">
                    {IDENTITY_DOC_TYPE_LABELS[merchant.identityDoc.type]}{' '}
                    {merchant.identityDoc.number}
                    <IdentityStatusBadge status={merchant.identityDoc.status} />
                  </span>
                ) : (
                  <span className="text-steel">
                    No informada. Podrás agregarla cuando quieras para habilitar tus ventas.
                  </span>
                )
              }
            />
          </dl>
          {!merchant.address ? (
            <Alert tone="warn" title="Falta tu dirección de despacho">
              <button type="button" className="underline" onClick={() => go(1)}>
                Completar ahora
              </button>
            </Alert>
          ) : null}
          <CheckboxField
            name="acceptTerms"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
            label="Acepto los términos y condiciones para vendedores y la política de tratamiento de datos."
          />
          <Alert title="Antes de enviar">
            Mientras tu solicitud esté en revisión no podrás editar estos datos. Te avisaremos por
            correo cuando haya novedades.
          </Alert>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => go(3)} disabled={pending}>
              Volver
            </Button>
            <Button
              onClick={submit}
              loading={pending}
              disabled={!emailVerified || !accepted || !merchant.address}
            >
              Enviar a revisión
            </Button>
          </div>
          {!emailVerified ? (
            <p className="text-[13px] text-fog">Confirma tu correo para habilitar el envío.</p>
          ) : null}
          <p className="text-[13px] text-fog">
            ¿Dudas? Mira{' '}
            <Link href="/help" className="underline">
              la ayuda
            </Link>
            .
          </p>
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[180px_1fr]">
      <dt className="text-[13px] text-fog">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}

function Actions({
  pending,
  nextLabel,
  onBack,
}: {
  pending: boolean;
  nextLabel: string;
  onBack?: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-3 pt-2">
      {onBack ? (
        <Button variant="secondary" onClick={onBack} disabled={pending}>
          Volver
        </Button>
      ) : null}
      <Button type="submit" loading={pending}>
        {nextLabel}
      </Button>
    </div>
  );
}
