import { prisma } from '@/lib/db';
import type { EditorCustomer, EditorProductMemory } from '@/components/invoice-editor';
import type { CompanySettings } from '@prisma/client';

const MEMORY_LIMIT = 3000;

/** داده‌های پیشنهاد خودکار فرم سند: مشتریان و حافظهٔ کالا */
export async function loadEditorLists(): Promise<{
  customers: EditorCustomer[];
  productMemory: EditorProductMemory[];
}> {
  const [customers, memory] = await Promise.all([
    prisma.customer.findMany({
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        name: true,
        mobile: true,
        secondaryPhone: true,
        nationalId: true,
        economicCode: true,
        province: true,
        county: true,
        city: true,
        postalCode: true,
        address: true,
      },
    }),
    prisma.productMemory.findMany({
      orderBy: [{ useCount: 'desc' }, { lastUsedAt: 'desc' }],
      take: MEMORY_LIMIT,
    }),
  ]);

  return {
    customers,
    productMemory: memory.map((row) => ({
      id: row.id,
      name: row.name,
      unit: row.unit,
      lastUnitPrice: row.lastUnitPrice.toString(),
      useCount: row.useCount,
      lastUsedAt: row.lastUsedAt.toISOString(),
    })),
  };
}

export function editorDefaults(company: CompanySettings) {
  return {
    currency: company.currency,
    includeVat: company.defaultIncludeVat,
    vatRate: company.defaultVatRate.toString(),
    validDays: company.defaultValidDays,
    paymentTerms: company.defaultPaymentTerms,
    deliveryTerms: company.defaultDeliveryTerms,
    notes: company.defaultNotes,
  };
}
