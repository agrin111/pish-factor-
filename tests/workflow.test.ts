import { describe, expect, it, vi } from 'vitest';

// اکشن‌های سرور خارج از درخواست Next اجرا می‌شوند؛ فقط وابستگی‌های درخواست شبیه‌سازی می‌شود.
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { prisma, localStoreAllowed } from '@/lib/db';
import { convertToInvoiceAction, saveQuotationAction } from '@/actions/quotations';
import { initialActionState } from '@/lib/forms';
import { restoreQuotationSnapshot } from '@/lib/revisions';
import { getNextNumberPreview } from '@/lib/numbering';

function payload(overrides: Record<string, unknown> = {}) {
  return {
    buyer: { name: 'مشتری آزمایشی', province: 'تهران', city: 'تهران', phone: '02100000000' },
    docType: 'PROFORMA',
    saleType: 'CASH',
    issueDate: '1405/09/18',
    validDays: 0,
    status: 'DRAFT',
    currency: 'RIAL',
    includeVat: true,
    vatRate: 10,
    transportCost: 0,
    discountAmount: 0,
    notes: '1) شرط نمونه',
    letterheadType: 'MAIN',
    items: [
      { rowIndex: 1, productName: 'قوطی 40*40*2', unit: 'KILOGRAM', quantity: 100, unitPrice: 1_000_000, branchCount: 10 },
      { rowIndex: 2, productName: 'خدمات برش', unit: 'SERVICE', quantity: 1, unitPrice: 500_000, lineDiscount: 100_000 },
    ],
    ...overrides,
  };
}

async function save(data: Record<string, unknown>) {
  const form = new FormData();
  form.set('payload', JSON.stringify(data));
  return saveQuotationAction(initialActionState, form);
}

describe('ذخیرهٔ محلی فقط با اجازهٔ صریح', () => {
  it('بدون DATABASE_URL فقط در تست یا با PISHFACTOR_LOCAL_STORE=1 مجاز است', () => {
    expect(localStoreAllowed({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe(true);
    expect(localStoreAllowed({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(false);
    expect(localStoreAllowed({ NODE_ENV: 'production', PISHFACTOR_LOCAL_STORE: '1' } as NodeJS.ProcessEnv)).toBe(true);
    expect(
      localStoreAllowed({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://x' } as NodeJS.ProcessEnv),
    ).toBe(false);
  });
});

describe('گردش کار سند (ذخیرهٔ محلی آزمایشی)', () => {
  it('شماره‌گذاری 00g166 به بعد، ذخیرهٔ خودکار مشتری و حافظهٔ کالا، نسخهٔ قبلی و تبدیل به فاکتور', async () => {
    expect(await getNextNumberPreview('00g', 166)).toBe('00g166');

    const first = await save(payload());
    expect(first.ok).toBe(true);
    const firstData = first.data as { id: string; number: string };
    expect(firstData.number).toBe('00g166');

    const second = await save(payload({ buyer: { name: 'مشتري آزمايشي' } }));
    expect((second.data as { number: string }).number).toBe('00g167');

    // مشتری با «ی/ي» یکی شمرده می‌شود و دوباره ساخته نمی‌شود
    const customers = await prisma.customer.findMany({ where: { name: { contains: 'آزما' } } });
    expect(customers).toHaveLength(1);
    expect(customers[0].mobile).toBe('');
    expect(customers[0].secondaryPhone).toBe('02100000000');

    // حافظهٔ کالا: دو بار استفاده، آخرین واحد و قیمت
    const memory = await prisma.productMemory.findMany({});
    const box = memory.find((row) => row.name === 'قوطی 40*40*2');
    expect(box?.useCount).toBe(2);
    expect(box?.unit).toBe('KILOGRAM');
    expect(Number(box?.lastUnitPrice.toString())).toBe(1_000_000);

    // جمع‌ها در سرور: مالیات ردیفی روی مبلغ پس از تخفیف
    const created = await prisma.quotation.findUnique({ where: { id: firstData.id }, include: { items: true } });
    expect(Number(created?.grandTotal.toString())).toBe(110_000_000 + 440_000);
    expect(Number(created?.itemsDiscount.toString())).toBe(100_000);
    expect(created?.items.find((i) => i.rowIndex === 1)?.branchCount?.toString()).toBe('10');

    // ویرایش: نسخهٔ قبلی ذخیره می‌شود
    const edited = await save(
      payload({
        id: firstData.id,
        items: [{ rowIndex: 1, productName: 'قوطی 40*40*2', unit: 'KILOGRAM', quantity: 50, unitPrice: 1_100_000 }],
      }),
    );
    expect(edited.ok).toBe(true);
    const revisions = await prisma.quotationRevision.findMany({ where: { quotationId: firstData.id } });
    expect(revisions).toHaveLength(1);
    expect(revisions[0].revisionNo).toBe(1);
    expect(revisions[0].customerName).toBe('مشتری آزمایشی');
    const restored = restoreQuotationSnapshot(revisions[0].snapshot);
    expect(restored?.items).toHaveLength(2);
    expect(Number(restored?.grandTotal.toString())).toBe(110_440_000);

    const afterEdit = await prisma.quotation.findUnique({ where: { id: firstData.id } });
    expect(Number(afterEdit?.grandTotal.toString())).toBe(60_500_000);
    expect(afterEdit?.number).toBe('00g166');

    // تبدیل به فاکتور فروش با همان شماره و یک نسخهٔ قبلی دیگر
    const form = new FormData();
    form.set('id', firstData.id);
    const converted = await convertToInvoiceAction(initialActionState, form);
    expect(converted.ok).toBe(true);
    const invoice = await prisma.quotation.findUnique({ where: { id: firstData.id } });
    expect(invoice?.docType).toBe('INVOICE');
    expect(invoice?.number).toBe('00g166');
    expect(await prisma.quotationRevision.count({ where: { quotationId: firstData.id } })).toBe(2);
  });

  it('سند بدون نام خریدار رد می‌شود', async () => {
    const result = await save(payload({ buyer: { name: '' } }));
    expect(result.ok).toBe(false);
  });
});
