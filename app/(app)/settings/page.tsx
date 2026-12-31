import { DatabaseBackup, ShieldAlert } from 'lucide-react';
import { requireAdmin } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { SettingsForm } from '@/components/settings-form';
import { getDocumentNumberPreviews, getNextNumberValue } from '@/lib/numbering';
import { BankAccountsCard, SerialSettingsCard, StampCard } from '@/components/settings/document-settings';
import { listBankAccounts } from '@/lib/bank-accounts';
import { DOC_TYPE_KEYS } from '@/lib/doc-types';
import { PageHeader } from '@/components/ui/page-header';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await requireAdmin();
  const company = await getCompanySettings();
  const numberNext = await getNextNumberValue(company.numberPrefix, company.numberStart);
  const [accounts, previews] = await Promise.all([listBankAccounts(), getDocumentNumberPreviews(company)]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="تنظیمات شرکت"
        description="این اطلاعات در سربرگ و پایین تمام پیش‌فاکتورهای رسمی استفاده می‌شود. تا زمان تکمیل، عبارت «تنظیم نشده» در سند نمایش داده می‌شود."
      />

      <div className="alert alert-warning flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            لوگو، شماره تماس، نشانی، استان/شهر/کد پستی، شماره ثبت و کد اقتصادی را با اطلاعات رسمی شرکت تکمیل کنید؛ اطلاعات
            ساختگی در سند درج نمی‌شود.
          </p>
        </div>
        <a href="/api/backup" download className="btn btn-secondary">
          <DatabaseBackup className="h-4 w-4" />
          دانلود نسخه پشتیبان JSON
        </a>
      </div>

      <SettingsForm
        initial={{
          companyName: company.companyName,
          subtitle: company.subtitle,
          phone: company.phone,
          secondaryPhone: company.secondaryPhone,
          email: company.email,
          website: company.website,
          address: company.address,
          province: company.province,
          county: company.county,
          city: company.city,
          postalCode: company.postalCode,
          nationalId: company.nationalId,
          economicCode: company.economicCode,
          registrationNo: company.registrationNo,
          bankInfo: company.bankInfo,
          defaultPaymentTerms: company.defaultPaymentTerms,
          defaultDeliveryTerms: company.defaultDeliveryTerms,
          defaultNotes: company.defaultNotes,
          disclaimerText: company.disclaimerText,
          currency: company.currency,
          defaultVatRate: company.defaultVatRate.toString(),
          defaultIncludeVat: company.defaultIncludeVat,
          defaultValidDays: company.defaultValidDays,
          numberPrefix: company.numberPrefix,
          numberNext,
          logoDataUrl: company.logoDataUrl,
          miscCompanyName: company.miscCompanyName,
          miscSubtitle: company.miscSubtitle,
          miscPhone: company.miscPhone,
          miscSecondaryPhone: company.miscSecondaryPhone,
          miscEmail: company.miscEmail,
          miscWebsite: company.miscWebsite,
          miscAddress: company.miscAddress,
          miscNationalId: company.miscNationalId,
          miscEconomicCode: company.miscEconomicCode,
          miscRegistrationNo: company.miscRegistrationNo,
          miscBankInfo: company.miscBankInfo,
          miscLogoDataUrl: company.miscLogoDataUrl,
          smtpHost: company.smtpHost,
          smtpPort: company.smtpPort ?? 587,
          smtpSecure: company.smtpSecure,
          smtpUser: company.smtpUser,
          smtpFrom: company.smtpFrom,
          hasSmtpPass: Boolean(company.smtpPass),
        }}
      />

      <BankAccountsCard
        accounts={accounts.map((a) => ({
          id: a.id,
          bankName: a.bankName,
          holderName: a.holderName,
          iban: a.iban,
          cardNumber: a.cardNumber,
          accountNumber: a.accountNumber,
          isDefault: a.isDefault,
        }))}
      />
      <SerialSettingsCard
        rows={DOC_TYPE_KEYS.map((key) => ({
          key,
          prefix: previews[key].setting.prefix,
          next: previews[key].next,
          pad: previews[key].setting.pad,
        }))}
      />
      <StampCard stampDataUrl={company.stampDataUrl ?? null} />
    </div>
  );
}
