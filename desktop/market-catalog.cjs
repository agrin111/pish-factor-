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

/** کلید مقایسهٔ کد کالا (حذف فاصله و یکسان‌سازی حروف لاتین) */
function skuKey(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

/**
 * کلید مقایسهٔ نام کالا: یکسان‌سازی ی/ک عربی، حذف نیم‌فاصله و فاصله‌های اضافه
 * تا کالاهایی که نامشان با نسخهٔ کاتالوگ کمی متفاوت ذخیره شده هم پیدا شوند.
 */
function nameKey(value) {
  return String(value ?? '')
    .replace(/[\u064A\u0649]/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .replace(/[\u200C\u200D\u200E\u200F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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

  // ۱) دسته‌بندی‌ها (نام دسته یکتاست؛ موجودها دست نمی‌خورند). ترتیب بر اساس
  // تعداد کالاست تا دسته‌های پرکاربرد بالای فهرست انتخاب‌گر قرار بگیرند.
  const categoryCount = new Map();
  for (const item of items) {
    if (!item.category) continue;
    categoryCount.set(item.category, (categoryCount.get(item.category) || 0) + 1);
  }
  const categoryNames = [...categoryCount.keys()].sort(
    (a, b) => categoryCount.get(b) - categoryCount.get(a) || a.localeCompare(b, 'fa'),
  );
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

  // ۲) هر کالایی که بدون دسته است یا به دستهٔ ناموجود اشاره می‌کند به دستهٔ خودش
  // وصل می‌شود. ابتدا با کد کالا و اگر کد در کاتالوگ نبود با نام کالا تطبیق داده
  // می‌شود؛ کالاهایی که دستهٔ معتبر دارند (ویرایش دستی کاربر) دست نمی‌خورند.
  const categoryBySku = new Map();
  const categoryByName = new Map();
  for (const item of items) {
    const categoryId = categoryIdByName.get(item.category);
    if (!categoryId) continue;
    categoryBySku.set(skuKey(item.sku), categoryId);
    categoryByName.set(nameKey(item.name), categoryId);
  }

  const { rows: orphanRows } = await client.query(
    `SELECT p.id, p.sku, p.name
       FROM "Product" p
      WHERE p."categoryId" IS NULL
         OR NOT EXISTS (SELECT 1 FROM "ProductCategory" c WHERE c.id = p."categoryId")`,
  );

  let repaired = 0;
  const unmatched = [];
  const targets = [];
  for (const row of orphanRows) {
    const categoryId =
      categoryBySku.get(skuKey(row.sku)) ?? categoryByName.get(nameKey(row.name));
    if (categoryId) targets.push([row.id, categoryId]);
    else if (unmatched.length < 5) unmatched.push(`${row.sku} — ${row.name}`);
  }

  for (let start = 0; start < targets.length; start += CHUNK_SIZE) {
    const chunk = targets.slice(start, start + CHUNK_SIZE);
    const placeholders = chunk.map(
      (_pair, index) => `($${index * 2 + 1}::text, $${index * 2 + 2}::text)`,
    );
    const params = chunk.flatMap(([id, categoryId]) => [id, categoryId]);
    const result = await client.query(
      `UPDATE "Product" AS p
          SET "categoryId" = v.category_id, "updatedAt" = now()
         FROM (VALUES ${placeholders.join(', ')}) AS v(id, category_id)
        WHERE p.id = v.id`,
      params,
    );
    repaired += result.rowCount ?? 0;
  }

  if (repaired > 0) log(`✓ ${repaired} کالا به دستهٔ خودش متصل شد.`);
  if (unmatched.length > 0) {
    log(
      `هشدار: ${orphanRows.length - repaired} کالا بدون دسته ماند ` +
        `(کد یا نامشان در کاتالوگ نیست): ${unmatched.join(' | ')}`,
    );
  }

  const { rows: statsRows } = await client.query(
    `SELECT (SELECT count(*)::int FROM "Product") AS products,
            (SELECT count(*)::int FROM "ProductCategory") AS categories`,
  );
  log(
    `دسته‌بندی: ${statsRows[0]?.categories ?? 0} دسته، ${statsRows[0]?.products ?? 0} کالا، ` +
      `${orphanRows.length - repaired} کالا بدون دسته`,
  );

  // ۳) اگر همه کالاهای کاتالوگ از قبل هستند، کاری لازم نیست
  const { rows: countRows } = await client.query(
    `SELECT count(*)::int AS count FROM "Product" WHERE sku LIKE 'MK-%'`,
  );
  const existing = countRows[0]?.count ?? 0;
  if (existing >= items.length) {
    log(`کاتالوگ بازار از قبل کامل است (${existing} قلم)`);
    return { inserted: 0, total: items.length, repaired, uncategorized: orphanRows.length - repaired };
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
        null,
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
  return { inserted, total: items.length, repaired, uncategorized: orphanRows.length - repaired };
}

module.exports = { ensureMarketCatalog };
