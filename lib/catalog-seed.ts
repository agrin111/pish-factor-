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

/** دسته‌بندی‌های استخراج‌شده از همان کاتالوگ، برای فیلتر کالاها در سامانه. */
export const MARKET_CATEGORIES = [...new Set(MARKET_PRODUCTS.map((product) => product.category))].map(
  (name, index) => ({ name, sortOrder: 10 + index }),
);

/** ردیف‌های کالای همان پیش‌فاکتور واقعی، با قیمت واحد ریالی. */
export const REAL_INVOICE_PRODUCTS: SeedProduct[] = [
  {
    sku: 'ND-8-2',
    name: 'ناودانی ۸ — ۲ شاخه',
    unit: 'KILOGRAM',
    unitPrice: 1_350_000,
    size: '۸',
    description: PRICE_NOTE,
  },
  {
    sku: 'ND-10-2',
    name: 'ناودانی ۱۰ — ۲ شاخه',
    unit: 'KILOGRAM',
    unitPrice: 1_350_000,
    size: '۱۰',
    description: PRICE_NOTE,
  },
  {
    sku: 'CH-1.5-3P',
    name: 'ورق آجدار ۱.۵×۳×۳ پرسی',
    unit: 'SHEET',
    unitPrice: 2_450_000,
    specs: 'آجدار پرسی',
    size: '۱.۵×۳×۳',
    description: PRICE_NOTE,
  },
  {
    sku: 'PU-1000-2000-2',
    name: 'ورق پانچ ۱۰۰۰×۲۰۰۰×۲ با سوراخ ۶',
    unit: 'SHEET',
    unitPrice: 85_000_000,
    specs: 'سوراخ ۶ میلی‌متر',
    size: '۱۰۰۰×۲۰۰۰×۲',
    description: PRICE_NOTE,
  },
  {
    sku: 'SH-1000-200-2',
    name: 'ورق سیاه ۱۰۰۰×۲۰۰×۲',
    unit: 'KILOGRAM',
    unitPrice: 2_100_000,
    size: '۱۰۰۰×۲۰۰×۲',
    description: PRICE_NOTE,
  },
  {
    sku: 'SH-400-1500-5',
    name: 'ورق سیاه ۴۰۰×۱۵۰۰×۵',
    unit: 'KILOGRAM',
    unitPrice: 1_700_000,
    size: '۴۰۰×۱۵۰۰×۵',
    description: PRICE_NOTE,
  },
  {
    sku: 'SH-250-1000-15',
    name: 'ورق سیاه ۲۵۰×۱۰۰۰×۱۵',
    unit: 'KILOGRAM',
    unitPrice: 1_400_000,
    size: '۲۵۰×۱۰۰۰×۱۵',
    description: PRICE_NOTE,
  },
  {
    sku: 'SH-150-2000-10',
    name: 'ورق سیاه ۱۵۰×۲۰۰۰×۱۰',
    unit: 'KILOGRAM',
    unitPrice: 1_400_000,
    size: '۱۵۰×۲۰۰۰×۱۰',
    description: PRICE_NOTE,
  },
  {
    sku: 'ST-10-100-6000',
    name: 'تسمه ۱۰×۱۰۰×۶۰۰۰',
    unit: 'KILOGRAM',
    unitPrice: 1_450_000,
    size: '۱۰×۱۰۰×۶۰۰۰',
    description: PRICE_NOTE,
  },
  {
    sku: 'AN-6',
    name: 'نبشی ۶ — ۱ شاخه',
    unit: 'KILOGRAM',
    unitPrice: 1_340_000,
    size: '۶',
    description: PRICE_NOTE,
  },
];
