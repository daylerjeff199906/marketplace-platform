import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/api/v1/public/media/', '/api/v1/merchants/*/logo'],
        disallow: ['/cuenta', '/checkout', '/api/'],
      },
    ],
  };
}
