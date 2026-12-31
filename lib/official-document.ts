import type { CompanySettings, Quotation, QuotationItem, QuotationPayment } from '@prisma/client';
import { DOC_TYPE_LABEL, SALE_TYPE_LABEL, UNIT_LABEL } from '@/lib/labels';
import { amountInWords } from '@/lib/format';
import { formatJalali, toEnglishDigits } from '@/lib/jalali';
import { resolveLetterhead } from '@/lib/settings';
import { lineDescription } from '@/lib/invoice-format';
import { columnLabel, docSpec, type ColumnKey, type DocTypeSpec, type LineKindKey } from '@/lib/doc-types';
import { bankLine, readBankSnapshot, type BankSnapshot } from '@/lib/bank-accounts';
import {
  computeContracting,
  type ContractingInput,
  type ContractingResult,
} from '@/lib/doc-calc';

/**
 * مدل مشترک سند برای PDF، چاپ HTML و خروجی اکسل — برای همهٔ انواع سند قالب اکسل شرکت.
 * ستون‌ها و ردیف‌های پایانی از مشخصات نوع سند (lib/doc-types.ts) می‌آیند.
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
  productCode: string;
  shipDate: string;
  remark: string;
  kind: LineKindKey;
}

export interface OfficialAdjustment {
  label: string;
  amount: number;
}

/** ردیف‌های پایانی صورتحساب‌ها: جمع کل، ارزش افزوده، واریزی، مانده */
export interface SummaryLine {
  key: 'subtotal' | 'vat' | 'total' | 'paid' | 'remaining';
  label: string;
  amount: number;
  strong?: boolean;
}

export interface OfficialPayment {
  index: number;
  date: string;
  amount: number;
  note: string;
}

export interface OfficialDocument {
  spec: DocTypeSpec;
  title: string;
  docType: Quotation['docType'];
  number: string;
  dateLabel: string;
  currencyLabel: string;
  logoDataUrl: string | null;
  stampDataUrl: string | null;
  seller: OfficialParty;
  /** زیرعنوان شرکت (برگه‌های ساده: «پیمانکاری . تامین و عرضه ...») */
  sellerSubtitle: string;
  buyer: OfficialParty;
  columns: { key: ColumnKey; label: string }[];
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
  summary: SummaryLine[];
  payments: OfficialPayment[];
  grandTotal: number;
  grandTotalInWords: string;
  paidAmount: number;
  remainingAmount: number;
  saleType: Quotation['saleType'];
  saleTypeLabel: string;
  includeVat: boolean;
  vatRate: number;
  termsLines: string[];
  bank: BankSnapshot | null;
  bankText: string;
  contracting: { input: ContractingInput; result: ContractingResult } | null;
}

export const OFFICIAL_COLUMNS = docSpec('PROFORMA').columns.map((key) => ({
  key,
  label: columnLabel(key, 'ریال', docSpec('PROFORMA')),
}));

/** برچسب ستون‌های پیش فاکتور رسمی با واحد پول سند (ریال یا تومان) */
export function officialColumns(currencyLabel: string, spec: DocTypeSpec = docSpec('PROFORMA')) {
  return spec.columns.map((key) => ({ key, label: columnLabel(key, currencyLabel, spec) }));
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

export function readContracting(value: unknown): ContractingInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Partial<ContractingInput>;
  if (!Array.isArray(v.sections)) return null;
  return {
    sections: v.sections.map((section) => ({
      title: String(section?.title ?? ''),
      rows: Array.isArray(section?.rows) ? section.rows : [],
    })),
    servicePricePerKg: v.servicePricePerKg ?? 0,
    paintPricePerMeter: v.paintPricePerMeter ?? 0,
  };
}

export function buildOfficialDocument(
  quotation: Quotation & { items: QuotationItem[]; payments?: QuotationPayment[] },
  company: CompanySettings,
): OfficialDocument {
  const spec = docSpec(quotation.docType);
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
      const kind = ((item as { lineKind?: LineKindKey }).lineKind ?? 'GOODS') as LineKindKey;
      return {
        index: idx + 1,
        description: lineDescription({
          productName: [item.productName, item.specs, item.size].filter((p) => p && p.trim()).join(' '),
          branchCount: item.branchCount,
          lengthMeters: item.lengthMeters,
        }),
        quantity: num(item.quantity),
        // ردیف‌های کرایه بار و باسکول در قالب واحد ندارند
        unit: kind === 'FREIGHT' || kind === 'WEIGHBRIDGE' ? '' : (UNIT_LABEL[item.unit] ?? ''),
        unitPrice: num(item.unitPrice),
        lineTotal,
        lineDiscount,
        afterDiscount,
        lineVat,
        lineGrandTotal: storedGrand || afterDiscount + lineVat,
        productCode: s(item.productCode),
        shipDate: s(item.shipDate),
        remark: s(item.remark),
        kind,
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
  const docVat = num(quotation.vatAmount);
  const adjustments: OfficialAdjustment[] = [];
  const contractingInput = spec.contracting ? readContracting(quotation.contracting) : null;

  if (!spec.contracting) {
    if (transport > 0) adjustments.push({ label: 'هزینه حمل', amount: transport });
    if (headerDiscount > 0) adjustments.push({ label: 'تخفیف کلی', amount: -headerDiscount });
    const vatOutsideLines = spec.vatMode === 'document' ? docVat : 0;
    const other = grandTotal - totals.lineGrandTotal - vatOutsideLines - transport + headerDiscount;
    if (Math.abs(other) >= 1) {
      adjustments.push({ label: 'مالیات و عوارض (محاسبهٔ کلی سند قدیمی)', amount: other });
    }
  }

  const payments: OfficialPayment[] = [...(quotation.payments ?? [])]
    .sort((a, b) => a.rowIndex - b.rowIndex)
    .map((p, idx) => ({ index: idx + 1, date: s(p.paidAt), amount: num(p.amount), note: s(p.note) }));
  const paidAmount = spec.payments ? payments.reduce((acc, p) => acc + p.amount, 0) : 0;
  const remainingAmount = grandTotal - paidAmount;

  // ردیف‌های پایانی صورتحساب چندمرحله‌ای / صورت وضعیت (جمع کل، ارزش افزوده، واریزی، مانده)
  const summary: SummaryLine[] = [];
  if (spec.payments || spec.vatMode === 'document') {
    summary.push({ key: 'subtotal', label: 'جمع کل', amount: totals.afterDiscount, strong: true });
    summary.push({ key: 'vat', label: 'ارزش افزوده', amount: docVat });
    if (docVat > 0) summary.push({ key: 'total', label: 'جمع کل با ارزش افزوده', amount: totals.afterDiscount + docVat });
    if (spec.payments) {
      summary.push({ key: 'paid', label: 'واریزی', amount: paidAmount });
      summary.push({ key: 'remaining', label: 'مانده', amount: remainingAmount, strong: true });
    }
  }

  const sellerPhone = [letterhead.phone, letterhead.secondaryPhone].filter(Boolean).join(' - ');
  const bank = spec.showsBank ? readBankSnapshot(quotation.bankSnapshot) : null;

  return {
    spec,
    title: spec.title,
    docType: quotation.docType ?? 'PROFORMA',
    number: quotation.number,
    dateLabel: toEnglishDigits(formatJalali(quotation.issueDate)),
    currencyLabel,
    logoDataUrl: letterhead.logoDataUrl,
    stampDataUrl: company.stampDataUrl ?? null,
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
    sellerSubtitle: s(letterhead.subtitle),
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
    columns: officialColumns(currencyLabel, spec),
    rows,
    totals,
    adjustments,
    summary,
    payments: spec.payments ? payments : [],
    grandTotal,
    grandTotalInWords: amountInWords(grandTotal, quotation.currency),
    paidAmount,
    remainingAmount,
    saleType: quotation.saleType ?? 'CASH',
    saleTypeLabel: SALE_TYPE_LABEL[quotation.saleType ?? 'CASH'],
    includeVat: quotation.includeVat,
    vatRate: num(quotation.vatRate),
    termsLines: spec.showsTerms ? splitTermsLines(quotation.notes) : [],
    bank,
    bankText: bank ? bankLine(bank, spec.payments ? 'مانده حساب' : 'مبلغ فاکتور') : '',
    contracting: contractingInput
      ? { input: contractingInput, result: computeContracting(contractingInput) }
      : null,
  };
}

/** نام کوتاه نوع سند (برای فهرست‌ها و گزارش) */
export function docTypeLabel(docType: Quotation['docType']): string {
  return DOC_TYPE_LABEL[docType] ?? 'سند';
}

/** مقدار نمایشی یک خانهٔ جدول (مشترک بین HTML و PDF) */
export function cellDisplay(
  row: OfficialRow,
  key: ColumnKey,
  fmt: { amount: (n: number) => string; qty: (n: number) => string },
): string {
  switch (key) {
    case 'index':
      return String(row.index);
    case 'productCode':
      return row.productCode;
    case 'shipDate':
      return row.shipDate;
    case 'description':
      return row.description;
    case 'quantity':
      return row.quantity ? fmt.qty(row.quantity) : '';
    case 'unit':
      return row.unit;
    case 'unitPrice':
      return fmt.amount(row.unitPrice);
    case 'lineTotal':
      return fmt.amount(row.lineTotal);
    case 'lineDiscount':
      return row.lineDiscount ? fmt.amount(row.lineDiscount) : '';
    case 'afterDiscount':
      return fmt.amount(row.afterDiscount);
    case 'lineVat':
      return fmt.amount(row.lineVat);
    case 'lineGrandTotal':
      return fmt.amount(row.lineGrandTotal);
    case 'remark':
      return row.remark;
  }
}

/** مقدار ردیف «جمع کل» برای یک ستون (فقط ستون‌های مبلغ کل؛ مبلغ واحد جمع زده نمی‌شود) */
export function totalDisplay(doc: OfficialDocument, key: ColumnKey, amount: (n: number) => string): string | null {
  switch (key) {
    case 'lineTotal':
      return amount(doc.totals.lineTotal);
    case 'lineDiscount':
      return doc.totals.lineDiscount ? amount(doc.totals.lineDiscount) : '';
    case 'afterDiscount':
      return amount(doc.totals.afterDiscount);
    case 'lineVat':
      return amount(doc.totals.lineVat);
    case 'lineGrandTotal':
      return amount(doc.totals.lineGrandTotal);
    default:
      return null;
  }
}
