/**
 * ایجاد داده‌های اولیه:
 *   - تنظیمات پیش‌فرض شرکت (بر اساس پیش‌فاکتور واقعی)
 *   - حساب کاربری سیستمی (بدون رمز عبور)
 *   - شمارندهٔ شمارهٔ سریال (00g166)
 *
 * داده‌های نمایشی فقط با متغیر محیطی SEED_DEMO=1 ساخته می‌شوند:
 *   SEED_DEMO=1 npm run db:seed
 */
import { PrismaClient } from '@prisma/client';
import { REAL_COMPANY_PROFILE } from '../lib/company-defaults';
import { sequenceKey } from '../lib/numbering-format';

const prisma = new PrismaClient();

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

  // کاتالوگ آماده کالا درج نمی‌شود: کالاها هنگام صدور سند تایپ و خودکار در «حافظهٔ کالا» ذخیره می‌شوند.

  // شمارهٔ سریال: اولین سند جدید 00g166
  const key = sequenceKey(REAL_COMPANY_PROFILE.numberPrefix);
  await prisma.numberSequence.upsert({
    where: { key },
    create: { key, value: REAL_COMPANY_PROFILE.numberStart - 1 },
    update: {},
  });

  if (process.env.SEED_DEMO === '1') {
    const admin = await prisma.user.findUnique({ where: { username } });
    if (admin) {
      const demoCustomer = await prisma.customer.findFirst({ where: { name: 'مشتری نمونه' } });
      if (!demoCustomer) {
        await prisma.customer.create({
          data: {
            name: 'مشتری نمونه',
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
