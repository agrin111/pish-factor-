/**
 * قالب‌بندی چاپی سند رسمی (PDF، چاپ HTML و اکسل): ارقام لاتین با جداکنندهٔ هزارگان،
 * مثل برگهٔ اکسل شرکت. مقدار اعشاری (مثل 113.5) هرگز گرد نمی‌شود.
 */
type NumLike = { toString(): string } | number | string | null | undefined;

function toNum(value: NumLike): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/** مبلغ: عدد صحیح با جداکنندهٔ هزارگان (2,858,367,600) */
export function formatAmount(value: NumLike): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(toNum(value)));
}

/** مقدار: تا ۳ رقم اعشار، بدون گرد کردن به عدد صحیح (113.5) */
export function formatQty(value: NumLike): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(toNum(value));
}

export interface DescribableLine {
  productName: string;
  branchCount?: NumLike;
  lengthMeters?: NumLike;
}

/** شرح چاپی ردیف: «پرفیل 120*120*3 — 115 شاخه 12 متری» */
export function lineDescription(item: DescribableLine): string {
  const branch = toNum(item.branchCount ?? 0);
  const length = toNum(item.lengthMeters ?? 0);
  const extras: string[] = [];
  if (branch > 0) extras.push(`${formatQty(branch)} شاخه`);
  if (length > 0) extras.push(`${formatQty(length)} متری`);
  const name = String(item.productName ?? '').trim();
  return extras.length ? `${name} — ${extras.join(' ')}` : name;
}
