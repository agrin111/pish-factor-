import { prisma } from '@/lib/db';
import { ensureProductCategories } from '@/lib/product-categories';
import { formatJalali } from '@/lib/jalali';

/**
 * گزارش تشخیصی دسته‌بندی کالاها.
 *
 * برای وقتی که در برنامه کالاها زیر دستهٔ خودشان دیده نمی‌شوند: خروجی متنی این
 * گزارش نشان می‌دهد چند دسته وجود دارد، کدام دسته‌ها خالی‌اند، کدام نام‌ها
 * تکراری‌اند و کدام کالاها هنوز بدون دسته‌اند. کاربر فایل را دانلود و ارسال
 * می‌کند تا کالاهای باقی‌مانده به دستهٔ درست وصل شوند.
 */

const UNCATEGORIZED_SAMPLE = 200;
const EMPTY_CATEGORY_MIN = 0;

export async function buildCategoryReport(): Promise<{ text: string; fileName: string }> {
  // ابتدا همان ترمیم زمان‌درخواست اجرا می‌شود تا گزارش، وضعیت واقعی پس از
  // اتصال کالاهای قابل‌شناسایی را نشان دهد.
  await ensureProductCategories();

  const [categories, products] = await Promise.all([
    prisma.productCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, sortOrder: true, isActive: true },
    }),
    prisma.product.findMany({
      select: { id: true, sku: true, name: true, categoryId: true, isActive: true },
    }),
  ]);

  const countByCategory = new Map<string, number>();
  const uncategorized: { sku: string; name: string }[] = [];
  const validIds = new Set(categories.map((category) => String(category.id)));

  for (const product of products) {
    const categoryId = product.categoryId ? String(product.categoryId) : '';
    if (!categoryId || !validIds.has(categoryId)) {
      uncategorized.push({ sku: String(product.sku), name: String(product.name) });
      continue;
    }
    countByCategory.set(categoryId, (countByCategory.get(categoryId) ?? 0) + 1);
  }

  const rows = categories.map((category) => ({
    id: String(category.id),
    name: String(category.name),
    sortOrder: Number(category.sortOrder ?? 0),
    isActive: Boolean(category.isActive),
    count: countByCategory.get(String(category.id)) ?? 0,
  }));

  const empty = rows.filter((row) => row.count <= EMPTY_CATEGORY_MIN);
  const duplicates = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.name.trim();
    const list = duplicates.get(key);
    if (list) list.push(row);
    else duplicates.set(key, [row]);
  }
  const duplicateGroups = [...duplicates.entries()].filter(([, list]) => list.length > 1);

  const storage =
    global.__prismaUseMock || !process.env.DATABASE_URL
      ? 'ذخیره‌سازی فایل محلی'
      : 'PostgreSQL';
  const now = new Date();
  const lines: string[] = [];

  lines.push('گزارش دسته‌بندی کالاها — آهن آگرین');
  lines.push(
    `تاریخ: ${formatJalali(now)} — ${now.toLocaleTimeString('fa-IR', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    })}`,
  );
  lines.push(`منبع داده: ${storage}`);
  lines.push('');
  lines.push('خلاصه');
  lines.push(`  دسته‌ها: ${categories.length}`);
  lines.push(`  کالاها: ${products.length}`);
  lines.push(`  کالاهای بدون دسته: ${uncategorized.length}`);
  lines.push(`  دسته‌های خالی: ${empty.length}`);
  lines.push('');

  lines.push(`دسته‌های خالی (${empty.length} مورد)`);
  if (empty.length === 0) {
    lines.push('  — هیچ دستهٔ خالی وجود ندارد.');
  } else {
    empty.forEach((row, index) => {
      lines.push(
        `  ${index + 1}) «${row.name}» | شناسه: ${row.id} | ترتیب: ${row.sortOrder} | ` +
          `${row.count} کالا${row.isActive ? '' : ' | غیرفعال'}`,
      );
    });
  }
  lines.push('');

  lines.push('همهٔ دسته‌ها (به ترتیب تعداد کالا)');
  [...rows]
    .sort((a, b) => b.count - a.count || a.sortOrder - b.sortOrder)
    .forEach((row) => {
      lines.push(`  «${row.name}» | ${row.count} کالا | شناسه: ${row.id}`);
    });
  lines.push('');

  if (duplicateGroups.length > 0) {
    lines.push('دسته‌های تکراری با نام یکسان');
    for (const [name, list] of duplicateGroups) {
      lines.push(
        `  «${name}» | ${list.length} ردیف | شناسه‌ها: ${list.map((row) => row.id).join(', ')}`,
      );
    }
    lines.push('');
  }

  lines.push(
    `کالاهای بدون دسته (${Math.min(uncategorized.length, UNCATEGORIZED_SAMPLE)} مورد اول از ` +
      `${uncategorized.length})`,
  );
  if (uncategorized.length === 0) {
    lines.push('  — همهٔ کالاها دسته دارند.');
  } else {
    uncategorized.slice(0, UNCATEGORIZED_SAMPLE).forEach((product) => {
      lines.push(`  ${product.sku} | ${product.name}`);
    });
    if (uncategorized.length > UNCATEGORIZED_SAMPLE) {
      lines.push(`  … و ${uncategorized.length - UNCATEGORIZED_SAMPLE} کالای دیگر بدون دسته.`);
    }
  }
  lines.push('');
  lines.push('این فایل را برای پشتیبانی بفرستید تا دسته‌بندی‌ها مرتب شود.');

  const stamp = formatJalali(now)
    .replace(/[^0-9۰-۹]/g, '')
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));

  return {
    text: `${lines.join('\n')}\n`,
    fileName: `category-report-${stamp}.txt`,
  };
}
