/**
 * محاسبات پیش‌فاکتور برای فرم سمت کاربر (سازگاری با نسخهٔ قبل).
 * همان lib/doc-calc.ts (حساب صحیح بدون خطای ممیز شناور) را با مالیات ردیفی صدا می‌زند؛
 * سرور همیشه دوباره محاسبه می‌کند.
 */
import { calcDocument, calcLine, rial, type CalcLine } from '@/lib/doc-calc';

export interface ClientLineInput {
  quantity: number;
  unitPrice: number;
  lineDiscount?: number;
}

export type ClientLineTotals = CalcLine;

/** گرد کردن نیم به بالا (مطابق ROUND_HALF_UP) */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return rial(value);
}

export function computeClientLine(item: ClientLineInput, includeVat: boolean, vatRate: number): ClientLineTotals {
  return calcLine(item, { mode: 'line', include: includeVat, rate: vatRate });
}

export function computeClientTotals(input: {
  items: ClientLineInput[];
  includeVat: boolean;
  vatRate: number;
  transportCost?: number;
  discountAmount?: number;
}) {
  const doc = calcDocument({
    items: input.items,
    vat: { mode: 'line', include: input.includeVat, rate: input.vatRate },
    transportCost: input.transportCost,
    discountAmount: input.discountAmount,
  });
  return {
    lines: doc.lines,
    itemsSubtotal: doc.itemsSubtotal,
    itemsDiscount: doc.itemsDiscount,
    netSubtotal: doc.netSubtotal,
    vatAmount: doc.vatAmount,
    transport: doc.transportCost,
    discount: doc.discountAmount,
    grandTotal: doc.grandTotal,
  };
}
