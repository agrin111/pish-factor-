/**
 * محاسبات مالی همهٔ انواع سند، دقیقاً مطابق فرمول‌های برگه‌های قالب اکسل،
 * با حساب صحیح (BigInt با ۶ رقم اعشار ثابت) تا هیچ خطای ممیز شناور پیش نیاید.
 * همهٔ مبالغ خروجی ریال صحیح هستند (گرد کردن نیم به بالا)؛ مقدار و وزن تا ۳ رقم اعشار.
 *
 * فرمول‌ها (ستون‌ها با نام برگهٔ اکسل):
 *  پیش فاکتور رسمی / فاکتور فروش رسمی / خدمات:
 *    مبلغ کل = تعداد × مبلغ واحد · پس از تخفیف = مبلغ کل − تخفیف
 *    مالیات و عوارض = گرد(پس از تخفیف × نرخ ٪) · جمع کل ردیف = پس از تخفیف + مالیات
 *  صورت حساب غیررسمی (Sheet3): مالیات صفر؛ ردیف‌های جانبی کرایه بار (۱ × مبلغ)،
 *    باسکول (۱ × مبلغ) و بارگیری (وزن کیلوگرم × نرخ هر کیلو) مثل بقیهٔ ردیف‌ها جمع می‌شوند.
 *  صورتحساب چندمرحله‌ای / صورت وضعیت: جمع کل = Σ(تعداد × مبلغ واحد)؛
 *    ارزش افزوده = گرد(جمع کل × نرخ ٪) در صورت اعمال؛ مانده = جمع کل + ارزش افزوده − Σ واریزی‌ها.
 *  صورت وضعیت پیمانکاری (Sheet4): به computeContracting نگاه کنید.
 */
import type { VatMode } from '@/lib/doc-types';

const SCALE = 6;
const ONE = 10n ** BigInt(SCALE);

export type NumIn = number | string | { toString(): string } | null | undefined;

/** تبدیل ورودی (عدد، رشته با ارقام فارسی/جداکننده، Decimal) به عدد ثابت‌ممیز */
export function fx(value: NumIn): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0n;
    text = Math.abs(value) < 1e-6 ? '0' : value.toFixed(SCALE);
  } else {
    text = String(value);
  }
  text = text
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[,\u066C\u060C\s]/g, '')
    .replace(/\u066B/g, '.');
  const m = text.match(/^(-?)(\d*)(?:\.(\d*))?$/);
  if (!m) return 0n;
  const [, sign, intPart, fracPart = ''] = m;
  const frac = (fracPart + '0'.repeat(SCALE + 1)).slice(0, SCALE + 1);
  let scaled = BigInt(intPart || '0') * ONE + BigInt(frac.slice(0, SCALE));
  if (Number(frac[SCALE]) >= 5) scaled += 1n; // گرد کردن رقم هفتم
  return sign === '-' ? -scaled : scaled;
}

/** تقسیم با گرد کردن نیم به بالا (برای اعداد منفی متقارن) */
function divRound(a: bigint, b: bigint): bigint {
  if (b === 0n) return 0n;
  const neg = a < 0n !== b < 0n;
  const absA = a < 0n ? -a : a;
  const absB = b < 0n ? -b : b;
  const q = (absA * 2n + absB) / (absB * 2n);
  return neg ? -q : q;
}

function mul(a: bigint, b: bigint): bigint {
  return divRound(a * b, ONE);
}

/** گرد کردن به n رقم اعشار (در همان مقیاس ثابت) */
function roundTo(a: bigint, digits: number): bigint {
  const unit = 10n ** BigInt(SCALE - digits);
  return divRound(a, unit) * unit;
}

/** ثابت‌ممیز → عدد جاوااسکریپت (برای مقادیر صحیح ریالی یا مقادیر ۳ رقم اعشار امن است) */
export function toNum(a: bigint): number {
  const neg = a < 0n;
  const abs = neg ? -a : a;
  const intPart = abs / ONE;
  const frac = (abs % ONE).toString().padStart(SCALE, '0').replace(/0+$/, '');
  const n = Number(`${intPart}${frac ? `.${frac}` : ''}`);
  return neg ? -n : n;
}

/** مبلغ ریالی صحیح (گرد نیم به بالا) */
export function rial(value: NumIn): number {
  return toNum(roundTo(fx(value), 0));
}

/** حاصل‌ضرب گردشده به ریال صحیح: گرد(a × b) */
export function mulRial(a: NumIn, b: NumIn): number {
  return toNum(roundTo(mul(fx(a), fx(b)), 0));
}

/** گرد(مبلغ × نرخ ÷ ۱۰۰) */
export function percentRial(amount: NumIn, rate: NumIn): number {
  return toNum(roundTo(divRound(fx(amount) * fx(rate), 100n * ONE), 0));
}

/** حاصل‌ضرب با ۳ رقم اعشار (وزن، طول) */
export function mul3(a: NumIn, b: NumIn): number {
  return toNum(roundTo(mul(fx(a), fx(b)), 3));
}

export function sum3(values: NumIn[]): number {
  return toNum(roundTo(values.reduce<bigint>((acc, v) => acc + fx(v), 0n), 3));
}

// ------------------------------------------------------------------ lines

export interface CalcLineInput {
  quantity: NumIn;
  unitPrice: NumIn;
  lineDiscount?: NumIn;
}

export interface CalcLine {
  lineTotal: number;
  lineDiscount: number;
  afterDiscount: number;
  lineVat: number;
  lineGrandTotal: number;
}

export interface VatSetting {
  mode: VatMode;
  include: boolean;
  rate: NumIn;
}

export function calcLine(item: CalcLineInput, vat: VatSetting): CalcLine {
  const lineTotal = mulRial(item.quantity, item.unitPrice);
  const rawDiscount = Math.max(0, rial(item.lineDiscount));
  const lineDiscount = Math.min(rawDiscount, Math.max(0, lineTotal));
  const afterDiscount = lineTotal - lineDiscount;
  const lineVat =
    vat.mode === 'line' && vat.include ? percentRial(Math.max(0, afterDiscount), vat.rate) : 0;
  return { lineTotal, lineDiscount, afterDiscount, lineVat, lineGrandTotal: afterDiscount + lineVat };
}

export interface CalcDocInput {
  items: CalcLineInput[];
  vat: VatSetting;
  transportCost?: NumIn;
  discountAmount?: NumIn;
  payments?: { amount: NumIn }[];
}

export interface CalcDoc {
  lines: CalcLine[];
  /** Σ مبلغ کل */
  itemsSubtotal: number;
  /** Σ تخفیف ردیفی */
  itemsDiscount: number;
  /** Σ پس از تخفیف */
  netSubtotal: number;
  /** مالیات و عوارض (ردیفی یا یک‌جا) */
  vatAmount: number;
  transportCost: number;
  discountAmount: number;
  /** جمع کل سند (با مالیات) */
  grandTotal: number;
  /** Σ واریزی */
  paidAmount: number;
  /** مانده = جمع کل − واریزی (منفی یعنی بستانکار) */
  remainingAmount: number;
}

export function calcDocument(input: CalcDocInput): CalcDoc {
  const lines = input.items.map((item) => calcLine(item, input.vat));
  const sum = (pick: (line: CalcLine) => number) => lines.reduce((acc, line) => acc + pick(line), 0);
  const itemsSubtotal = sum((l) => l.lineTotal);
  const itemsDiscount = sum((l) => l.lineDiscount);
  const netSubtotal = sum((l) => l.afterDiscount);
  let vatAmount = sum((l) => l.lineVat);
  if (input.vat.mode === 'document') {
    vatAmount = input.vat.include ? percentRial(Math.max(0, netSubtotal), input.vat.rate) : 0;
  }
  const transportCost = Math.max(0, rial(input.transportCost));
  const discountAmount = Math.max(0, rial(input.discountAmount));
  const grandTotal = Math.max(0, netSubtotal + vatAmount + transportCost - discountAmount);
  const paidAmount = (input.payments ?? []).reduce((acc, p) => acc + Math.max(0, rial(p.amount)), 0);
  return {
    lines,
    itemsSubtotal,
    itemsDiscount,
    netSubtotal,
    vatAmount,
    transportCost,
    discountAmount,
    grandTotal,
    paidAmount,
    remainingAmount: grandTotal - paidAmount,
  };
}

/** وزن کالاهای کیلوگرمی/تنی سند (برای مقدار ردیف «بارگیری» = وزن × نرخ هر کیلو) */
export function goodsWeightKg(
  items: { quantity: NumIn; unit: string; lineKind?: string | null }[],
): number {
  return sum3(
    items
      .filter((item) => (item.lineKind ?? 'GOODS') === 'GOODS')
      .map((item) =>
        item.unit === 'KILOGRAM' ? item.quantity : item.unit === 'TON' ? mul3(item.quantity, 1000) : 0,
      ),
  );
}

// ------------------------------------------------------------ contracting

export interface ContractingRowInput {
  description: string;
  /** نوع متریال (سایز)، مثل «ناودانی 12» */
  material?: string;
  /** دوبل / تک */
  double?: boolean;
  /** ارتفاع / طول هر قطعه (متر) */
  height?: NumIn;
  /** تعداد کل */
  count?: NumIn;
  /** وزن یک متر (کیلوگرم) */
  weightPerMeter?: NumIn;
  /** متراژ شاخه (متر)، مثلاً ۶ */
  branchLength?: NumIn;
  /** طول کل دستی (وقتی ارتفاع × تعداد معنی ندارد) */
  lengthOverride?: NumIn;
  /** وزن کل دستی */
  weightOverride?: NumIn;
}

export interface ContractingSectionInput {
  title: string;
  rows: ContractingRowInput[];
}

export interface ContractingInput {
  sections: ContractingSectionInput[];
  /** قیمت هر کیلو خدمات (آهن‌کشی / جوشکاری) بر اساس وزن */
  servicePricePerKg: NumIn;
  /** قیمت هر متر خدمات رنگ آمیزی */
  paintPricePerMeter: NumIn;
}

export interface ContractingRowResult {
  /** طول = ارتفاع × تعداد (ستون «طول») */
  length: number;
  /** وزن هر شاخه = متراژ شاخه × وزن یک متر */
  weightPerBranch: number;
  /** وزن واحد = ارتفاع × وزن یک متر × (۲ برای دوبل) */
  unitWeight: number;
  /** وزن کل = تعداد × وزن واحد؛ اگر تعداد/ارتفاع نباشد: طول × وزن یک متر */
  totalWeight: number;
}

export interface ContractingResult {
  sections: { rows: ContractingRowResult[]; weight: number }[];
  /** جمع طول همهٔ ردیف‌ها */
  totalLength: number;
  /** وزن کل آهن به کار برده شده */
  totalWeight: number;
  /** مبلغ کل خدمات وزنی = گرد(وزن کل × قیمت هر کیلو) */
  serviceAmount: number;
  /** مبلغ کل رنگ = گرد(جمع طول × قیمت هر متر رنگ) */
  paintAmount: number;
  /** مبلغ نهایی */
  finalAmount: number;
}

const has = (value: NumIn) => fx(value) !== 0n;

export function contractingRow(row: ContractingRowInput): ContractingRowResult {
  const factor = row.double ? 2 : 1;
  const length = has(row.lengthOverride)
    ? sum3([row.lengthOverride])
    : has(row.height) && has(row.count)
      ? mul3(row.height, row.count)
      : 0;
  const weightPerBranch = mul3(row.branchLength, row.weightPerMeter);
  const unitWeight = has(row.height) ? mul3(mul3(row.height, row.weightPerMeter), factor) : 0;
  let totalWeight: number;
  if (has(row.weightOverride)) totalWeight = sum3([row.weightOverride]);
  else if (has(row.count) && unitWeight > 0) totalWeight = mul3(row.count, unitWeight);
  else totalWeight = mul3(length, row.weightPerMeter);
  return { length, weightPerBranch, unitWeight, totalWeight };
}

export function computeContracting(input: ContractingInput): ContractingResult {
  const sections = input.sections.map((section) => {
    const rows = section.rows.map(contractingRow);
    return { rows, weight: sum3(rows.map((r) => r.totalWeight)) };
  });
  const totalLength = sum3(sections.flatMap((s) => s.rows.map((r) => r.length)));
  const totalWeight = sum3(sections.map((s) => s.weight));
  const serviceAmount = mulRial(totalWeight, input.servicePricePerKg);
  const paintAmount = mulRial(totalLength, input.paintPricePerMeter);
  return {
    sections,
    totalLength,
    totalWeight,
    serviceAmount,
    paintAmount,
    finalAmount: serviceAmount + paintAmount,
  };
}
