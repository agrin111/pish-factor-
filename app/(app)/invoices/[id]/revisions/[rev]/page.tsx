import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { InvoiceDocument } from '@/components/invoice-document';
import { PrintButton } from '@/components/print-button';
import { PageHeader } from '@/components/ui/page-header';
import { buildOfficialDocument } from '@/lib/official-document';
import { loadQuotationForOutput, parseRevisionParam } from '@/lib/quotation-output';
import { formatJalali } from '@/lib/jalali';
import { formatPersianText, toPersianDigits } from '@/lib/format';
import { DOC_TYPE_LABEL } from '@/lib/labels';

export const dynamic = 'force-dynamic';

/** نمایش فقط‌خواندنی یک نسخهٔ قبلی سند، با چاپ، PDF و اکسل */
export default async function RevisionPage({
  params,
}: {
  params: Promise<{ id: string; rev: string }>;
}) {
  const user = await requireUser();
  const { id, rev } = await params;
  const revisionNo = parseRevisionParam(rev);
  if (!revisionNo) notFound();

  const loaded = await loadQuotationForOutput(id, user, revisionNo);
  if (!loaded.ok || !loaded.revision) notFound();

  const company = await getCompanySettings();
  const doc = buildOfficialDocument(loaded.quotation, company);
  const revision = loaded.revision;

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title={
            <span>
              نسخهٔ قبلی {toPersianDigits(revision.revisionNo)} —{' '}
              <span dir="ltr">{loaded.quotation.number}</span>
            </span>
          }
          description={
            <>
              {DOC_TYPE_LABEL[loaded.quotation.docType]} · {formatPersianText(revision.customerName)} · تاریخ
              سند <span className="numeric">{formatJalali(revision.issueDate)}</span> · ذخیره در{' '}
              <span className="numeric">{formatJalali(revision.savedAt)}</span>
            </>
          }
          actions={
            <>
              <Link href={`/invoices/${id}`} className="btn btn-secondary">
                بازگشت به نسخهٔ فعلی
              </Link>
              <PrintButton />
              <a
                className="btn btn-secondary"
                href={`/api/invoices/${id}/pdf?paper=A4&revision=${revision.revisionNo}`}
                download
              >
                <FileDown className="h-4 w-4" />
                دریافت PDF
              </a>
              <a
                className="btn btn-secondary"
                href={`/api/invoices/${id}/xlsx?revision=${revision.revisionNo}`}
                download
              >
                <FileSpreadsheet className="h-4 w-4" />
                خروجی اکسل
              </a>
            </>
          }
        />
      </div>
      <InvoiceDocument
        doc={doc}
        revisionLabel="این یک نسخهٔ قبلی و فقط‌خواندنی است؛ تغییرات بعدی روی نسخهٔ فعلی ذخیره شده‌اند."
      />
    </div>
  );
}
