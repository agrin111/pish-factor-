import type { UnitType } from '@prisma/client';
import marketCatalogFile from '../data/market-catalog.json';

/**
 * کاتالوگ قدیمی بازار — دیگر در هیچ نصبی درج (seed) نمی‌شود.
 * فقط برای ترمیم دستهٔ کالاهایی که نسخه‌های قبلی در دیتابیس کاربر درج کرده‌اند
 * (lib/product-categories.ts) نگه داشته شده است.
 */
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
