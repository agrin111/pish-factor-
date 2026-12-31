import { requireUser } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { InvoiceEditor } from '@/components/invoice-editor';
import { editorDefaults, loadEditorLists } from '@/lib/editor-data';
import { getDocumentNumberPreviews } from '@/lib/numbering';
import { DOC_TYPE_KEYS, type DocTypeKey } from '@/lib/doc-types';

export const dynamic = 'force-dynamic';

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  await requireUser();
  const { type } = await searchParams;
  const company = await getCompanySettings();
  const [{ customers, productMemory, bankAccounts }, previews] = await Promise.all([
    loadEditorLists(),
    getDocumentNumberPreviews(company),
  ]);
  const initialDocType = DOC_TYPE_KEYS.includes(type as DocTypeKey) ? (type as DocTypeKey) : undefined;
  const numberPreviews = Object.fromEntries(
    Object.entries(previews).map(([key, value]) => [key, value.preview]),
  ) as Record<DocTypeKey, string>;

  return (
    <InvoiceEditor
      customers={customers}
      productMemory={productMemory}
      bankAccounts={bankAccounts}
      nextNumberPreview={numberPreviews.PROFORMA}
      numberPreviews={numberPreviews}
      initialDocType={initialDocType}
      defaults={editorDefaults(company)}
    />
  );
}
