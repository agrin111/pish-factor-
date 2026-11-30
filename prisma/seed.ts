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
import { REAL_COMPANY_PROFILE, REAL_INVOICE_PRODUCTS } from '../lib/catalog-seed';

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
