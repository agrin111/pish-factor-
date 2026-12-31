/**
 * یکسان‌سازی متن فارسی برای جست‌وجو و مقایسه:
 * ی/ک عربی → فارسی، حذف نیم‌فاصله و نشانه‌های جهت، ارقام فارسی/عربی → لاتین،
 * فاصله‌های تکراری → یک فاصله.
 */
export function normalizeFa(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u064A\u0649]/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .replace(/[\u0629]/g, '\u0647')
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u200B-\u200F\u202A-\u202E\u061C\u00A0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** کلید مقایسه (حروف کوچک لاتین + بدون فاصله‌های اضافه) */
export function nameKey(value: unknown): string {
  return normalizeFa(value).toLowerCase();
}

/** فشرده: همهٔ فاصله‌ها حذف می‌شوند (برای تطبیق برچسب‌های اکسل) */
export function compactKey(value: unknown): string {
  return normalizeFa(value).replace(/\s+/g, '').toLowerCase();
}
