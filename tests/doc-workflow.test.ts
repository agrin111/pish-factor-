import { describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { prisma } from '@/lib/db';
import { saveQuotationAction } from '@/actions/quotations';
import {
  deleteBankAccountAction,
  saveBankAccountAction,
  saveSerialSettingsAction,
  setDefaultBankAccountAction,
} from '@/actions/document-settings';
import { initialActionState } from '@/lib/forms';
import { restoreQuotationSnapshot } from '@/lib/revisions';
import { readBankSnapshot } from '@/lib/bank-accounts';
import { ibanWithCheckDigits } from '@/lib/iban';

/** همهٔ داده‌ها ساختگی‌اند؛ شبا با رقم کنترل برای یک شمارهٔ ساختگی ساخته می‌شود. */
const IBAN_A = ibanWithCheckDigits('0000000000000000000011');
const IBAN_B = ibanWithCheckDigits('0000000000000000000022');

function form(data: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(data)) f.set(k, v);
  return f;
}

function base(overrides: Record<string, unknown> = {}) {
  return {
    buyer: { name: 'مشتری نمونه', phone: '02100000000' },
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
    letterheadType: 'MAIN',
    items: [{ rowIndex: 1, productName: 'کالای نمونه', unit: 'KILOGRAM', quantity: 100, unitPrice: 1_000_000 }],
    ...overrides,
  };
}

async function save(data: Record<string, unknown>) {
  return saveQuotationAction(initialActionState, form({ payload: JSON.stringify(data) }));
}

describe('حساب‌های بانکی در تنظیمات', () => {
  it('شبای نامعتبر رد می‌شود؛ اولین حساب پیش‌فرض می‌شود؛ پیش‌فرض قابل تغییر است', async () => {
    const bad = await saveBankAccountAction(initialActionState, form({ holderName: 'صاحب نمونه', iban: 'IR000000000000000000000000' }));
    expect(bad.ok).toBe(false);

    const a = await saveBankAccountAction(initialActionState, form({ bankName: 'بانک نمونه', holderName: 'صاحب نمونه الف', iban: IBAN_A }));
    expect(a.ok).toBe(true);
    const b = await saveBankAccountAction(
      initialActionState,
      form({ bankName: 'بانک دوم', holderName: 'صاحب نمونه ب', iban: IBAN_B.replace(/(.{4})/g, '$1 '), cardNumber: '0000-0000-0000-0000' }),
    );
    expect(b.ok).toBe(true);
    const accounts = await prisma.bankAccount.findMany({ orderBy: { createdAt: 'asc' } });
    expect(accounts).toHaveLength(2);
    expect(accounts.map((x) => x.isDefault)).toEqual([true, false]);
    expect(accounts[1].iban).toBe(IBAN_B); // فاصله‌ها حذف شده
    expect(accounts[1].cardNumber).toBe('0000000000000000');

    expect((await setDefaultBankAccountAction(initialActionState, form({ id: accounts[1].id }))).ok).toBe(true);
    expect((await prisma.bankAccount.findFirst({ where: { isDefault: true } }))?.iban).toBe(IBAN_B);
    // برگرداندن پیش‌فرض برای آزمون‌های بعدی
    await setDefaultBankAccountAction(initialActionState, form({ id: accounts[0].id }));
  });
});

describe('ذخیرهٔ انواع جدید سند', () => {
  it('صورتحساب چندمرحله‌ای: تاریخ ارسال، واریزی‌ها، مانده و شبای حساب پیش‌فرض (قابل تغییر در سند)', async () => {
    const accounts = await prisma.bankAccount.findMany({ orderBy: { createdAt: 'asc' } });
    const result = await save(
      base({
        docType: 'MULTI_STAGE',
        includeVat: false,
        bankAccountId: accounts[0].id,
        items: [
          { rowIndex: 1, productName: 'کالای نمونه', unit: 'KILOGRAM', quantity: 10, unitPrice: 1_000_000, shipDate: '1405/09/01' },
          { rowIndex: 2, productName: 'کالای دیگر', unit: 'BRANCH', quantity: 2.5, unitPrice: 4_000_000, shipDate: '1405/09/10' },
        ],
        payments: [
          { paidAt: '1405/09/05', amount: 5_000_000, note: 'واریز اول' },
          { paidAt: '1405/09/12', amount: 3_000_000 },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    const id = (result.data as { id: string }).id;
    const saved = await prisma.quotation.findUnique({ where: { id }, include: { items: true, payments: true } });
    expect(saved?.number).toBe('00g166');
    expect(Number(saved?.grandTotal.toString())).toBe(20_000_000);
    expect(Number(saved?.paidAmount.toString())).toBe(8_000_000);
    expect(Number(saved?.remainingAmount.toString())).toBe(12_000_000);
    expect(saved?.items.map((i) => i.shipDate).sort()).toEqual(['1405/09/01', '1405/09/10']);
    expect(saved?.payments).toHaveLength(2);
    expect(readBankSnapshot(saved?.bankSnapshot)?.iban).toBe(IBAN_A);

    // ویرایش با حساب دیگر؛ نسخهٔ قبلی واریزی‌ها و شبای قبلی را نگه می‌دارد
    const edited = await save(
      base({
        id,
        docType: 'MULTI_STAGE',
        includeVat: false,
        bankAccountId: accounts[1].id,
        items: [{ rowIndex: 1, productName: 'کالای نمونه', unit: 'KILOGRAM', quantity: 10, unitPrice: 1_000_000 }],
        payments: [{ paidAt: '1405/09/05', amount: 10_000_000 }],
      }),
    );
    expect(edited.ok).toBe(true);
    const after = await prisma.quotation.findUnique({ where: { id }, include: { payments: true } });
    expect(readBankSnapshot(after?.bankSnapshot)?.iban).toBe(IBAN_B);
    expect(Number(after?.remainingAmount.toString())).toBe(0);
    expect(after?.payments).toHaveLength(1);
    const rev = await prisma.quotationRevision.findFirst({ where: { quotationId: id } });
    const restored = restoreQuotationSnapshot(rev?.snapshot);
    expect(restored?.payments).toHaveLength(2);
    expect(Number(restored?.remainingAmount.toString())).toBe(12_000_000);
    expect(readBankSnapshot(restored?.bankSnapshot)?.iban).toBe(IBAN_A);

    // حذف حساب: اسناد قبلی تصویر حساب را نگه می‌دارند
    expect((await deleteBankAccountAction(initialActionState, form({ id: accounts[1].id }))).ok).toBe(true);
    const kept = await prisma.quotation.findUnique({ where: { id } });
    expect(readBankSnapshot(kept?.bankSnapshot)?.iban).toBe(IBAN_B);
    expect(kept?.bankAccountId).toBeNull();
  });

  it('فاکتور فروش رسمی همیشه شبای حساب پیش‌فرض را می‌گیرد؛ صورت وضعیت بدون انتخاب حساب، شبا ندارد', async () => {
    const inv = await save(base({ docType: 'INVOICE', items: [{ rowIndex: 1, productName: 'کالای نمونه', unit: 'KILOGRAM', quantity: 1, unitPrice: 1000, productCode: 'K-1' }] }));
    const i = await prisma.quotation.findUnique({ where: { id: (inv.data as { id: string }).id }, include: { items: true } });
    expect(readBankSnapshot(i?.bankSnapshot)?.iban).toBe(IBAN_A);
    expect(i?.items[0].productCode).toBe('K-1');
    const st = await save(base({ docType: 'STATEMENT', includeVat: false }));
    const s2 = await prisma.quotation.findUnique({ where: { id: (st.data as { id: string }).id } });
    expect(s2?.bankSnapshot).toBeNull();
  });

  it('صورت حساب غیررسمی: مالیات همیشه صفر، کرایه بار/باسکول/بارگیری ذخیره و در حافظهٔ کالا نمی‌روند', async () => {
    const result = await save(
      base({
        docType: 'INFORMAL_INVOICE',
        includeVat: true, // سرور برای این قالب مالیات را خاموش می‌کند
        items: [
          { rowIndex: 1, productName: 'کالای غیررسمی', unit: 'KILOGRAM', quantity: 250, unitPrice: 1_000_000 },
          { rowIndex: 2, productName: 'کرایه بار', unit: 'SERVICE', quantity: 1, unitPrice: 5_000_000, lineKind: 'FREIGHT' },
          { rowIndex: 3, productName: 'باسکول', unit: 'SERVICE', quantity: 1, unitPrice: 300_000, lineKind: 'WEIGHBRIDGE' },
          { rowIndex: 4, productName: 'بارگیری', unit: 'KILOGRAM', quantity: 250, unitPrice: 2_000, lineKind: 'LOADING' },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    const saved = await prisma.quotation.findUnique({ where: { id: (result.data as { id: string }).id }, include: { items: true } });
    expect(saved?.includeVat).toBe(false);
    expect(Number(saved?.vatAmount.toString())).toBe(0);
    expect(Number(saved?.grandTotal.toString())).toBe(255_800_000);
    expect(saved?.items.map((i) => i.lineKind).sort()).toEqual(['FREIGHT', 'GOODS', 'LOADING', 'WEIGHBRIDGE']);
    expect(Number(saved?.totalWeightKg.toString())).toBe(250);
    const memory = await prisma.productMemory.findMany({});
    expect(memory.some((m) => m.name === 'کرایه بار')).toBe(false);
    expect(saved?.number).toBe('00g169'); // همان سری مشترک 00g (پس از صورتحساب، فاکتور و صورت وضعیت)
  });

  it('صورت وضعیت پیمانکاری: مبلغ نهایی از جدول وزنی؛ فرم درخواست کالا بدون مبلغ', async () => {
    const contracting = await save(
      base({
        docType: 'CONTRACTING',
        items: [],
        contracting: {
          sections: [{ title: 'بخش نمونه', rows: [{ description: 'ستون نمونه', height: 2, count: 10, weightPerMeter: 10 }] }],
          servicePricePerKg: 1000,
          paintPricePerMeter: 500,
        },
      }),
    );
    expect(contracting.ok).toBe(true);
    const c = await prisma.quotation.findUnique({ where: { id: (contracting.data as { id: string }).id } });
    expect(Number(c?.grandTotal.toString())).toBe(200 * 1000 + 20 * 500);

    const request = await save(
      base({
        docType: 'GOODS_REQUEST',
        buyer: { name: 'تأمین‌کنندهٔ نمونه' },
        items: [{ rowIndex: 1, productName: 'کالای درخواستی', unit: 'KILOGRAM', quantity: 500, unitPrice: 999, remark: 'توضیح نمونه' }],
      }),
    );
    expect(request.ok).toBe(true);
    const r = await prisma.quotation.findUnique({ where: { id: (request.data as { id: string }).id }, include: { items: true } });
    expect(Number(r?.grandTotal.toString())).toBe(0);
    expect(r?.items[0].remark).toBe('توضیح نمونه');
    expect(Number(r?.items[0].unitPrice.toString())).toBe(0);
    expect(r?.number).toBe('1'); // سری عددی جدای فرم درخواست
  });

  it('شمارهٔ سریال قابل تنظیم برای هر نوع: عددی (5567 → 5568) و پیشوند جدید', async () => {
    const saved = await saveSerialSettingsAction(
      initialActionState,
      form({ payload: JSON.stringify({ PROFORMA_SIMPLE: { prefix: '', next: 5567, pad: 0 }, SERVICES: { prefix: 'S-', next: 10, pad: 3 } }) }),
    );
    expect(saved.ok).toBe(true);
    const n1 = await save(base({ docType: 'PROFORMA_SIMPLE', includeVat: false }));
    const n2 = await save(base({ docType: 'PROFORMA_SIMPLE', includeVat: false }));
    const s1 = await save(base({ docType: 'SERVICES' }));
    expect((n1.data as { number: string }).number).toBe('5567');
    expect((n2.data as { number: string }).number).toBe('5568');
    expect((s1.data as { number: string }).number).toBe('S-010');
    const bad = await saveSerialSettingsAction(initialActionState, form({ payload: JSON.stringify({ STATEMENT: { prefix: 'A1', next: 1 } }) }));
    expect(bad.ok).toBe(false);
  });

  it('سند غیرپیمانکاری بدون ردیف رد می‌شود', async () => {
    expect((await save(base({ items: [] }))).ok).toBe(false);
  });
});
