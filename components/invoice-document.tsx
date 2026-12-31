import { formatAmount, formatQty } from '@/lib/invoice-format';
import {
  cellDisplay,
  totalDisplay,
  type OfficialDocument,
  type OfficialParty,
} from '@/lib/official-document';
import { COLUMN_WEIGHT, type ColumnKey } from '@/lib/doc-types';
import { ContractingTable } from '@/components/contracting-table';

interface Props {
  doc: OfficialDocument;
  /** هشدار ناقص بودن اطلاعات فروشنده (فقط روی صفحه، نه در چاپ) */
  missingSellerInfo?: boolean;
  /** برچسب نسخهٔ قبلی (برای نمایش فقط‌خواندنی) */
  revisionLabel?: string;
}

const FMT = { amount: formatAmount, qty: formatQty };
const LTR_COLUMNS: ColumnKey[] = ['productCode', 'shipDate'];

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

/** سربرگ ساده (پیش فاکتور ساده، خدمات، صورت حساب، صورت وضعیت): نشانی شرکت و خریدار کوتاه */
function SimpleParty({ doc }: { doc: OfficialDocument }) {
  const { spec } = doc;
  return (
    <table className="od-table od-party">
      <tbody>
        <tr>
          <td colSpan={3}>
            <span className="od-value">{doc.seller.address}</span>
          </td>
          <td>
            <span className="od-label">تلفن :</span>{' '}
            <span className="od-value" dir="ltr">
              {doc.seller.phone}
            </span>
          </td>
        </tr>
        {doc.sellerSubtitle ? (
          <tr>
            <td colSpan={4} className="od-center">
              {doc.sellerSubtitle}
            </td>
          </tr>
        ) : null}
        <tr>
          <th colSpan={4} className="od-bar">
            {spec.partyTitle}
          </th>
        </tr>
        <tr>
          <td colSpan={3} style={{ width: '70%' }}>
            <span className="od-label">{spec.partyNameLabel} :</span> <span className="od-value">{doc.buyer.name}</span>
          </td>
          <td style={{ width: '30%' }}>
            <span className="od-label">تلفن :</span>{' '}
            <span className="od-value" dir="ltr">
              {doc.buyer.phone}
            </span>
          </td>
        </tr>
        <tr>
          <td colSpan={4}>
            <span className="od-label">{spec.addressLabel} :</span> <span className="od-value">{doc.buyer.address}</span>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function FormParty({ doc }: { doc: OfficialDocument }) {
  if (!doc.buyer.name && !doc.buyer.address) return null;
  return (
    <table className="od-table od-party">
      <tbody>
        <tr>
          <td style={{ width: '60%' }}>
            <span className="od-label">{doc.spec.partyNameLabel} :</span> <span className="od-value">{doc.buyer.name}</span>
          </td>
          <td>
            <span className="od-label">{doc.spec.addressLabel} :</span> <span className="od-value">{doc.buyer.address}</span>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** عرض ستون‌ها به درصد از وزن‌های نسبی */
function columnWidths(keys: ColumnKey[]): Record<string, string> {
  const total = keys.reduce((acc, key) => acc + COLUMN_WEIGHT[key], 0) || 1;
  return Object.fromEntries(keys.map((key) => [key, `${((COLUMN_WEIGHT[key] / total) * 100).toFixed(2)}%`]));
}

/**
 * نمای چاپی HTML همهٔ انواع سند؛ همان چیدمان PDF و برگه‌های قالب اکسل.
 */
export function InvoiceDocument({ doc, missingSellerInfo, revisionLabel }: Props) {
  const { spec } = doc;
  const columns = doc.columns;
  const keys = columns.map((c) => c.key);
  const widths = columnWidths(keys);
  const showLineTotals = spec.priced && !spec.payments && spec.vatMode !== 'document';
  const totalsCells = keys.map((key) => totalDisplay(doc, key, formatAmount));
  const leading = totalsCells.findIndex((v) => v !== null);
  const sellerStampIndex = spec.signatures.findIndex((label) => /فروشنده|پیمانکار/.test(label));

  return (
    <div className="space-y-3">
      {missingSellerInfo && spec.header === 'official' && (
        <div className="no-print alert alert-warning">
          اطلاعات رسمی فروشنده (کد اقتصادی، شماره ثبت/ملی، نشانی یا تلفن) هنوز کامل نشده است. بخش
          «تنظیمات شرکت» را تکمیل کنید.
        </div>
      )}
      {spec.bankDefault && !doc.bank && (
        <div className="no-print alert alert-warning">
          برای این نوع سند شمارهٔ شبا چاپ می‌شود اما هنوز حساب بانکی پیش‌فرضی در «تنظیمات ← حساب‌های بانکی»
          ثبت نشده است.
        </div>
      )}
      {revisionLabel && <div className="no-print alert alert-warning">{revisionLabel}</div>}

      <div
        className={`print-area official-doc card overflow-x-auto p-4 sm:p-6 ${
          spec.orientation === 'portrait' ? 'od-portrait' : 'od-landscape'
        }`}
        data-doc-type={doc.docType}
      >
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

        {spec.header === 'official' && (
          <>
            <PartyBlock title="مشخصات فروشنده" party={doc.seller} />
            <PartyBlock title={spec.partyTitle} party={doc.buyer} />
          </>
        )}
        {spec.header === 'simple' && <SimpleParty doc={doc} />}
        {spec.header === 'form' && <FormParty doc={doc} />}

        {doc.contracting ? (
          <ContractingTable data={doc.contracting} />
        ) : (
          <table className="od-table od-items">
            <thead>
              <tr>
                <th colSpan={columns.length} className="od-bar">
                  مشخصات کالا یا خدمات مورد معامله
                </th>
              </tr>
              <tr>
                {columns.map((col) => (
                  <th key={col.key} className={`od-col-${col.key}`} style={{ width: widths[col.key] }}>
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {doc.rows.map((row) => (
                <tr key={row.index} data-kind={row.kind}>
                  {keys.map((key) => (
                    <td
                      key={key}
                      className={key === 'description' || key === 'remark' ? 'od-desc' : 'od-num'}
                      dir={LTR_COLUMNS.includes(key) || (key !== 'description' && key !== 'remark' && key !== 'unit') ? 'ltr' : undefined}
                    >
                      {cellDisplay(row, key, FMT)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              {showLineTotals && leading > 0 && (
                <tr className="od-total">
                  <td colSpan={leading} className="od-center">
                    جمع کل
                  </td>
                  {totalsCells.slice(leading).map((value, i) => (
                    <td key={keys[leading + i]} className="od-num" dir="ltr">
                      {value ?? ''}
                    </td>
                  ))}
                </tr>
              )}
              {doc.summary.map((line) => (
                <tr key={line.key} className={line.strong ? 'od-total' : undefined}>
                  <td colSpan={columns.length - 1}>{line.label}</td>
                  <td className="od-num" dir="ltr">
                    {formatAmount(line.amount)}
                  </td>
                </tr>
              ))}
              {doc.adjustments.map((adj) => (
                <tr key={adj.label}>
                  <td colSpan={columns.length - 1}>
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
                  <td colSpan={columns.length - 1}>مبلغ قابل پرداخت</td>
                  <td className="od-num" dir="ltr">
                    {formatAmount(doc.grandTotal)}
                  </td>
                </tr>
              )}
              {spec.priced && (
                <tr>
                  <td colSpan={columns.length}>
                    <div className="od-sale">
                      {spec.saleTypeRow && (
                        <>
                          <strong>شرایط و نحوه فروش :</strong>
                          <span className="od-check">{doc.saleType === 'CASH' ? '☑' : '☐'} نقدی</span>
                          <span className="od-check">{doc.saleType === 'CREDIT' ? '☑' : '☐'} غیر نقدی</span>
                        </>
                      )}
                      <span className="od-words">
                        جمع کل به حروف : {doc.grandTotalInWords}
                      </span>
                    </div>
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
        )}

        {doc.payments.length > 0 && (
          <table className="od-table od-payments">
            <thead>
              <tr>
                <th colSpan={4} className="od-bar">
                  واریزی‌ها
                </th>
              </tr>
              <tr>
                <th style={{ width: '8%' }}>ردیف</th>
                <th style={{ width: '22%' }}>تاریخ</th>
                <th style={{ width: '30%' }}>مبلغ ({doc.currencyLabel})</th>
                <th>توضیحات</th>
              </tr>
            </thead>
            <tbody>
              {doc.payments.map((p) => (
                <tr key={p.index}>
                  <td className="od-num">{p.index}</td>
                  <td className="od-num" dir="ltr">
                    {p.date}
                  </td>
                  <td className="od-num" dir="ltr">
                    {formatAmount(p.amount)}
                  </td>
                  <td>{p.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {doc.bankText && <div className="od-terms od-bank">{doc.bankText}</div>}

        {doc.termsLines.length > 0 && (
          <div className="od-terms">
            <strong>توضیحات :</strong> {doc.termsLines.join('   ')}
          </div>
        )}

        <div className="od-sign" style={{ gridTemplateColumns: `repeat(${spec.signatures.length}, 1fr)` }}>
          {spec.signatures.map((label, i) => (
            <div key={label}>
              <div>{label}</div>
              {i === sellerStampIndex && doc.stampDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="od-stamp" src={doc.stampDataUrl} alt="مهر شرکت" />
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
