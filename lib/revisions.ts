import { Prisma, type Quotation, type QuotationItem } from '@prisma/client';

/**
 * تصویر کامل یک سند (سربرگ + ردیف‌ها + جمع‌ها) برای جدول QuotationRevision.
 * مبالغ Decimal به رشته و تاریخ‌ها به ISO تبدیل می‌شوند تا JSON بی‌خطا باشد.
 */
export interface QuotationSnapshot {
  version: 1;
  quotation: Record<string, unknown>;
  items: Record<string, unknown>[];
}

const DECIMAL_QUOTATION_FIELDS = [
  'vatRate',
  'itemsSubtotal',
  'itemsDiscount',
  'transportCost',
  'discountAmount',
  'vatAmount',
  'grandTotal',
  'totalWeightKg',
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
  quotation: Quotation & { items: QuotationItem[] },
): QuotationSnapshot {
  const { items, ...header } = quotation as Quotation & { items: QuotationItem[] } & Record<string, unknown>;
  const plainHeader: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(header)) {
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
  };
}

/** بازسازی سند از تصویر ذخیره‌شده (برای نمایش فقط‌خواندنی، چاپ و PDF) */
export function restoreQuotationSnapshot(
  snapshot: unknown,
): (Quotation & { items: QuotationItem[] }) | null {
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

  return { ...(header as unknown as Quotation), items };
}
