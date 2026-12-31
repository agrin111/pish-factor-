import { Prisma, type Quotation, type QuotationItem, type QuotationPayment } from '@prisma/client';

/**
 * تصویر کامل یک سند (سربرگ + ردیف‌ها + جمع‌ها) برای جدول QuotationRevision.
 * مبالغ Decimal به رشته و تاریخ‌ها به ISO تبدیل می‌شوند تا JSON بی‌خطا باشد.
 */
export interface QuotationSnapshot {
  version: 1;
  quotation: Record<string, unknown>;
  items: Record<string, unknown>[];
  /** واریزی‌ها (از نسخهٔ ۱.۲) */
  payments?: Record<string, unknown>[];
}

/** ستون‌های JSON سند که باید در تصویر بمانند */
const JSON_QUOTATION_FIELDS = ['bankSnapshot', 'contracting'] as const;

const DECIMAL_QUOTATION_FIELDS = [
  'vatRate',
  'itemsSubtotal',
  'itemsDiscount',
  'transportCost',
  'discountAmount',
  'vatAmount',
  'grandTotal',
  'totalWeightKg',
  'paidAmount',
  'remainingAmount',
] as const;
const DATE_QUOTATION_FIELDS = ['issueDate', 'validUntil', 'createdAt', 'updatedAt'] as const;
const DECIMAL_ITEM_FIELDS = [
  'quantity',
  'unitPrice',
  'lineTotal',
  'lineDiscount',
  'lineVat',
  'lineGrandTotal',
  'branchCount',
  'lengthMeters',
  'weightKg',
] as const;

function toPlain(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return String(value);
  return value;
}

export function buildQuotationSnapshot(
  quotation: Quotation & { items: QuotationItem[]; payments?: QuotationPayment[] },
): QuotationSnapshot {
  const { items, payments, ...header } = quotation as Quotation & {
    items: QuotationItem[];
    payments?: QuotationPayment[];
  } & Record<string, unknown>;
  const plainHeader: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(header)) {
    if ((JSON_QUOTATION_FIELDS as readonly string[]).includes(key)) {
      plainHeader[key] = value === undefined ? null : JSON.parse(JSON.stringify(value));
      continue;
    }
    if (value && typeof value === 'object' && !(value instanceof Date) && !Prisma.Decimal.isDecimal(value)) {
      continue; // روابط (customer، createdBy، ...) در تصویر ذخیره نمی‌شوند
    }
    plainHeader[key] = toPlain(value);
  }
  return {
    version: 1,
    quotation: plainHeader,
    items: [...items]
      .sort((a, b) => a.rowIndex - b.rowIndex)
      .map((item) => {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(item)) out[key] = toPlain(value);
        return out;
      }),
    payments: [...(payments ?? [])]
      .sort((a, b) => a.rowIndex - b.rowIndex)
      .map((payment) => {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(payment)) out[key] = toPlain(value);
        return out;
      }),
  };
}

/** بازسازی سند از تصویر ذخیره‌شده (برای نمایش فقط‌خواندنی، چاپ و PDF) */
export function restoreQuotationSnapshot(
  snapshot: unknown,
): (Quotation & { items: QuotationItem[]; payments: QuotationPayment[] }) | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const data = snapshot as Partial<QuotationSnapshot>;
  if (!data.quotation || !Array.isArray(data.items)) return null;

  const header: Record<string, unknown> = {
    docType: 'PROFORMA',
    saleType: 'CASH',
    itemsDiscount: '0',
    customerMobile: '',
    customerProvince: null,
    customerCounty: null,
    customerPostalCode: null,
    bankAccountId: null,
    bankSnapshot: null,
    contracting: null,
    paidAmount: '0',
    remainingAmount: data.quotation?.grandTotal ?? '0',
    ...data.quotation,
  };
  for (const field of DECIMAL_QUOTATION_FIELDS) {
    header[field] = new Prisma.Decimal(String(header[field] ?? 0));
  }
  for (const field of DATE_QUOTATION_FIELDS) {
    header[field] = new Date(String(header[field] ?? new Date().toISOString()));
  }

  const items = data.items.map((raw) => {
    const item: Record<string, unknown> = {
      lineDiscount: '0',
      lineVat: '0',
      branchCount: null,
      lengthMeters: null,
      lineKind: 'GOODS',
      productCode: null,
      shipDate: null,
      remark: null,
      ...raw,
    };
    if (item.lineGrandTotal === undefined || item.lineGrandTotal === null) {
      item.lineGrandTotal = item.lineTotal ?? '0';
    }
    for (const field of DECIMAL_ITEM_FIELDS) {
      const value = item[field];
      if ((field === 'branchCount' || field === 'lengthMeters') && (value === null || value === undefined)) {
        item[field] = null;
        continue;
      }
      item[field] = new Prisma.Decimal(String(value ?? 0));
    }
    return item as unknown as QuotationItem;
  });

  const payments = (Array.isArray(data.payments) ? data.payments : []).map((raw) => ({
    ...raw,
    amount: new Prisma.Decimal(String(raw.amount ?? 0)),
    createdAt: new Date(String(raw.createdAt ?? new Date().toISOString())),
  })) as unknown as QuotationPayment[];

  return { ...(header as unknown as Quotation), items, payments };
}
