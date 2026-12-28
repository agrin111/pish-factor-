import type { CompanySettings, Quotation, QuotationItem } from '@prisma/client';
import { DOC_TYPE_LABEL, SALE_TYPE_LABEL, UNIT_LABEL } from '@/lib/labels';
import { amountInWords } from '@/lib/format';
import { formatJalali, toEnglishDigits } from '@/lib/jalali';
import { resolveLetterhead } from '@/lib/settings';
import { lineDescription } from '@/lib/invoice-format';

/**
 * مدل مشترک سند رسمی (برگهٔ «پیش فاکتور رسمی» اکسل) برای PDF، چاپ HTML و خروجی اکسل.
 * همهٔ جمع‌ها از ردیف‌های ذخیره‌شده و روی «همهٔ» ردیف‌ها محاسبه می‌شوند.
 */
export interface OfficialParty {
  name: string;
  economicCode: string;
  nationalId: string;
  province: string;
  county: string;
  city: string;
  postalCode: string;
  address: string;
  phone: string;
}

export interface OfficialRow {
  index: number;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
  lineDiscount: number;
  afterDiscount: number;
  lineVat: number;
  lineGrandTotal: number;
}

export interface OfficialAdjustment {
  label: string;
  amount: number;
}

export interface OfficialDocument {
  title: string;
  docType: Quotation['docType'];
  number: string;
  dateLabel: string;
  currencyLabel: string;
  logoDataUrl: string | null;
  seller: OfficialParty;
  buyer: OfficialParty;
  rows: OfficialRow[];
  totals: {
    lineTotal: number;
    lineDiscount: number;
    afterDiscount: number;
    lineVat: number;
    lineGrandTotal: number;
  };
  /** ردیف‌های خارج از فرم رسمی (هزینه حمل، تخفیف کلی، مالیات اسناد قدیمی) */
  adjustments: OfficialAdjustment[];
  grandTotal: number;
  grandTotalInWords: string;
  saleType: Quotation['saleType'];
  saleTypeLabel: string;
  includeVat: boolean;
  vatRate: number;
  termsLines: string[];
}

export const OFFICIAL_COLUMNS = [
  { key: 'index', label: 'ردیف' },
  { key: 'description', label: 'شرح کالا یا خدمات' },
  { key: 'quantity', label: 'تعداد/مقدار' },
  { key: 'unit', label: 'واحد' },
  { key: 'unitPrice', label: 'مبلغ واحد (ریال)' },
  { key: 'lineTotal', label: 'مبلغ کل (ریال)' },
  { key: 'lineDiscount', label: 'مبلغ تخفیف' },
  { key: 'afterDiscount', label: 'مبلغ کل پس از تخفیف (ریال)' },
  { key: 'lineVat', label: 'جمع مالیات و عوارض (ریال)' },
  { key: 'lineGrandTotal', label: 'جمع مبلغ کل بعلاوه جمع مالیات و عوارض (ریال)' },
] as const;

/** برچسب ستون‌ها با واحد پول سند (ریال یا تومان) */
export function officialColumns(currencyLabel: string) {
  return OFFICIAL_COLUMNS.map((col) => ({
    ...col,
    label: col.label.replace('(ریال)', `(${currencyLabel})`),
  }));
}

const num = (value: { toString(): string } | number | null | undefined) => {
  if (value === null || value === undefined) return 0;
  const n = Number(value.toString());
  return Number.isFinite(n) ? n : 0;
};

const s = (value: string | null | undefined) => (value ?? '').trim();

export function splitTermsLines(text: string | null | undefined): string[] {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function buildOfficialDocument(
  quotation: Quotation & { items: QuotationItem[] },
  company: CompanySettings,
): OfficialDocument {
  const letterhead = resolveLetterhead(company, quotation.letterheadType ?? 'MAIN');
  const currencyLabel = quotation.currency === 'TOMAN' ? 'تومان' : 'ریال';

  const rows: OfficialRow[] = [...quotation.items]
    .sort((a, b) => a.rowIndex - b.rowIndex)
    .map((item, idx) => {
      const lineTotal = num(item.lineTotal);
      const lineDiscount = num(item.lineDiscount);
      const lineVat = num(item.lineVat);
      const afterDiscount = lineTotal - lineDiscount;
      const storedGrand = num(item.lineGrandTotal);
      return {
        index: idx + 1,
        description: lineDescription({
          productName: [item.productName, item.specs, item.size].filter((p) => p && p.trim()).join(' '),
          branchCount: item.branchCount,
          lengthMeters: item.lengthMeters,
        }),
        quantity: num(item.quantity),
        unit: UNIT_LABEL[item.unit] ?? '',
        unitPrice: num(item.unitPrice),
        lineTotal,
        lineDiscount,
        afterDiscount,
        lineVat,
        lineGrandTotal: storedGrand || afterDiscount + lineVat,
      };
    });

  const sum = (pick: (row: OfficialRow) => number) => rows.reduce((acc, row) => acc + pick(row), 0);
  const totals = {
    lineTotal: sum((r) => r.lineTotal),
    lineDiscount: sum((r) => r.lineDiscount),
    afterDiscount: sum((r) => r.afterDiscount),
    lineVat: sum((r) => r.lineVat),
    lineGrandTotal: sum((r) => r.lineGrandTotal),
  };

  const grandTotal = num(quotation.grandTotal);
  const transport = num(quotation.transportCost);
  const headerDiscount = num(quotation.discountAmount);
  const adjustments: OfficialAdjustment[] = [];
  if (transport > 0) adjustments.push({ label: 'هزینه حمل', amount: transport });
  if (headerDiscount > 0) adjustments.push({ label: 'تخفیف کلی', amount: -headerDiscount });
  const other = grandTotal - totals.lineGrandTotal - transport + headerDiscount;
  if (Math.abs(other) >= 1) {
    adjustments.push({ label: 'مالیات و عوارض (محاسبهٔ کلی سند قدیمی)', amount: other });
  }

  const sellerPhone = [letterhead.phone, letterhead.secondaryPhone].filter(Boolean).join(' - ');

  return {
    title: DOC_TYPE_LABEL[quotation.docType ?? 'PROFORMA'],
    docType: quotation.docType ?? 'PROFORMA',
    number: quotation.number,
    dateLabel: toEnglishDigits(formatJalali(quotation.issueDate)),
    currencyLabel,
    logoDataUrl: letterhead.logoDataUrl,
    seller: {
      name: s(letterhead.companyName),
      economicCode: s(letterhead.economicCode),
      nationalId: [letterhead.registrationNo, letterhead.nationalId].filter(Boolean).join(' / '),
      province: s(letterhead.province),
      county: s(letterhead.county),
      city: s(letterhead.city),
      postalCode: s(letterhead.postalCode),
      address: s(letterhead.address),
      phone: sellerPhone,
    },
    buyer: {
      name: s(quotation.customerName),
      economicCode: s(quotation.customerEconomicCode),
      nationalId: s(quotation.customerNationalId),
      province: s(quotation.customerProvince),
      county: s(quotation.customerCounty),
      city: s(quotation.customerCity),
      postalCode: s(quotation.customerPostalCode),
      address: s(quotation.customerAddress),
      phone: [quotation.customerPhone, quotation.customerMobile].filter((p) => p && p.trim()).join(' - '),
    },
    rows,
    totals,
    adjustments,
    grandTotal,
    grandTotalInWords: amountInWords(grandTotal, quotation.currency),
    saleType: quotation.saleType ?? 'CASH',
    saleTypeLabel: SALE_TYPE_LABEL[quotation.saleType ?? 'CASH'],
    includeVat: quotation.includeVat,
    vatRate: num(quotation.vatRate),
    termsLines: splitTermsLines(quotation.notes),
  };
}
