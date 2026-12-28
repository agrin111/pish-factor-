/**
 * نسخهٔ سبک (بدون Prisma) محاسبات پیش‌فاکتور برای فرم سمت کاربر.
 * همان فرمول lib/money.ts → computeTotals را با عدد معمولی پیاده می‌کند؛
 * سرور همیشه با Decimal دوباره محاسبه می‌کند.
 */
export interface ClientLineInput {
  quantity: number;
  unitPrice: number;
  lineDiscount?: number;
}

export interface ClientLineTotals {
  lineTotal: number;
  lineDiscount: number;
  afterDiscount: number;
  lineVat: number;
  lineGrandTotal: number;
}

/** گرد کردن نیم به بالا (مطابق ROUND_HALF_UP) */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

export function computeClientLine(
  item: ClientLineInput,
  includeVat: boolean,
  vatRate: number,
): ClientLineTotals {
  const lineTotal = roundHalfUp((item.quantity || 0) * (item.unitPrice || 0));
  const lineDiscount = Math.min(Math.max(0, roundHalfUp(item.lineDiscount || 0)), Math.max(0, lineTotal));
  const afterDiscount = lineTotal - lineDiscount;
  const lineVat = includeVat ? roundHalfUp((Math.max(0, afterDiscount) * (vatRate || 0)) / 100) : 0;
  return { lineTotal, lineDiscount, afterDiscount, lineVat, lineGrandTotal: afterDiscount + lineVat };
}

export function computeClientTotals(input: {
  items: ClientLineInput[];
  includeVat: boolean;
  vatRate: number;
  transportCost?: number;
  discountAmount?: number;
}) {
  const lines = input.items.map((item) => computeClientLine(item, input.includeVat, input.vatRate));
  const sum = (pick: (line: ClientLineTotals) => number) =>
    lines.reduce((acc, line) => acc + pick(line), 0);
  const transport = Math.max(0, roundHalfUp(input.transportCost ?? 0));
  const discount = Math.max(0, roundHalfUp(input.discountAmount ?? 0));
  const itemsSubtotal = sum((l) => l.lineTotal);
  const itemsDiscount = sum((l) => l.lineDiscount);
  const netSubtotal = sum((l) => l.afterDiscount);
  const vatAmount = sum((l) => l.lineVat);
  const grandTotal = Math.max(0, sum((l) => l.lineGrandTotal) + transport - discount);
  return { lines, itemsSubtotal, itemsDiscount, netSubtotal, vatAmount, transport, discount, grandTotal };
}
