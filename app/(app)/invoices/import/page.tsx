import { requireUser } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { ExcelImportView } from '@/components/excel-import-view';

export const dynamic = 'force-dynamic';

export default async function ImportInvoicePage() {
  await requireUser();
  const company = await getCompanySettings();
  return (
    <ExcelImportView
      defaults={{
        notes: company.defaultNotes ?? '',
        validDays: company.defaultValidDays,
        currency: company.currency,
      }}
    />
  );
}
