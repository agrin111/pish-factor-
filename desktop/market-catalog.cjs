/**
 * بارگذاری کاتالوگ کالای بازار در دیتابیس نسخه دسکتاپ.
 *
 * فایل data/market-catalog.json همراه بسته نصب می‌شود؛ در هر اجرا (نه فقط
 * اولین اجرا) خوانده می‌شود تا هم نصب تازه کاتالوگ را بگیرد و هم نصب‌های
 * قبلی بعد از به‌روزرسانی، کالاهای واردشده را در دیتابیس خود ببینند.
 * ثبت کالاها idempotent است (ON CONFLICT (sku) DO NOTHING) تا قیمت‌ها و
 * ویرایش‌های کاربر بازنویسی نشوند.
 */
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');

const PRICE_NOTE = 'قیمت بازار — تاریخ ۱۴۰۵/۰۹/۰۹';
const CHUNK_SIZE = 200;

function newId(prefix) {
  return `${prefix}_${randomBytes(12).toString('hex')}`;
}

/**
 * @param {import('pg').Client} client اتصال باز به دیتابیس برنامه
 * @param {string} catalogFile مسیر فایل کاتالوگ
 * @param {(...parts: unknown[]) => void} log
 */
async function ensureMarketCatalog(client, catalogFile, log = () => {}) {
  if (!fs.existsSync(catalogFile)) {
    log('کاتالوگ بازار پیدا نشد:', catalogFile);
    return { inserted: 0, total: 0 };
  }

  let catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  } catch (error) {
    log('خواندن کاتالوگ بازار ناموفق بود:', error?.message || String(error));
    return { inserted: 0, total: 0 };
  }

  const items = Array.isArray(catalog?.items) ? catalog.items : [];
  if (items.length === 0) return { inserted: 0, total: 0 };

  // ۱) دسته‌بندی‌ها (نام دسته یکتاست؛ موجودها دست نمی‌خورند)
  const categoryNames = [...new Set(items.map((item) => item.category).filter(Boolean))];
  for (const [index, name] of categoryNames.entries()) {
    await client.query(
      `INSERT INTO "ProductCategory" (id, name, "sortOrder", "isActive", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, true, now(), now())
       ON CONFLICT (name) DO NOTHING`,
      [newId('cat'), name, 10 + index],
    );
  }

  const { rows: categoryRows } = await client.query(
    'SELECT id, name FROM "ProductCategory" WHERE name = ANY($1::text[])',
    [categoryNames],
  );
  const categoryIdByName = new Map(categoryRows.map((row) => [row.name, row.id]));

  // ۲) کالاهای کاتالوگی که بدون دسته ذخیره شده‌اند ترمیم می‌شوند.
  // در نصب‌های قدیمی‌تر (پیش از افزودن دسته‌بندی) یا درج ناقص، ردیف با categoryId
  // خالی باقی می‌ماند و کالا در انتخاب‌گر زیر «بدون دسته» می‌افتد.
  let repaired = 0;
  const { rows: missingRows } = await client.query(
    `SELECT count(*)::int AS count FROM "Product" WHERE sku LIKE 'MK-%' AND "categoryId" IS NULL`,
  );
  if ((missingRows[0]?.count ?? 0) > 0) {
    const itemsWithCategory = items.filter((item) => categoryIdByName.has(item.category));
    for (let start = 0; start < itemsWithCategory.length; start += CHUNK_SIZE) {
      const chunk = itemsWithCategory.slice(start, start + CHUNK_SIZE);
      const placeholders = chunk.map(
        (_item, index) => `($${index * 2 + 1}::text, $${index * 2 + 2}::text)`,
      );
      const params = chunk.flatMap((item) => [
        String(item.sku),
        categoryIdByName.get(item.category),
      ]);
      const result = await client.query(
        `UPDATE "Product" AS p
            SET "categoryId" = v.category_id, "updatedAt" = now()
           FROM (VALUES ${placeholders.join(', ')}) AS v(sku, category_id)
          WHERE p.sku = v.sku AND p."categoryId" IS NULL`,
        params,
      );
      repaired += result.rowCount ?? 0;
    }
    if (repaired > 0) log(`✓ ${repaired} کالای کاتالوگ که بدون دسته بود ترمیم شد.`);
  }

  // ۳) اگر همه کالاهای کاتالوگ از قبل هستند، کاری لازم نیست
  const { rows: countRows } = await client.query(
    `SELECT count(*)::int AS count FROM "Product" WHERE sku LIKE 'MK-%'`,
  );
  const existing = countRows[0]?.count ?? 0;
  if (existing >= items.length) {
    log(`کاتالوگ بازار از قبل کامل است (${existing} قلم)`);
    return { inserted: 0, total: items.length, repaired };
  }

  // ۴) درج دسته‌ای کالاها (هر ردیف ۸ پارامتر)
  let inserted = 0;
  for (let start = 0; start < items.length; start += CHUNK_SIZE) {
    const chunk = items.slice(start, start + CHUNK_SIZE);
    const placeholders = [];
    const params = [];

    chunk.forEach((item, index) => {
      const base = index * 8;
      placeholders.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, ` +
          `$${base + 6}::"UnitType", 0, $${base + 7}::numeric, $${base + 8}, true, now(), now())`,
      );
      params.push(
        newId('prd'),
        String(item.sku),
        String(item.name),
        categoryIdByName.get(item.category) ?? null,
        item.sub ?? null,
        item.unit ?? 'KILOGRAM',
        String(item.unitPrice ?? 0),
        PRICE_NOTE,
      );
    });

    const result = await client.query(
      `INSERT INTO "Product"
         (id, sku, name, "categoryId", specs, unit, "weightPerUnitKg", "unitPrice", description, "isActive", "createdAt", "updatedAt")
       VALUES ${placeholders.join(', ')}
       ON CONFLICT (sku) DO NOTHING`,
      params,
    );
    inserted += result.rowCount ?? 0;
  }

  log(`✓ ${inserted} قلم کالای بازار به کاتالوگ اضافه شد (${items.length} قلم کل).`);
  return { inserted, total: items.length, repaired };
}

module.exports = { ensureMarketCatalog };
