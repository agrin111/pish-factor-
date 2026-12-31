/**
 * اعتبارسنجی شمارهٔ شبا (IBAN ایران): «IR» + ۲۴ رقم و باقی‌ماندهٔ ۱ در تقسیم بر ۹۷ (ISO 13616).
 * هیچ شمارهٔ حسابی در کد ثابت نیست؛ حساب‌ها فقط از تنظیمات وارد می‌شوند.
 */

/** حذف فاصله، خط تیره و تبدیل ارقام فارسی/عربی؛ «IR» با حروف بزرگ */
export function normalizeIban(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s\-_.\u200C\u200E\u200F]/g, '')
    .toUpperCase();
}

/** باقی‌ماندهٔ تقسیم بر ۹۷ برای رشتهٔ عددی بلند (تکه‌تکه، بدون BigInt) */
function mod97(digits: string): number {
  let remainder = 0;
  for (let i = 0; i < digits.length; i += 7) {
    remainder = Number(`${remainder}${digits.slice(i, i + 7)}`) % 97;
  }
  return remainder;
}

/** رشتهٔ عددی برای محاسبهٔ mod-97: چهار نویسهٔ اول به انتها و هر حرف → عدد (A=10 ... Z=35) */
function ibanDigits(iban: string): string {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  return rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
}

export type IbanError = 'empty' | 'format' | 'checksum';

export function validateIban(raw: string | null | undefined): { ok: true; iban: string } | { ok: false; error: IbanError } {
  const iban = normalizeIban(raw);
  if (!iban) return { ok: false, error: 'empty' };
  if (!/^IR\d{24}$/.test(iban)) return { ok: false, error: 'format' };
  if (mod97(ibanDigits(iban)) !== 1) return { ok: false, error: 'checksum' };
  return { ok: true, iban };
}

export function isValidIban(raw: string | null | undefined): boolean {
  return validateIban(raw).ok;
}

export const IBAN_ERROR_MESSAGE: Record<IbanError, string> = {
  empty: 'شمارهٔ شبا را وارد کنید.',
  format: 'شمارهٔ شبا باید با IR شروع شود و ۲۴ رقم داشته باشد (۲۶ نویسه).',
  checksum: 'شمارهٔ شبا معتبر نیست (رقم کنترل درست نیست). آن را دوباره با کارت/برگهٔ بانک مقایسه کنید.',
};

/** ساخت رقم کنترل برای یک BBAN ۲۲ رقمی (برای ساخت دادهٔ آزمایشی ساختگی) */
export function ibanWithCheckDigits(bban22: string): string {
  const digits = ibanDigits(`IR00${bban22}`);
  const check = 98 - mod97(digits);
  return `IR${String(check).padStart(2, '0')}${bban22}`;
}

/** نمایش گروه‌بندی‌شده: IR12 3456 7890 ... */
export function formatIban(raw: string | null | undefined): string {
  const iban = normalizeIban(raw);
  return iban.replace(/(.{4})/g, '$1 ').trim();
}
