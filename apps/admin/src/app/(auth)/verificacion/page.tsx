import type { Metadata } from 'next';
import { MfaChallengeForm, MfaEnrollRedirect } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';
import { requirePendingAdmin } from '../../../lib/api';

export const metadata: Metadata = { title: 'Verificación en dos pasos' };

/**
 * Paso intermedio del ingreso al backoffice: superar el segundo factor, o configurarlo si la política de la
 * plataforma lo exige y la cuenta aún no lo tiene. Hasta entonces la API rechaza el resto de rutas.
 */
export default async function Page() {
  const me = await requirePendingAdmin();
  return me.mfaState === 'challenge' ? (
    <AuthFrame
      title="Verificación en dos pasos"
      subtitle="Ingresa el código de tu app autenticadora para continuar."
    >
      <MfaChallengeForm redirectTo="/dashboard" />
    </AuthFrame>
  ) : (
    <AuthFrame
      title="Protege tu cuenta"
      subtitle="La plataforma exige verificación en dos pasos para el personal. Configúrala para continuar."
    >
      <MfaEnrollRedirect redirectTo="/dashboard" />
    </AuthFrame>
  );
}
