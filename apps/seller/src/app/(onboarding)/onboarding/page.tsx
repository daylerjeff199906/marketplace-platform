import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { whatsappLink, type SellerMerchantDto } from '@marketplace/contracts';
import { Alert, buttonClasses } from '@marketplace/ui';
import { OnboardingWizard } from '../../../components/onboarding-wizard';
import { getConfig, requireSession, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Registro de comercio' };

export default async function OnboardingPage() {
  const me = await requireSession();
  let merchant: SellerMerchantDto | null = null;
  if (me.memberships.length > 0) {
    try {
      merchant = await (await serverApi()).seller.current();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'MERCHANT_CONTEXT_REQUIRED')
        redirect('/seleccionar-comercio');
      throw e;
    }
    if (merchant.status === 'APPROVED' || merchant.status === 'SUSPENDED') redirect('/dashboard');
    if (merchant.status === 'IN_REVIEW' || merchant.status === 'REJECTED')
      redirect('/onboarding/status');
  }
  if (me.memberships.length === 0) {
    const config = await getConfig();
    if (config?.sellerSignup === 'invite') {
      const wa = config.platformWhatsapp
        ? whatsappLink(
            config.platformWhatsapp,
            `Hola, mi correo es ${me.email} y quiero que me asignen mi negocio en ${config.appName}.`,
          )
        : null;
      return (
        <div className="max-w-xl space-y-5">
          <h1 className="text-[28px] font-semibold leading-tight">
            Tu cuenta aún no tiene un negocio
          </h1>
          <Alert tone="info" title="Las cuentas de negocio se crean por invitación">
            El equipo de la plataforma debe asignarte tu negocio. Cuando lo haga, entra de nuevo con
            este mismo correo ({me.email}) y verás tu panel.
          </Alert>
          {wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses('primary', 'md')}
            >
              Escribir al equipo por WhatsApp
            </a>
          ) : null}
        </div>
      );
    }
  }
  return (
    <>
      <h1 className="text-[28px] font-semibold leading-tight">Registra tu comercio</h1>
      <p className="mb-8 mt-1 max-w-xl text-steel">
        Solo necesitas lo básico para empezar. Tu avance se guarda en cada paso y puedes retomarlo
        cuando quieras, desde cualquier dispositivo.
      </p>
      <OnboardingWizard initial={merchant} emailVerified={me.emailVerified} />
    </>
  );
}
