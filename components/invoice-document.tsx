import { formatAmount, formatQty } from '@/lib/invoice-format';
import { officialColumns, type OfficialDocument, type OfficialParty } from '@/lib/official-document';

interface Props {
  doc: OfficialDocument;
  /** هشدار ناقص بودن اطلاعات فروشنده (فقط روی صفحه، نه در چاپ) */
  missingSellerInfo?: boolean;
  /** برچسب نسخهٔ قبلی (برای نمایش فقط‌خواندنی) */
  revisionLabel?: string;
}

function PartyBlock({ title, party }: { title: string; party: OfficialParty }) {
  const cell = (label: string, value: string, width: string) => (
    <td style={{ width }}>
      <span className="od-label">{label}</span> <span className="od-value">{value}</span>
    </td>
  );
  return (
    <table className="od-table od-party">
      <tbody>
        <tr>
          <th colSpan={4} className="od-bar">
            {title}
          </th>
        </tr>
        <tr>
          {cell('نام شخص حقیقی / حقوقی :', party.name, '42%')}
          <td colSpan={2} style={{ width: '28%' }}>
            <span className="od-label">کد اقتصادی :</span>{' '}
            <span className="od-value" dir="ltr">
              {party.economicCode}
            </span>
          </td>
          <td style={{ width: '30%' }}>
            <span className="od-label">شماره ثبت / شماره ملی :</span>{' '}
            <span className="od-value">{party.nationalId}</span>
          </td>
        </tr>
        <tr>
          {cell('استان :', party.province, '21%')}
          {cell('شهرستان :', party.county, '21%')}
          <td style={{ width: '28%' }}>
            <span className="od-label">کد پستی :</span>{' '}
            <span className="od-value" dir="ltr">
              {party.postalCode}
            </span>
          </td>
          {cell('شهر :', party.city, '30%')}
        </tr>
        <tr>
          <td colSpan={3}>
            <span className="od-label">نشانی :</span> <span className="od-value">{party.address}</span>
          </td>
          <td>
            <span className="od-label">شماره تلفن / نمابر :</span>{' '}
            <span className="od-value" dir="ltr">
              {party.phone}
            </span>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * نمای چاپی HTML سند رسمی؛ همان چیدمان PDF و برگهٔ «پیش فاکتور رسمی» (افقی).
 */
export function InvoiceDocument({ doc, missingSellerInfo, revisionLabel }: Props) {
  const columns = officialColumns(doc.currencyLabel);
  return (
    <div className="space-y-3">
      {missingSellerInfo && (
        <div className="no-print alert alert-warning">
          اطلاعات رسمی فروشنده (کد اقتصادی، شماره ثبت/ملی، نشانی یا تلفن) هنوز کامل نشده است. بخش
          «تنظیمات شرکت» را تکمیل کنید.
        </div>
      )}
      {revisionLabel && <div className="no-print alert alert-warning">{revisionLabel}</div>}

      <div className="print-area official-doc card overflow-x-auto p-4 sm:p-6">
        <div className="od-header">
          <div className="od-meta">
            <div>
              شماره سریال : <span dir="ltr">{doc.number}</span>
            </div>
            <div>
              تاریخ : <span dir="ltr">{doc.dateLabel}</span>
            </div>
          </div>
          <div className="od-title">
            <div className="od-title-main">{doc.title}</div>
            <div className="od-title-sub">{doc.seller.name}</div>
          </div>
          <div className="od-logo">
            {doc.logoDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={doc.logoDataUrl} alt="لوگوی شرکت" />
            ) : null}
          </div>
        </div>

        <PartyBlock title="مشخصات فروشنده" party={doc.seller} />
        <PartyBlock title="مشخصات خریدار" party={doc.buyer} />

        <table className="od-table od-items">
          <thead>
            <tr>
              <th colSpan={columns.length} className="od-bar">
                مشخصات کالا یا خدمات مورد معامله
              </th>
            </tr>
            <tr>
              {columns.map((col) => (
                <th key={col.key} className={`od-col-${col.key}`}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doc.rows.map((row) => (
              <tr key={row.index}>
                <td className="od-num">{row.index}</td>
                <td className="od-desc">{row.description}</td>
                <td className="od-num" dir="ltr">
                  {formatQty(row.quantity)}
                </td>
                <td className="od-center">{row.unit}</td>
                <td className="od-num" dir="ltr">
                  {formatAmount(row.unitPrice)}
                </td>
                <td className="od-num" dir="ltr">
                  {formatAmount(row.lineTotal)}
                </td>
                <td className="od-num" dir="ltr">
                  {row.lineDiscount ? formatAmount(row.lineDiscount) : ''}
                </td>
                <td className="od-num" dir="ltr">
                  {formatAmount(row.afterDiscount)}
                </td>
                <td className="od-num" dir="ltr">
                  {formatAmount(row.lineVat)}
                </td>
                <td className="od-num" dir="ltr">
                  {formatAmount(row.lineGrandTotal)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="od-total">
              <td colSpan={5} className="od-center">
                جمع کل
              </td>
              <td className="od-num" dir="ltr">
                {formatAmount(doc.totals.lineTotal)}
              </td>
              <td className="od-num" dir="ltr">
                {doc.totals.lineDiscount ? formatAmount(doc.totals.lineDiscount) : ''}
              </td>
              <td className="od-num" dir="ltr">
                {formatAmount(doc.totals.afterDiscount)}
              </td>
              <td className="od-num" dir="ltr">
                {formatAmount(doc.totals.lineVat)}
              </td>
              <td className="od-num" dir="ltr">
                {formatAmount(doc.totals.lineGrandTotal)}
              </td>
            </tr>
            {doc.adjustments.map((adj) => (
              <tr key={adj.label}>
                <td colSpan={9}>
                  {adj.label}
                  {adj.amount < 0 ? ' (کسر می‌شود)' : ''}
                </td>
                <td className="od-num" dir="ltr">
                  {formatAmount(Math.abs(adj.amount))}
                </td>
              </tr>
            ))}
            {doc.adjustments.length > 0 && (
              <tr className="od-total">
                <td colSpan={9}>مبلغ قابل پرداخت</td>
                <td className="od-num" dir="ltr">
                  {formatAmount(doc.grandTotal)}
                </td>
              </tr>
            )}
            <tr>
              <td colSpan={10}>
                <div className="od-sale">
                  <strong>شرایط و نحوه فروش :</strong>
                  <span className="od-check">{doc.saleType === 'CASH' ? '☑' : '☐'} نقدی</span>
                  <span className="od-check">{doc.saleType === 'CREDIT' ? '☑' : '☐'} غیر نقدی</span>
                  <span className="od-words">جمع کل به حروف : {doc.grandTotalInWords}</span>
                </div>
              </td>
            </tr>
          </tfoot>
        </table>

        {doc.termsLines.length > 0 && (
          <div className="od-terms">
            <strong>توضیحات :</strong> {doc.termsLines.join('   ')}
          </div>
        )}

        <div className="od-sign">
          <div>مهر و امضاء فروشنده</div>
          <div>مهر و امضاء خریدار</div>
        </div>
      </div>
    </div>
  );
}
