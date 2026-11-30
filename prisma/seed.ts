/**
 * ایجاد داده‌های اولیه:
 *   - تنظیمات پیش‌فرض شرکت (بر اساس پیش‌فاکتور واقعی)
 *   - حساب کاربری سیستمی (بدون رمز عبور)
 *   - دسته‌بندی‌های پایه و کاتالوگ کالای واقعی
 *
 * داده‌های نمایشی فقط با متغیر محیطی SEED_DEMO=1 ساخته می‌شوند:
 *   SEED_DEMO=1 npm run db:seed
 */
import { PrismaClient } from '@prisma/client';
import {
  MARKET_CATEGORIES,
  MARKET_PRICE_NOTE,
  MARKET_PRODUCTS,
  REAL_COMPANY_PROFILE,
  REAL_INVOICE_PRODUCTS,
} from '../lib/catalog-seed';

const prisma = new PrismaClient();

const CATEGORIES = [
  { name: 'مصالح ساختمانی', sortOrder: 1 },
  { name: 'آهن آلات ساختمانی', sortOrder: 2 },
  { name: 'ابزار آلات ساختمانی', sortOrder: 3 },
  { name: 'تاسیسات', sortOrder: 4 },
  { name: 'آلیاژی', sortOrder: 5 },
];

async function main() {
  const username = (process.env.SEED_ADMIN_USERNAME ?? 'admin').toLowerCase();
  const fullName = process.env.SEED_ADMIN_NAME ?? 'مدیر سیستم';

  await prisma.companySettings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      ...REAL_COMPANY_PROFILE,
    },
    update: {},
  });

  const existingUser = await prisma.user.findUnique({ where: { username } });
  if (!existingUser) {
    await prisma.user.create({
      data: {
        username,
        fullName,
        // سامانه رمز عبور ندارد؛ ستون برای سازگاری با ساختار داده خالی می‌ماند.
        passwordHash: '',
        role: 'ADMIN',
        isActive: true,
      },
    });
    console.log(`✓ کاربر سیستمی ساخته شد — نام: ${fullName}`);
  } else {
    console.log(`• کاربر «${username}» از قبل وجود دارد.`);
  }

  for (const category of CATEGORIES) {
    await prisma.productCategory.upsert({
      where: { name: category.name },
      create: category,
      update: {},
    });
  }
  console.log('✓ دسته‌بندی‌های کالا آماده است.');

  const steelCategory = await prisma.productCategory.findUnique({
    where: { name: 'آهن آلات ساختمانی' },
  });

  for (const product of REAL_INVOICE_PRODUCTS) {
    await prisma.product.upsert({
      where: { sku: product.sku },
      create: {
        sku: product.sku,
        name: product.name,
        categoryId: steelCategory?.id ?? null,
        specs: product.specs ?? null,
        size: product.size ?? null,
        length: product.length ?? null,
        unit: product.unit,
        weightPerUnitKg: 0,
        unitPrice: product.unitPrice,
        description: product.description ?? null,
      },
      update: {},
    });
  }
  console.log(`✓ ${REAL_INVOICE_PRODUCTS.length} قلم کالای کاتالوگ آماده است.`);

  // کاتالوگ کامل بازار: دسته‌بندی‌ها و کالاهای روز در همان فیلدهای استاندارد کالا
  for (const category of MARKET_CATEGORIES) {
    await prisma.productCategory.upsert({
      where: { name: category.name },
      create: category,
      update: {},
    });
  }
  console.log(`✓ ${MARKET_CATEGORIES.length} دسته‌بندی کالای بازار آماده است.`);

  const marketCategories = await prisma.productCategory.findMany({
    where: { name: { in: MARKET_CATEGORIES.map((category) => category.name) } },
    select: { id: true, name: true },
  });
  const categoryIdByName = new Map(marketCategories.map((category) => [category.name, category.id]));

  const CHUNK_SIZE = 100;
  for (let index = 0; index < MARKET_PRODUCTS.length; index += CHUNK_SIZE) {
    const chunk = MARKET_PRODUCTS.slice(index, index + CHUNK_SIZE);
    await prisma.$transaction(
      chunk.map((product) => {
        const data = {
          name: product.name,
          categoryId: categoryIdByName.get(product.category) ?? null,
          specs: product.sub,
          unit: product.unit,
          weightPerUnitKg: 0,
          unitPrice: product.unitPrice,
          description: MARKET_PRICE_NOTE,
        };
        return prisma.product.upsert({
          where: { sku: product.sku },
          create: { sku: product.sku, ...data },
          update: data,
        });
      }),
    );
    if ((index / CHUNK_SIZE) % 10 === 0) {
      console.log(`  … ${Math.min(index + CHUNK_SIZE, MARKET_PRODUCTS.length)}/${MARKET_PRODUCTS.length}`);
    }
  }
  console.log(`✓ ${MARKET_PRODUCTS.length} قلم کالای بازار به کاتالوگ اضافه/بروزرسانی شد.`);

  if (process.env.SEED_DEMO === '1') {
    const admin = await prisma.user.findUnique({ where: { username } });
    if (admin) {
      const demoCustomer = await prisma.customer.findFirst({ where: { mobile: '09120000000' } });
      if (!demoCustomer) {
        await prisma.customer.create({
          data: {
            name: 'مشتری نمونه',
            mobile: '09120000000',
            companyOrProject: 'پروژه نمایشی',
            customerType: 'COMPANY',
            city: 'تهران',
            address: 'تهران، خیابان نمونه',
            notes: 'داده نمایشی محیط توسعه',
            createdById: admin.id,
          },
        });
      }
    }

    console.log('✓ داده‌های نمایشی (SEED_DEMO=1) ساخته شد.');
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
