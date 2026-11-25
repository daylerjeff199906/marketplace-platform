import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4410';

const config: NextConfig = {
  output: 'standalone',
  // Monorepo: el trazado de archivos debe partir de la raíz para incluir paquetes del workspace.
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  transpilePackages: ['@marketplace/ui', '@marketplace/api-client'],
  poweredByHeader: false,
  // En desarrollo el navegador accede por 127.0.0.1; sin esto Next bloquea /_next/* y la página no se hidrata.
  allowedDevOrigins: ['127.0.0.1'],
  // No generar AGENTS.md dentro de las apps: las reglas del agente viven en el AGENTS.md raíz.
  agentRules: false,
  // El navegador habla con la API por el mismo origen de la app: cookies de primera parte, sin CORS.
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_INTERNAL_URL}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default config;
