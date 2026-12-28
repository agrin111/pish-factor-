import { requireUser } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { InvoiceEditor } from '@/components/invoice-editor';
import { editorDefaults, loadEditorLists } from '@/lib/editor-data';
import { getNextNumberPreview } from '@/lib/numbering';

export const dynamic = 'force-dynamic';

export default async function NewInvoicePage() {
  await requireUser();
  const company = await getCompanySettings();
  const [{ customers, productMemory }, nextNumberPreview] = await Promise.all([
    loadEditorLists(),
    getNextNumberPreview(company.numberPrefix, company.numberStart),
  ]);

  return (
    <InvoiceEditor
      customers={customers}
      productMemory={productMemory}
      nextNumberPreview={nextNumberPreview}
      defaults={editorDefaults(company)}
    />
  );
}
