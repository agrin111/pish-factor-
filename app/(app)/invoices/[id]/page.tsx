import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileSpreadsheet, History, Pencil, UserRound } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getCompanySettings, resolveLetterhead } from '@/lib/settings';
import { InvoiceDocument } from '@/components/invoice-document';
import { ConvertToInvoiceButton } from '@/components/convert-to-invoice-button';
import { buildOfficialDocument } from '@/lib/official-document';
import { formatAmount } from '@/lib/invoice-format';
import { InvoiceActions } from '@/components/invoice-actions';
import { InvoiceOutputControls } from '@/components/invoice-output-controls';
import { formatJalali } from '@/lib/jalali';
import { formatDocumentNumber, formatPersianText, toPersianDigits } from '@/lib/format';
import { effectiveStatus } from '@/lib/quotation-status';
import { DOC_TYPE_LABEL, STATUS_BADGE, STATUS_LABEL } from '@/lib/labels';
import { PageHeader } from '@/components/ui/page-header';

export const dynamic = 'force-dynamic';

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;

  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: {
      items: { orderBy: { rowIndex: 'asc' } },
      payments: { orderBy: { rowIndex: 'asc' } },
      createdBy: { select: { fullName: true } },
      revisions: {
        orderBy: { revisionNo: 'desc' },
        select: {
          id: true,
          revisionNo: true,
          customerName: true,
          issueDate: true,
          grandTotal: true,
          savedAt: true,
          savedBy: true,
        },
      },
      statusHistory: {
        orderBy: { createdAt: 'desc' },
        include: { changedBy: { select: { fullName: true } } },
      },
    },
  });

  if (!quotation) notFound();
  if (user.role !== 'ADMIN' && quotation.createdById !== user.id) notFound();

  const company = await getCompanySettings();
  const letterhead = resolveLetterhead(company, quotation.letterheadType ?? 'MAIN');
  const shownStatus = effectiveStatus(quotation);
  const canEdit =
    user.role === 'ADMIN' || !['APPROVED', 'CANCELLED'].includes(quotation.status);
  const officialDoc = buildOfficialDocument(quotation, company);
  const missingSellerInfo =
    letterhead.type === 'MAIN' &&
    (!letterhead.economicCode || !(letterhead.nationalId || letterhead.registrationNo) || !letterhead.address || !letterhead.phone);
  const docLabel = DOC_TYPE_LABEL[quotation.docType];

  const shareData = {
    id: quotation.id,
    number: quotation.number,
    issueDate: quotation.issueDate.toISOString(),
    validUntil: quotation.validUntil.toISOString(),
    validDays: quotation.validDays,
    customerName: quotation.customerName,
    customerMobile: quotation.customerMobile,
    customerCompany: quotation.customerCompany,
    currency: quotation.currency,
    grandTotal: quotation.grandTotal.toString(),
    paymentTerms: quotation.paymentTerms,
    deliveryTerms: quotation.deliveryTerms,
    companyName: letterhead.companyName,
    companyPhone: letterhead.phone,
    smtpConfigured: Boolean(company.smtpHost && company.smtpUser && company.smtpPass),
    items: quotation.items.map((item) => ({
      rowIndex: item.rowIndex,
      productName: item.productName,
      size: item.size,
      unit: item.unit,
      quantity: item.quantity.toString(),
      unitPrice: item.unitPrice.toString(),
      lineTotal: item.lineTotal.toString(),
    })),
  };

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title={<span className="numeric">{formatDocumentNumber(quotation.number)}</span>}
          meta={
            <>
              <span className="badge badge-blue">{docLabel}</span>{' '}
              <span className={STATUS_BADGE[shownStatus]}>{STATUS_LABEL[shownStatus]}</span>
            </>
          }
          description={
            <>
              {formatPersianText(quotation.customerName)} · صدور{' '}
              <span className="numeric">{formatJalali(quotation.issueDate)}</span> · صادرکننده{' '}
              {formatPersianText(quotation.createdBy.fullName)}
            </>
          }
          actions={
            <>
              <Link href="/invoices" className="btn btn-secondary">
                بازگشت
              </Link>
              {canEdit && (
                <Link href={`/invoices/${quotation.id}/edit`} className="btn btn-secondary">
                  <Pencil className="h-4 w-4" />
                  ویرایش
                </Link>
              )}
              {canEdit && quotation.docType === 'PROFORMA' && (
                <ConvertToInvoiceButton id={quotation.id} number={quotation.number} />
              )}
              <a
                href={`/api/invoices/${quotation.id}/xlsx`}
                className="btn btn-secondary"
                download
              >
                <FileSpreadsheet className="h-4 w-4" />
                خروجی اکسل
              </a>
              <InvoiceOutputControls
                id={quotation.id}
                documentNumber={quotation.number}
                customerName={quotation.customerName}
                issueDate={quotation.issueDate.toISOString()}
                shareData={shareData}
              />
            </>
          }
        />
      </div>

      <div className="no-print flex justify-end">
        <InvoiceActions
          variant="detail"
          id={quotation.id}
          documentNumber={quotation.number}
          customerName={quotation.customerName}
          issueDate={quotation.issueDate.toISOString()}
          status={quotation.status}
          canEdit={canEdit}
          canDelete={user.role === 'ADMIN'}
        />
      </div>

      <InvoiceDocument doc={officialDoc} missingSellerInfo={missingSellerInfo} />

      <div className="no-print card">
        <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
          <History className="h-4 w-4 text-accent-600" />
          <h2 className="section-title">نسخه‌های قبلی</h2>
        </div>
        {quotation.revisions.length === 0 ? (
          <p className="muted px-5 py-3 text-xs">این سند هنوز ویرایش نشده است.</p>
        ) : (
          <ul className="divide-y divide-line">
            {quotation.revisions.map((revision) => (
              <li
                key={revision.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge badge-gray numeric">نسخه {toPersianDigits(revision.revisionNo)}</span>
                  <span className="numeric">{formatJalali(revision.issueDate)}</span>
                  <span>— {formatPersianText(revision.customerName)}</span>
                  <span className="numeric" dir="ltr">
                    {formatAmount(revision.grandTotal.toString())}
                  </span>
                  <span className="muted">{officialDoc.currencyLabel}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="muted text-[11px]">
                    ذخیره در{' '}
                    <span className="numeric">{formatJalali(revision.savedAt)}</span>
                    {revision.savedBy ? ` · ${formatPersianText(revision.savedBy)}` : ''}
                  </span>
                  <Link
                    href={`/invoices/${quotation.id}/revisions/${revision.revisionNo}`}
                    className="btn btn-secondary btn-sm"
                  >
                    مشاهده / چاپ
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="no-print card">
        <div className="border-b border-line px-5 py-3.5">
          <h2 className="section-title">تاریخچه وضعیت</h2>
        </div>
        <ul className="divide-y divide-line">
          {quotation.statusHistory.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-surface-2 p-1">
                  <UserRound className="h-3 w-3 text-accent-600" />
                </span>
                <span>
                  {entry.fromStatus ? (
                    <>
                      تغییر از «{STATUS_LABEL[entry.fromStatus]}» به{' '}
                      <span className="font-semibold">«{STATUS_LABEL[entry.toStatus]}»</span>
                    </>
                  ) : (
                    <>ثبت اولیه با وضعیت «{STATUS_LABEL[entry.toStatus]}»</>
                  )}
                </span>
                {entry.note && <span className="muted">— {formatPersianText(entry.note)}</span>}
              </div>
              <div className="muted flex items-center gap-2 text-[11px]">
                <span>{formatPersianText(entry.changedBy.fullName)}</span>
                <span className="numeric" dir="ltr">
                  {toPersianDigits(
                    new Intl.DateTimeFormat('fa-IR', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    }).format(entry.createdAt),
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
