/** قالب شمارهٔ سریال اسناد (بدون وابستگی به دیتابیس؛ قابل استفاده در کلاینت). */
export const DEFAULT_NUMBER_PREFIX = '00g';
export const DEFAULT_NUMBER_START = 166;

/**
 * کلید شمارنده: اسنادی که پیشوند یکسان دارند یک شمارندهٔ مشترک دارند (مثل 00g برای
 * پیش فاکتور رسمی و فاکتور فروش). سری‌های تمام‌عددی (بدون پیشوند) برای هر نوع سند جدا هستند.
 */
export function sequenceKey(prefix: string, docType?: string): string {
  if (!prefix && docType) return `serial-num-${docType}`;
  return `serial-${prefix}`;
}

/** پیشوند + شماره (با صفر پیشرو در صورت تعیین طول، مثل 0071) */
export function formatSerial(prefix: string, value: number, pad = 0): string {
  const digits = String(value);
  return `${prefix}${pad > 0 ? digits.padStart(pad, '0') : digits}`;
}

export interface ParsedSerial {
  prefix: string;
  value: number;
  pad: number;
}

/**
 * تجزیهٔ یک شمارهٔ سریال موجود به پیشوند و عدد پایانی:
 *   00g165 → { prefix: '00g', value: 165 } · 5566 → { prefix: '', value: 5566 } · 0071 → pad 4
 */
export function parseSerial(serial: string): ParsedSerial | null {
  const text = String(serial ?? '')
    .trim()
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    return { prefix: '', value: Number(text), pad: text.startsWith('0') && text.length > 1 ? text.length : 0 };
  }
  const m = text.match(/^(.*\D)(\d+)$/);
  if (!m) return null;
  const digits = m[2];
  // پیشوند مثل 00g: صفرهای ابتدای پیشوند جزو پیشوندند؛ فقط ارقام پایانی شماره‌اند.
  return { prefix: m[1], value: Number(digits), pad: digits.startsWith('0') && digits.length > 1 ? digits.length : 0 };
}

/** شمارهٔ بعد از یک سریال: 00g165 → 00g166 · 5566 → 5567 · 0071 → 0072 */
export function nextSerial(serial: string): string | null {
  const parsed = parseSerial(serial);
  if (!parsed) return null;
  return formatSerial(parsed.prefix, parsed.value + 1, parsed.pad);
}

export interface SerialSetting {
  prefix: string;
  start: number;
  pad: number;
}
