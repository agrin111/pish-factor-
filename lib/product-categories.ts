import { prisma } from '@/lib/db';
import { MARKET_PRODUCTS, MARKET_PRICE_NOTE } from '@/lib/catalog-seed';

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

/**
 * نام دسته‌هایی که کاتالوگ کالا از آن‌ها استفاده می‌کند. این نام‌ها همیشه می‌مانند،
 * حتی اگر موقتاً هیچ کالایی نداشته باشند، تا انتخاب‌گر کالا و فیلتر دسته‌ها کامل بماند.
 */
const CATALOG_CATEGORY_KEYS = new Set(MARKET_PRODUCTS.map((item) => nameKey(item.category)));

/**
 * دسته‌های پیش‌فرض نسخه‌های اولیه که دیگر استفاده نمی‌شوند. حذف خودکار فقط روی
 * همین نام‌ها (و نام‌های تکراری/قدیمی فهرست پایین) انجام می‌شود تا دسته‌ای که کاربر
 * خودش می‌سازد هرگز پاک نشود.
 */
const LEGACY_DEFAULT_CATEGORY_NAMES = [
  'مصالح ساختمانی',
  'آهن آلات ساختمانی',
  'ابزار آلات ساختمانی',
  'تاسیسات',
  'آلیاژی',
];
const LEGACY_DEFAULT_CATEGORY_IDS = [
  'cat-1',
  'cat-2',
  'cat-3',
  'cat-4',
  'cat-5',
  'cat_building_materials',
  'cat_building_iron',
  'cat_building_tools',
  'cat_facilities',
  'cat_alloy',
];

/**
 * دسته‌های تکراری/هم‌نام که باید در دستهٔ اصلی ادغام شوند. نام کوتاه‌شده‌ها به
 * دستهٔ اصلی می‌روند و دسته‌های ترکیبی بر اساس نام خود کالا تقسیم می‌شوند.
 */
const CATEGORY_ALIASES: { from: string; to: string }[] = [
  { from: 'پروفیل', to: 'انواع پروفیل' },
  { from: 'گالوانیزه', to: 'انواع ورق' },
  { from: 'ورق', to: 'انواع ورق' },
  { from: 'لوله', to: 'انواع لوله' },
  { from: 'تیر آهن', to: 'تیرآهن' },
  // ادغام دسته‌های کم‌حجم در دستهٔ اصلی خودشان تا فهرست کوتاه‌تر و کاربردی‌تر شود.
  { from: 'سیم جوش', to: 'الکترود و سیم جوش' },
  { from: 'الکترود', to: 'الکترود و سیم جوش' },
  { from: 'سیم مفتول استیل', to: 'محصولات مفتولی' },
  { from: 'سیم خاردار', to: 'محصولات مفتولی' },
  { from: 'زیگزاگ تیرچه', to: 'سایر محصولات فولادی' },
  { from: 'ریل', to: 'سایر محصولات فولادی' },
];
const COMBINED_CATEGORY_ALIASES: {
  from: string;
  byName: { match: string; to: string }[];
  fallback: string;
}[] = [
  {
    from: 'میلگرد و تیرآهن',
    byName: [
      { match: 'تیرآهن', to: 'تیرآهن' },
      { match: 'میلگرد', to: 'میلگرد' },
    ],
    fallback: 'میلگرد',
  },
  {
    // کالاهای این دسته در کاتالوگ سپری و وال پست‌اند؛ نبشی و ناودانی واقعی
    // دستهٔ جداگانه دارند و بقیه به «انواع پروفیل» می‌روند.
    from: 'نبشی و ناودانی',
    byName: [
      { match: 'ناودانی', to: 'ناودانی' },
      { match: 'نبشی', to: 'نبشی' },
    ],
    fallback: 'انواع پروفیل',
  },
];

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

/** نسخهٔ قابل‌استفادهٔ کلید نام در سایر ماژول‌ها (اکشن‌ها). */
export function categoryNameKey(value: unknown): string {
  return nameKey(value);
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

  if (categories.length === 0) return 0;

  const validCategoryIds = new Set(categories.map((category) => String(category.id)));
  const categoryNameById = new Map<string, string>();
  const categoryIdByName = new Map<string, string>();
  for (const category of categories) {
    const id = String(category.id);
    const key = nameKey(category.name);
    categoryNameById.set(id, category.name);
    if (!key || categoryIdByName.has(key)) continue;
    categoryIdByName.set(key, id);
  }

  // دسته‌های پیش‌فرض قدیمی که کالاهایشان باید به دستهٔ واقعی کاتالوگ منتقل شود.
  const legacyIds = new Set(LEGACY_DEFAULT_CATEGORY_IDS);
  const legacyNameKeys = new Set(LEGACY_DEFAULT_CATEGORY_NAMES.map(nameKey));
  const isLegacyCategory = (categoryId: string) =>
    legacyIds.has(categoryId) || legacyNameKeys.has(nameKey(categoryNameById.get(categoryId)));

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
    // دستهٔ معتبر و موجود دست‌نخورده می‌ماند (ویرایش دستی کاربر)، مگر اینکه
    // دستهٔ قدیمی پیش‌فرض باشد؛ آن‌وقت کالا به دستهٔ درست کاتالوگ منتقل می‌شود.
    if (currentId && validCategoryIds.has(currentId) && !isLegacyCategory(currentId)) continue;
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

  const mergeResult = await mergeDuplicateCategories();
  if (mergeResult.merged > 0 || mergeResult.removed > 0) {
    console.warn(
      `[categories] ${mergeResult.merged} product(s) moved into canonical categories, ` +
        `${mergeResult.removed} duplicate category row(s) removed`,
    );
  }

  const pruned = await pruneUnneededCategories();
  if (pruned > 0) {
    console.warn(`[categories] ${pruned} empty legacy category row(s) removed`);
  }

  // حذف توضیحات اضافه (یادداشت‌های قیمت خودکار) از کالاها
  try {
    const result = await prisma.product.updateMany({
      where: {
        description: {
          in: [
            MARKET_PRICE_NOTE,
            'قیمت پایه بر اساس پیش‌فاکتور ۰۰g۱۶۵ (۱۴۰۵/۰۹/۰۷)',
            'قیمت بازار — تاریخ ۱۴۰۵/۰۹/۰۹',
          ],
        },
      },
      data: { description: null },
    });
    if (result.count > 0) {
      console.warn(`[categories] ${result.count} auto-generated product description(s) removed`);
    }
  } catch (error) {
    console.error('[categories] removing auto-generated descriptions failed', error);
  }

  return repaired;
}

/**
 * ادغام دسته‌های تکراری: ردیف‌های هم‌نام، نام‌های کوتاه‌شده (پروفیل/گالوانیزه) و
 * دسته‌های ترکیبی (میلگرد و تیرآهن، نبشی و ناودانی). کالاها به دستهٔ اصلی منتقل
 * می‌شوند و ردیف دستهٔ تکراری فقط وقتی حذف می‌شود که هیچ کالایی در آن نمانده باشد.
 */
async function mergeDuplicateCategories(): Promise<{ merged: number; removed: number }> {
  const [categories, products] = await Promise.all([
    prisma.productCategory.findMany({ select: { id: true, name: true, sortOrder: true } }),
    prisma.product.findMany({ select: { id: true, name: true, categoryId: true } }),
  ]);
  if (categories.length < 2 || products.length === 0) return { merged: 0, removed: 0 };

  const countByCategory = new Map<string, number>();
  for (const product of products) {
    const categoryId = product.categoryId ? String(product.categoryId) : '';
    if (!categoryId) continue;
    countByCategory.set(categoryId, (countByCategory.get(categoryId) ?? 0) + 1);
  }

  const categoryById = new Map<string, { key: string }>();
  const rowsByName = new Map<string, { id: string; count: number; sortOrder: number }[]>();
  for (const category of categories) {
    const id = String(category.id);
    const key = nameKey(category.name);
    const sortOrder = Number(category.sortOrder ?? 0) || 0;
    categoryById.set(id, { key });
    const list = rowsByName.get(key) ?? [];
    list.push({ id, count: countByCategory.get(id) ?? 0, sortOrder });
    rowsByName.set(key, list);
  }

  // ردیف اصلی هر نام: بیشترین کالا، سپس کمترین ترتیب نمایش
  const canonicalByKey = new Map<string, string>();
  for (const [key, rows] of rowsByName) {
    const sorted = [...rows].sort((a, b) => b.count - a.count || a.sortOrder - b.sortOrder);
    if (sorted[0]) canonicalByKey.set(key, sorted[0].id);
  }

  const aliasTargetByKey = new Map<string, string>();
  for (const alias of CATEGORY_ALIASES) {
    aliasTargetByKey.set(nameKey(alias.from), nameKey(alias.to));
  }
  const combinedByKey = new Map(
    COMBINED_CATEGORY_ALIASES.map((combined) => [nameKey(combined.from), combined]),
  );
  for (const combined of COMBINED_CATEGORY_ALIASES) {
    aliasTargetByKey.set(nameKey(combined.from), nameKey(combined.fallback));
  }

  const moves = new Map<string, string[]>();
  const movedFrom = new Map<string, number>();
  for (const product of products) {
    const currentId = product.categoryId ? String(product.categoryId) : '';
    if (!currentId) continue;
    const category = categoryById.get(currentId);
    if (!category) continue;

    let targetKey = category.key;
    const combined = combinedByKey.get(category.key);
    if (combined) {
      const productKey = nameKey(product.name);
      const rule = combined.byName.find((item) => productKey.includes(nameKey(item.match)));
      targetKey = nameKey(rule?.to ?? combined.fallback);
    } else if (aliasTargetByKey.has(category.key)) {
      targetKey = aliasTargetByKey.get(category.key) as string;
    }

    const targetId = canonicalByKey.get(targetKey);
    if (!targetId || targetId === currentId) continue;
    const list = moves.get(targetId) ?? [];
    list.push(String(product.id));
    moves.set(targetId, list);
    movedFrom.set(currentId, (movedFrom.get(currentId) ?? 0) + 1);
  }

  const totalMoves = [...moves.values()].reduce((sum, ids) => sum + ids.length, 0);
  if (totalMoves === 0) return { merged: 0, removed: 0 };

  let merged = 0;
  for (const [targetId, ids] of moves) merged += await applyCategory(targetId, ids);

  const finalCount = new Map(countByCategory);
  for (const [categoryId, moved] of movedFrom) {
    finalCount.set(categoryId, Math.max(0, (finalCount.get(categoryId) ?? 0) - moved));
  }
  for (const [targetId, ids] of moves) {
    finalCount.set(targetId, (finalCount.get(targetId) ?? 0) + ids.length);
  }

  if (merged < totalMoves) {
    // انتقال کامل نشد؛ برای جلوگیری از پاک‌شدن دستهٔ دارای کالا فقط ادغام ثبت می‌شود.
    return { merged, removed: 0 };
  }

  const emptyAfterMove = (id: string) => (finalCount.get(id) ?? 0) === 0;
  const deletable = new Set<string>();

  // ردیف‌های هم‌نام غیر اصلی
  for (const [key, rows] of rowsByName) {
    const canonical = canonicalByKey.get(key);
    for (const row of rows) {
      if (row.id !== canonical && emptyAfterMove(row.id)) deletable.add(row.id);
    }
  }
  // دسته‌های مبدأ که کالایشان منتقل شده است
  for (const categoryId of movedFrom.keys()) {
    if (emptyAfterMove(categoryId)) deletable.add(categoryId);
  }
  // دسته‌های جایگزین خالی (مثلاً «پروفیل» بدون کالا)
  for (const key of aliasTargetByKey.keys()) {
    if (key === aliasTargetByKey.get(key)) continue;
    const canonical = canonicalByKey.get(key);
    if (canonical && emptyAfterMove(canonical)) deletable.add(canonical);
  }

  if (deletable.size === 0) return { merged, removed: 0 };

  try {
    const result = await prisma.productCategory.deleteMany({
      where: { id: { in: [...deletable] } },
    });
    return { merged, removed: result?.count ?? deletable.size };
  } catch (error) {
    console.error('[categories] removing duplicate category rows failed', error);
    return { merged, removed: 0 };
  }
}

/**
 * حذف دسته‌های قدیمی و تکراریِ خالی: فقط نام‌هایی که در فهرست دسته‌های پیش‌فرض
 * نسخه‌های اولیه یا نام‌های تکراری/ترکیبی شناخته‌شده هستند و هیچ کالایی ندارند حذف
 * می‌شوند. دستهٔ ساخته‌شده توسط کاربر (هر نام دیگری) حتی اگر خالی باشد می‌ماند و
 * دستهٔ دارای کالا هم هرگز حذف نمی‌شود.
 */
async function pruneUnneededCategories(): Promise<number> {
  const [categories, products] = await Promise.all([
    prisma.productCategory.findMany({ select: { id: true, name: true } }),
    prisma.product.findMany({ select: { categoryId: true } }),
  ]);
  if (categories.length === 0) return 0;

  const countByCategory = new Map<string, number>();
  for (const product of products) {
    const categoryId = product.categoryId ? String(product.categoryId) : '';
    if (!categoryId) continue;
    countByCategory.set(categoryId, (countByCategory.get(categoryId) ?? 0) + 1);
  }

  const legacyIds = new Set(LEGACY_DEFAULT_CATEGORY_IDS);
  const legacyNameKeys = new Set(LEGACY_DEFAULT_CATEGORY_NAMES.map(nameKey));
  for (const alias of CATEGORY_ALIASES) legacyNameKeys.add(nameKey(alias.from));
  for (const combined of COMBINED_CATEGORY_ALIASES) legacyNameKeys.add(nameKey(combined.from));

  const ids = categories
    .filter(
      (category) =>
        (countByCategory.get(String(category.id)) ?? 0) === 0 &&
        !CATALOG_CATEGORY_KEYS.has(nameKey(category.name)),
    )
    .filter(
      (category) =>
        legacyIds.has(String(category.id)) || legacyNameKeys.has(nameKey(category.name)),
    )
    .map((category) => String(category.id));
  if (ids.length === 0) return 0;

  try {
    const result = await prisma.productCategory.deleteMany({ where: { id: { in: ids } } });
    return result?.count ?? ids.length;
  } catch (error) {
    console.error('[categories] pruning empty legacy categories failed', error);
    return 0;
  }
}

/** آیا این نام یکی از دسته‌های ثابت کاتالوگ است؟ (نباید خودکار حذف شود) */
export function isCatalogCategoryName(name: string): boolean {
  return CATALOG_CATEGORY_KEYS.has(categoryNameKey(name));
}

/**
 * ادغام دستی یک دسته در دستهٔ دیگر: همهٔ کالاها منتقل می‌شوند و دستهٔ مبدأ فقط
 * وقتی حذف می‌شود که هیچ کالایی در آن نمانده باشد. تعداد کالاهای منتقل‌شده را
 * برمی‌گرداند. برای ادغام دسته‌های تکراری/هم‌رسته از رابط مدیریت دسته‌ها.
 */
export async function mergeCategoryInto(sourceId: string, targetId: string): Promise<number> {
  if (!sourceId || !targetId || sourceId === targetId) return 0;

  const products = await prisma.product.findMany({
    where: { categoryId: sourceId },
    select: { id: true },
  });
  const ids = products.map((product) => String(product.id));

  let moved = 0;
  if (ids.length > 0) {
    moved = await applyCategory(targetId, ids);
    // اگر انتقال کامل نشد، دستهٔ مبدأ حذف نمی‌شود تا کالا بی‌دسته نشود.
    if (moved < ids.length) return moved;
  }

  try {
    const remaining = await prisma.product.count({ where: { categoryId: sourceId } });
    if (remaining === 0) {
      await prisma.productCategory.delete({ where: { id: sourceId } });
    }
  } catch (error) {
    console.error('[categories] removing merged category row failed', error);
  }

  return moved;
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
