import { Prisma, type Customer, type UnitType } from '@prisma/client';
import { nameKey } from '@/lib/normalize';

/** مشخصات خریدار همان‌طور که در فرم سند تایپ می‌شود */
export interface BuyerInput {
  customerId?: string;
  name: string;
  economicCode?: string;
  nationalId?: string;
  province?: string;
  county?: string;
  city?: string;
  postalCode?: string;
  address?: string;
  phone?: string;
  mobile?: string;
}

const clean = (value: string | null | undefined) => {
  const trimmed = String(value ?? '').trim();
  return trimmed ? trimmed : undefined;
};

/**
 * ذخیرهٔ خودکار مشتری هنگام ذخیرهٔ سند: اگر مشتری‌ای با همین نام (پس از یکسان‌سازی
 * ی/ک و فاصله‌ها) وجود داشته باشد به‌روزرسانی می‌شود، وگرنه ساخته می‌شود.
 * فیلدهای خالی فرم، اطلاعات قبلی مشتری را پاک نمی‌کنند.
 */
export async function rememberCustomer(
  tx: Prisma.TransactionClient,
  buyer: BuyerInput,
  userId: string,
): Promise<Customer> {
  const key = nameKey(buyer.name);
  let match: Customer | null = null;

  if (buyer.customerId) {
    const byId = await tx.customer.findUnique({ where: { id: buyer.customerId } });
    if (byId && nameKey(byId.name) === key) match = byId;
  }
  if (!match) {
    const candidates = await tx.customer.findMany({
      select: { id: true, name: true },
      orderBy: { updatedAt: 'desc' },
    });
    const found = candidates.find((candidate) => nameKey(candidate.name) === key);
    if (found) match = await tx.customer.findUnique({ where: { id: found.id } });
  }

  const fields = {
    economicCode: clean(buyer.economicCode),
    nationalId: clean(buyer.nationalId),
    province: clean(buyer.province),
    county: clean(buyer.county),
    city: clean(buyer.city),
    postalCode: clean(buyer.postalCode),
    address: clean(buyer.address),
    secondaryPhone: clean(buyer.phone),
    mobile: clean(buyer.mobile),
  };

  if (match) {
    const data: Prisma.CustomerUpdateInput = { name: buyer.name.trim() };
    for (const [field, value] of Object.entries(fields)) {
      if (value !== undefined) (data as Record<string, unknown>)[field] = value;
    }
    return tx.customer.update({ where: { id: match.id }, data });
  }

  return tx.customer.create({
    data: {
      name: buyer.name.trim(),
      mobile: fields.mobile ?? '',
      secondaryPhone: fields.secondaryPhone ?? null,
      customerType: fields.economicCode || fields.nationalId ? 'COMPANY' : 'INDIVIDUAL',
      economicCode: fields.economicCode ?? null,
      nationalId: fields.nationalId ?? null,
      province: fields.province ?? null,
      county: fields.county ?? null,
      city: fields.city ?? null,
      postalCode: fields.postalCode ?? null,
      address: fields.address ?? null,
      createdById: userId,
    },
  });
}

export interface ProductMemoryInput {
  productName: string;
  unit: UnitType;
  unitPrice: Prisma.Decimal | number | string;
}

/**
 * ذخیرهٔ خودکار شرح کالاها در «حافظهٔ کالا» (نام + آخرین واحد + آخرین قیمت +
 * تعداد استفاده + آخرین استفاده). شرح‌های تکراری در یک سند یک بار شمرده می‌شوند.
 */
export async function rememberProducts(
  tx: Prisma.TransactionClient,
  items: ProductMemoryInput[],
  now: Date = new Date(),
): Promise<number> {
  const byKey = new Map<string, ProductMemoryInput>();
  for (const item of items) {
    const name = String(item.productName ?? '').replace(/\s+/g, ' ').trim();
    const key = nameKey(name);
    if (!key) continue;
    byKey.set(key, { ...item, productName: name });
  }

  for (const [key, item] of byKey) {
    const price = new Prisma.Decimal(item.unitPrice.toString());
    const existing = await tx.productMemory.findUnique({ where: { nameKey: key } });
    if (existing) {
      await tx.productMemory.update({
        where: { id: existing.id },
        data: {
          name: item.productName,
          unit: item.unit,
          lastUnitPrice: price,
          useCount: existing.useCount + 1,
          lastUsedAt: now,
        },
      });
    } else {
      await tx.productMemory.create({
        data: {
          name: item.productName,
          nameKey: key,
          unit: item.unit,
          lastUnitPrice: price,
          useCount: 1,
          lastUsedAt: now,
        },
      });
    }
  }
  return byKey.size;
}

/** ترتیب پیشنهادها: پرکاربردترین، سپس جدیدترین */
export function sortProductSuggestions<T extends { useCount: number; lastUsedAt: Date | string }>(
  rows: T[],
): T[] {
  return [...rows].sort((a, b) => {
    if (b.useCount !== a.useCount) return b.useCount - a.useCount;
    return new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime();
  });
}
