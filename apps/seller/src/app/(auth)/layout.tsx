import type { ReactNode } from 'react';

// Cada pantalla de acceso arma su propio marco (AuthFrame) con panel de marca a la izquierda.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
