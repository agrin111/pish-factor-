import type { Currency, UnitType } from '@prisma/client';
import marketCatalogFile from '../data/market-catalog.json';

/**
 * اطلاعات پایه برگرفته از پیش‌فاکتور واقعی شرکت
 * (شماره ۰۰g۱۶۵ — تاریخ ۱۴۰۵/۰۹/۰۷).
 * این مقادیر به عنوان پیش‌فرض تنظیمات شرکت و کاتالوگ کالا استفاده می‌شوند
 * و بعداً از داخل خود برنامه قابل ویرایش‌اند.
 */
export const REAL_COMPANY_PROFILE = {
  companyName: 'آگرین سازه گستر رایمند',
  subtitle: 'بازار آهن شادآباد',
  phone: '۰۹۱۲۶۵۴۱۹۷۸',
  secondaryPhone: '۰۲۱۴۴۰۶۹۱۶۸',
  address: 'تهران، بازار آهن شادآباد — کد پستی ۱۳۷۱۸۷۸۸۵۶',
  currency: 'RIAL' as Currency,
  defaultVatRate: 0,
  defaultIncludeVat: false,
  defaultValidDays: 0,
  numberPrefix: 'AG',
  defaultPaymentTerms: 'نقدی — تسویه ۱۰۰٪ پیش‌پرداخت',
  defaultDeliveryTerms: 'کرایه حمل و بارگیری به عهده مشتری',
  defaultNotes: [
    '۱) تسویه به‌صورت ۱۰۰٪ نقد پیش‌پرداخت است و صدور مجوز ترخیص بار از انبارها منوط به تسویه کامل تمام هزینه‌ها می‌باشد.',
    '۲) این پیش‌فاکتور جهت اطلاع و بنا به درخواست مشتری تنظیم گردیده و ملاک محاسبه برای دفاتر قانونی نمی‌باشد.',
    '۳) تاریخ، شرح، متراژ، وزن و عدد درج‌شده در فاکتور اصلی، نهایی است و الزاماً با پیش‌فاکتور یکسان نمی‌باشد.',
    '۴) اعتبار پیش‌فاکتور به‌روز می‌باشد.',
    '۵) کرایه حمل و بارگیری به عهده مشتری می‌باشد.',
  ].join('\n'),
};

export interface SeedProduct {
  sku: string;
  name: string;
  unit: UnitType;
  unitPrice: number;
  specs?: string;
  size?: string;
  length?: string;
  description?: string;
}

const PRICE_NOTE = 'قیمت پایه بر اساس پیش‌فاکتور ۰۰g۱۶۵ (۱۴۰۵/۰۹/۰۷)';

export interface MarketCatalogItem {
  sku: string;
  name: string;
  category: string;
  sub: string | null;
  unit: UnitType;
  unitPrice: number;
}

const MARKET_CATALOG = marketCatalogFile as {
  updatedAt: string;
  items: MarketCatalogItem[];
};

export const MARKET_CATALOG_UPDATED_AT = MARKET_CATALOG.updatedAt;

/** توضیحی که روی هر کالای کاتالوگ بازار ثبت می‌شود (بدون نام منبع). */
export const MARKET_PRICE_NOTE = `قیمت روز بازار (بدون احتساب مالیات) — بروزرسانی ${MARKET_CATALOG_UPDATED_AT}`;

/** کل کالاهای بازار با قیمت ریالی روز، آمادهٔ درج در کاتالوگ سامانه. */
export const MARKET_PRODUCTS: MarketCatalogItem[] = MARKET_CATALOG.items;

/**
 * دسته‌بندی‌های استخراج‌شده از همان کاتالوگ، برای فیلتر کالاها در سامانه.
 * ترتیب نمایش بر اساس تعداد کالا است تا دسته‌های پرکاربرد همیشه بالای فهرست
 * انتخاب‌گر و فیلتر باشند.
 */
export const MARKET_CATEGORIES = (() => {
  const countByCategory = new Map<string, number>();
  for (const product of MARKET_PRODUCTS) {
    countByCategory.set(product.category, (countByCategory.get(product.category) ?? 0) + 1);
  }
  return [...countByCategory.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fa'))
    .map(([name], index) => ({ name, sortOrder: 10 + index }));
})();

/**
 * دستهٔ کاتالوگی متناسب با نام یک کالا. برای کالاهایی که از قبل دستهٔ مشخصی
 * ندارند (مثل رد��ف‌های پیش‌فاکتور واقعی) تا به‌جای دستهٔ قدیمی «آهن آلات
 * ساختمانی» زیر دستهٔ درست خودشان قرار بگیرند.
 */
export function catalogCategoryForProductName(name: string): string {
  const text = String(name ?? '');
  if (text.includes('ناودانی')) return 'ناودانی';
  if (text.includes('نبشی')) return 'نبشی';
  if (text.includes('تیرآهن') || text.includes('تیر آهن')) return 'تیرآهن';
  if (text.includes('میلگرد')) return 'میلگرد';
  if (text.includes('ورق') || text.includes('تسمه')) return 'انواع ورق';
  return 'سایر محصولات فولادی';
}

/** ردیف‌های کالای همان پیش‌فاکتور واقعی، با قیمت واحد ریالی. */
export const REAL_INVOICE_PRODUCTS: SeedProduct[] = [
  {
    sku: 'ND-8-2',
    name: 'ناودانی 8 - 2 شاخه',
    unit: 'KILOGRAM',
    unitPrice: 1_350_000,
    size: '۸',
  },
  {
    sku: 'ND-10-2',
    name: 'ناودانی 10 - 2 شاخه',
    unit: 'KILOGRAM',
    unitPrice: 1_350_000,
    size: '۱۰',
  },
  {
    sku: 'CH-1.5-3P',
    name: 'ورق آجدار 3*3*1.5 پرسی',
    unit: 'SHEET',
    unitPrice: 2_450_000,
    specs: 'آجدار پرسی',
    size: '۱.۵×۳×۳',
  },
  {
    sku: 'PU-1000-2000-2',
    name: 'ورق پانچ 2*2000*1000 با سوراخ 6',
    unit: 'SHEET',
    unitPrice: 85_000_000,
    specs: 'سوراخ ۶ میلی‌متر',
    size: '۱۰۰۰×۲۰۰۰×۲',
  },
  {
    sku: 'SH-1000-200-2',
    name: 'ورق سیاه 2*2000*1000 - 1 برگ',
    unit: 'KILOGRAM',
    unitPrice: 2_100_000,
    size: '۱۰۰۰×۲۰۰×۲',
  },
  {
    sku: 'SH-400-1500-5',
    name: 'ورق سیاه 5*1500*400 - 1 برگ',
    unit: 'KILOGRAM',
    unitPrice: 1_700_000,
    size: '۴۰۰×۱۵۰۰×۵',
  },
  {
    sku: 'SH-250-1000-15',
    name: 'ورق سیاه 15*1000*250 - 1 برگ',
    unit: 'KILOGRAM',
    unitPrice: 1_400_000,
    size: '۲۵۰×۱۰۰۰×۱۵',
  },
  {
    sku: 'SH-150-2000-10',
    name: 'ورق سیاه 10*2000*150 - 1 برگ',
    unit: 'KILOGRAM',
    unitPrice: 1_400_000,
    size: '۱۵۰×۲۰۰۰×۱۰',
  },
  {
    sku: 'ST-10-100-6000',
    name: 'تسمه 10*100*6000',
    unit: 'KILOGRAM',
    unitPrice: 1_450_000,
    size: '۱۰×۱۰۰×۶۰۰۰',
  },
  {
    sku: 'AN-6',
    name: 'نبشی 6 - 1 شاخه',
    unit: 'KILOGRAM',
    unitPrice: 1_340_000,
    size: '۶',
  },
];
