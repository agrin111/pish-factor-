import { Prisma } from '@prisma/client';
import {
  amountInWords,
  formatCurrency as formatCurrencyValue,
  formatNumber as formatNumberValue,
  numberToPersianWords,
} from '@/lib/format';

export { amountInWords, numberToPersianWords };
export const CURRENCY_LABEL = { TOMAN: 'تومان', RIAL: 'ریال' } as Record<string, string>;

export type DecimalInput = Prisma.Decimal | string | number | null | undefined;

export function dec(value: DecimalInput): Prisma.Decimal {
  if (value === null || value === undefined || value === '') return new Prisma.Decimal(0);
  try {
    return new Prisma.Decimal(value as Prisma.Decimal.Value);
  } catch {
    return new Prisma.Decimal(0);
  }
}

/** گرد کردن مبالغ به نزدیک‌ترین عدد صحیح (تومان/ریال). */
export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
}

export function roundQty(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
}

export interface TotalsLineInput {
  quantity: DecimalInput;
  unitPrice: DecimalInput;
  /** مبلغ تخفیف ردیف (اختیاری) */
  lineDiscount?: DecimalInput;
}

export interface TotalsInput {
  items: TotalsLineInput[];
  includeVat: boolean;
  vatRate: DecimalInput;
  transportCost: DecimalInput;
  discountAmount: DecimalInput;
}

export interface LineTotals {
  /** مبلغ کل = مقدار × مبلغ واحد */
  lineTotal: Prisma.Decimal;
  /** مبلغ تخفیف (حداکثر برابر مبلغ کل) */
  lineDiscount: Prisma.Decimal;
  /** مبلغ کل پس از تخفیف */
  afterDiscount: Prisma.Decimal;
  /** جمع مالیات و عوارض */
  lineVat: Prisma.Decimal;
  /** جمع مبلغ کل بعلاوه مالیات و عوارض */
  lineGrandTotal: Prisma.Decimal;
}

export interface TotalsResult {
  lines: LineTotals[];
  /** جمع «مبلغ کل» همهٔ ردیف‌ها */
  itemsSubtotal: Prisma.Decimal;
  /** جمع تخفیف‌های ردیفی */
  itemsDiscount: Prisma.Decimal;
  /** جمع «مبلغ کل پس از تخفیف» */
  netSubtotal: Prisma.Decimal;
  transportCost: Prisma.Decimal;
  /** تخفیف کلی سند (قدیمی؛ پیش‌فرض صفر) */
  discountAmount: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  /** جمع مالیات و عوارض همهٔ ردیف‌ها */
  vatAmount: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
  itemCount: number;
}

/** محاسبهٔ یک ردیف مطابق ستون‌های پیش‌فاکتور رسمی. */
export function computeLine(
  item: TotalsLineInput,
  includeVat: boolean,
  vatRate: DecimalInput,
): LineTotals {
  const lineTotal = roundMoney(dec(item.quantity).mul(dec(item.unitPrice)));
  const rawDiscount = roundMoney(Prisma.Decimal.max(0, dec(item.lineDiscount)));
  const lineDiscount = Prisma.Decimal.min(rawDiscount, Prisma.Decimal.max(0, lineTotal));
  const afterDiscount = lineTotal.sub(lineDiscount);
  const lineVat = includeVat
    ? roundMoney(Prisma.Decimal.max(0, afterDiscount).mul(dec(vatRate).toDecimalPlaces(2)).div(100))
    : new Prisma.Decimal(0);
  return {
    lineTotal,
    lineDiscount,
    afterDiscount,
    lineVat,
    lineGrandTotal: afterDiscount.add(lineVat),
  };
}

/**
 * فرمول مصوب محاسبات مالی (مطابق برگهٔ «پیش فاکتور رسمی»):
 *   مبلغ کل ردیف          = مقدار × مبلغ واحد
 *   پس از تخفیف           = مبلغ کل − مبلغ تخفیف ردیف
 *   مالیات و عوارض ردیف   = گرد(پس از تخفیف × نرخ ÷ ۱۰۰)   (فقط وقتی مالیات اعمال شود)
 *   جمع کل ردیف           = پس از تخفیف + مالیات
 *   جمع کل سند            = مجموع «جمع کل» همهٔ ردیف‌ها (همیشه همهٔ ردیف‌ها)
 *                           + هزینه حمل − تخفیف کلی (هر دو پیش‌فرض صفر و خارج از فرم رسمی)
 */
export function computeTotals(input: TotalsInput): TotalsResult {
  const vatRate = dec(input.vatRate).toDecimalPlaces(2);
  const lines = input.items.map((item) => computeLine(item, input.includeVat, vatRate));

  const sum = (pick: (line: LineTotals) => Prisma.Decimal) =>
    lines.reduce((acc, line) => acc.add(pick(line)), new Prisma.Decimal(0));

  const itemsSubtotal = sum((line) => line.lineTotal);
  const itemsDiscount = sum((line) => line.lineDiscount);
  const netSubtotal = sum((line) => line.afterDiscount);
  const vatAmount = sum((line) => line.lineVat);
  const linesGrand = sum((line) => line.lineGrandTotal);

  const transportCost = roundMoney(Prisma.Decimal.max(0, dec(input.transportCost)));
  const discountAmount = roundMoney(Prisma.Decimal.max(0, dec(input.discountAmount)));

  const grandTotal = roundMoney(
    Prisma.Decimal.max(0, linesGrand.add(transportCost).sub(discountAmount)),
  );

  return {
    lines,
    itemsSubtotal,
    itemsDiscount,
    netSubtotal,
    transportCost,
    discountAmount,
    vatRate,
    vatAmount,
    grandTotal,
    itemCount: input.items.length,
  };
}

export function formatNumber(value: DecimalInput, maxFractionDigits = 3): string {
  return formatNumberValue(value?.toString() ?? 0, maxFractionDigits);
}

export function formatCurrency(value: DecimalInput, currency: string): string {
  return formatCurrencyValue(Math.round(Number(roundMoney(dec(value)).toString())), currency);
}
