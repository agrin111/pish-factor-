import { AlertTriangle } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { DATABASE_UNAVAILABLE_MESSAGE, isDatabaseUnavailableError, prisma } from '@/lib/db';
import { getCompanySettings } from '@/lib/settings';
import { AppShell } from '@/components/app-shell';

export const dynamic = 'force-dynamic';

/** وقتی پایگاه داده در دسترس نیست، به‌جای ذخیرهٔ بی‌صدا در فایل محلی این پیام نشان داده می‌شود. */
function DatabaseDown() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6" dir="rtl">
      <div className="card card-pad max-w-lg text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-surface text-danger">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="mt-3 text-base font-bold text-ink-900">پایگاه داده در دسترس نیست</h1>
        <p className="muted mt-2 text-xs leading-relaxed">{DATABASE_UNAVAILABLE_MESSAGE}</p>
      </div>
    </div>
  );
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  let data;
  try {
    const user = await requireUser();
    const company = await getCompanySettings();
    const invoiceScope = user.role === 'SALES' ? { createdById: user.id } : undefined;
    const [invoices, customers, products] = await Promise.all([
      prisma.quotation.count(invoiceScope ? { where: invoiceScope } : undefined),
      prisma.customer.count(),
      prisma.product.count(),
    ]);
    data = { user, company, invoices, customers, products };
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      console.error('[db] database unavailable', error);
      return <DatabaseDown />;
    }
    throw error;
  }

  const { user, company, invoices, customers, products } = data;
  return (
    <AppShell
      user={{ id: user.id, fullName: user.fullName, username: user.username, role: user.role }}
      companyName={company.companyName}
      logoDataUrl={company.logoDataUrl}
      counts={{ invoices, customers, products }}
    >
      {children}
    </AppShell>
  );
}
