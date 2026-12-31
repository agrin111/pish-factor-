import type { Currency } from '@prisma/client';
import { DEFAULT_TERMS } from './terms';
import { DEFAULT_NUMBER_PREFIX, DEFAULT_NUMBER_START } from './numbering-format';

/**
 * پیش‌فرض‌های تنظیمات شرکت برای نصب جدید (seed و ذخیره‌سازی محلی آزمایشی).
 * همه از داخل برنامه (تنظیمات) قابل ویرایش‌اند؛ مقدار جدیدی از خود ساخته نشده است.
 */
export const REAL_COMPANY_PROFILE = {
  companyName: 'آگرین سازه گستر رایمند',
  subtitle: 'بازار آهن شادآباد',
  phone: '۰۹۱۲۶۵۴۱۹۷۸',
  secondaryPhone: '۰۲۱۴۴۰۶۹۱۶۸',
  address: 'تهران، بازار آهن شادآباد — کد پستی ۱۳۷۱۸۷۸۸۵۶',
  province: 'تهران',
  currency: 'RIAL' as Currency,
  defaultVatRate: 10,
  defaultIncludeVat: true,
  defaultValidDays: 0,
  numberPrefix: DEFAULT_NUMBER_PREFIX,
  numberStart: DEFAULT_NUMBER_START,
  defaultPaymentTerms: 'نقدی — تسویه ۱۰۰٪ پیش‌پرداخت',
  defaultDeliveryTerms: 'کرایه حمل و بارگیری به عهده مشتری',
  defaultNotes: DEFAULT_TERMS,
};
