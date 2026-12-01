import { prisma } from '@/lib/db';
import { MARKET_PRODUCTS } from '@/lib/catalog-seed';

/**
 * اتصال کالاهای بدون دسته (یا با شناسهٔ دستهٔ ناموجود) به دستهٔ خودشان.
 *
 * کاتالوگ کالا در هر اجرا از دیتابیس خوانده می‌شود؛ اگر ردیف‌های کالا از نسخه‌های
 * قبلی بدون `categoryId` ذخیره شده باشند، انتخاب‌گر کالا همه را زیر «بدون دسته»
 * نشان می‌دهد و فیلتر دسته‌ها خالی می‌شود. این تابع همان ترمیم مسیر راه‌اندازی
 * دسکتاپ را در زمان درخواست هم انجام می‌دهد تا در نسخهٔ وب/توسعه و در همهٔ
 * حالت‌های ذخیره‌سازی (PostgreSQL یا فایل محلی) نتیجه یکسان باشد.
 *
 * ترمیم idempotent است و کالاهایی که دستهٔ معتبر دارند (ویرایش دستی کاربر) را
 * هرگز تغییر نمی‌دهد.
 */

declare global {
  // eslint-disable-next-line no-var
  var __productCategoryRepair: Promise<number> | undefined;
}

const CHUNK_SIZE = 500;

/** کلید مقایسهٔ کد کالا (حذف فاصله و یکسان‌سازی حروف لاتین) */
function skuKey(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

/** کلید مقایسهٔ نام: یکسان‌سازی ی/ک عربی، حذف نیم‌فاصله و فاصله‌های اضافه */
function nameKey(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u064A\u0649]/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .replace(/[\u200C\u200D\u200E\u200F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function applyCategory(categoryId: string, ids: string[]): Promise<number> {
  let updated = 0;
  for (let start = 0; start < ids.length; start += CHUNK_SIZE) {
    const chunk = ids.slice(start, start + CHUNK_SIZE);
    try {
      const result = await prisma.product.updateMany({
        where: { id: { in: chunk } },
        data: { categoryId },
      });
      updated += result?.count ?? 0;
    } catch {
      // ذخیره‌سازی فایل محلی updateMany ندارد؛ ردیف‌به‌ردیف به‌روزرسانی می‌شود.
      for (const id of chunk) {
        try {
          await prisma.product.update({ where: { id }, data: { categoryId } });
          updated += 1;
        } catch {
          /* ignore single row */
        }
      }
    }
  }
  return updated;
}

async function repairProductCategories(): Promise<number> {
  const [categories, products] = await Promise.all([
    prisma.productCategory.findMany({ select: { id: true, name: true } }),
    prisma.product.findMany({
      select: { id: true, sku: true, name: true, categoryId: true },
    }),
  ]);

  if (categories.length === 0 || products.length === 0) return 0;

  const validCategoryIds = new Set(categories.map((category) => String(category.id)));
  const categoryIdByName = new Map<string, string>();
  for (const category of categories) {
    const key = nameKey(category.name);
    if (!key || categoryIdByName.has(key)) continue;
    categoryIdByName.set(key, String(category.id));
  }

  const categoryBySku = new Map<string, string>();
  const categoryByName = new Map<string, string>();
  for (const item of MARKET_PRODUCTS) {
    const categoryId = categoryIdByName.get(nameKey(item.category));
    if (!categoryId) continue;
    categoryBySku.set(skuKey(item.sku), categoryId);
    categoryByName.set(nameKey(item.name), categoryId);
  }
  if (categoryBySku.size === 0 && categoryByName.size === 0) return 0;

  const idsByCategory = new Map<string, string[]>();
  for (const product of products) {
    const currentId = product.categoryId ? String(product.categoryId) : '';
    // دستهٔ معتبر و موجود دست‌نخورده می‌ماند (ویرایش دستی کاربر)
    if (currentId && validCategoryIds.has(currentId)) continue;
    const categoryId =
      categoryBySku.get(skuKey(product.sku)) ?? categoryByName.get(nameKey(product.name));
    if (!categoryId) continue;
    const list = idsByCategory.get(categoryId);
    if (list) list.push(String(product.id));
    else idsByCategory.set(categoryId, [String(product.id)]);
  }

  let repaired = 0;
  for (const [categoryId, ids] of idsByCategory) {
    repaired += await applyCategory(categoryId, ids);
  }

  if (repaired > 0) {
    console.warn(`[categories] ${repaired} product(s) attached to their catalog category`);
  }
  return repaired;
}

/**
 * یک بار در طول عمر هر فرایند اجرا می‌شود؛ در صورت خطا دوباره در درخواست بعدی
 * تلاش می‌کند. خطا هرگز صفحه را نمی‌شکند.
 */
export function ensureProductCategories(): Promise<number> {
  if (!global.__productCategoryRepair) {
    global.__productCategoryRepair = repairProductCategories().catch((error) => {
      global.__productCategoryRepair = undefined;
      console.error('[categories] repairing product categories failed', error);
      return 0;
    });
  }
  return global.__productCategoryRepair;
}
