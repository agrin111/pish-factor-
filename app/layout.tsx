import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const vazirmatn = localFont({
  src: [
    { path: '../assets/fonts/Vazirmatn-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../assets/fonts/Vazirmatn-Medium.ttf', weight: '500', style: 'normal' },
    { path: '../assets/fonts/Vazirmatn-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-vazirmatn',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Aghrin PishFactor | سامانه پیش‌فاکتور آهن آگرین',
  description:
    'سامانه اختصاصی مدیریت مشتریان، کالاها و صدور پیش‌فاکتور شرکت آهن آگرین',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="fa"
      dir="rtl"
      className={`${vazirmatn.variable} ${vazirmatn.className}`}
      suppressHydrationWarning
    >
      <head>
        {/* پوستهٔ روشن/تیره پیش از رسم صفحه اعمال می‌شود تا صفحه چشمک نزند. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('pishfactor-theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-screen bg-surface text-ink-900 antialiased">{children}</body>
    </html>
  );
}
