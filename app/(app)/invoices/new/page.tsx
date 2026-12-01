import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { InvoiceEditor } from '@/components/invoice-editor';
import { ensureProductCategories } from '@/lib/product-categories';

export const dynamic = 'force-dynamic';

export default async function NewInvoicePage() {
  await requireUser();
  await ensureProductCategories();
  const company = await getCompanySettings();

  const [customers, products, categories, quotedItems] = await Promise.all([
    prisma.customer.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        mobile: true,
        secondaryPhone: true,
        companyOrProject: true,
        nationalId: true,
        economicCode: true,
        city: true,
        address: true,
      },
    }),
    prisma.product.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        sku: true,
        name: true,
        categoryId: true,
        factory: true,
        specs: true,
        size: true,
        thickness: true,
        length: true,
        unit: true,
        unitPrice: true,
        weightPerUnitKg: true,
      },
    }),
    prisma.productCategory.findMany({
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, sortOrder: true },
    }),
    // تعداد استفادهٔ هر کالا در پیش‌فاکتورها: مبنای فهرست «پرتقاضا» در انتخاب‌گر
    prisma.quotationItem.findMany({ select: { productId: true } }),
  ]);

  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const usageByProduct = new Map<string, number>();
  for (const item of quotedItems) {
    if (!item.productId) continue;
    usageByProduct.set(item.productId, (usageByProduct.get(item.productId) ?? 0) + 1);
  }

  return (
    <InvoiceEditor
      customers={customers}
      products={products.map((product) => {
        const category = product.categoryId ? categoryById.get(product.categoryId) : undefined;
        return {
          ...product,
          unitPrice: product.unitPrice.toString(),
          weightPerUnitKg: product.weightPerUnitKg.toString(),
          categoryName: category?.name ?? null,
          categorySortOrder: category?.sortOrder ?? null,
          usageCount: usageByProduct.get(product.id) ?? 0,
        };
      })}
      defaults={{
        currency: company.currency,
        includeVat: company.defaultIncludeVat,
        vatRate: company.defaultVatRate.toString(),
        validDays: company.defaultValidDays,
        paymentTerms: company.defaultPaymentTerms,
        deliveryTerms: company.defaultDeliveryTerms,
        notes: company.defaultNotes,
      }}
    />
  );
}
