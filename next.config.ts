import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  // برنامه از بهینه‌سازی تصویر next/image استفاده نمی‌کند؛ sharp در بسته ویندوز حذف می‌شود
  images: { unoptimized: true },
  serverExternalPackages: ['pdfkit', 'nodemailer', 'exceljs'],
  outputFileTracingIncludes: {
    '/api/**': ['./assets/fonts/**'],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '6mb',
    },
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
