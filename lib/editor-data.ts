import { prisma } from '@/lib/db';
import type { EditorCustomer, EditorProductMemory } from '@/components/invoice-editor';
import type { EditorBankAccount } from '@/components/editor/doc-extras';
import { listBankAccounts } from '@/lib/bank-accounts';
import type { CompanySettings } from '@prisma/client';

const MEMORY_LIMIT = 3000;

/** داده‌های پیشنهاد خودکار فرم سند: مشتریان و حافظهٔ کالا */
export async function loadEditorLists(): Promise<{
  customers: EditorCustomer[];
  productMemory: EditorProductMemory[];
  bankAccounts: EditorBankAccount[];
}> {
  const [customers, memory, accounts] = await Promise.all([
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
    listBankAccounts(),
  ]);

  return {
    customers,
    bankAccounts: accounts.map((a) => ({
      id: a.id,
      bankName: a.bankName,
      holderName: a.holderName,
      iban: a.iban,
      isDefault: a.isDefault,
    })),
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
