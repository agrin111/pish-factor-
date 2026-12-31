import { Prisma, type QuotationItem, type QuotationPayment, type UnitType } from '@prisma/client';
import { calcDocument, computeContracting, type ContractingInput } from '@/lib/doc-calc';
import { docSpec, type DocTypeKey, type LineKindKey } from '@/lib/doc-types';
import { ibanWithCheckDigits } from '@/lib/iban';
import { makeItem, makeQuotation } from './fixtures';

/**
 * اسناد ساختگی برای هر نوع قالب (نام‌ها و اعداد کاملاً ساختگی‌اند).
 * مبالغ ذخیره‌شده با همان lib/doc-calc ساخته می‌شوند تا با ذخیرهٔ سرور یکسان باشند.
 */
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

export const FAKE_IBAN = ibanWithCheckDigits('0123456789012345678901');

export interface FixtureRow {
  name: string;
  qty: number;
  price: number;
  unit?: UnitType;
  discount?: number;
  kind?: LineKindKey;
  code?: string;
  shipDate?: string;
  remark?: string;
}

export const SAMPLE_CONTRACTING: ContractingInput = {
  sections: [
    {
      title: 'بخش نمونهٔ الف',
      rows: [
        { description: 'ستون نمونه', material: 'ناودانی نمونه', height: 2, count: 10, weightPerMeter: 10, branchLength: 6 },
        { description: 'ساپورت نمونه', material: 'ناودانی نمونه', double: true, height: 0.5, count: 100, weightPerMeter: 8, branchLength: 6 },
      ],
    },
    { title: 'بخش نمونهٔ ب', rows: [{ description: 'نبشی نمونه', material: 'نبشی نمونه', lengthOverride: 40, weightPerMeter: 2.5, branchLength: 6 }] },
  ],
  servicePricePerKg: 1000,
  paintPricePerMeter: 500,
};

export function defaultRows(type: DocTypeKey): FixtureRow[] {
  switch (type) {
    case 'INFORMAL_INVOICE':
      return [
        { name: 'کالای نمونه', qty: 250, price: 1_000_000 },
        { name: 'کرایه بار', qty: 1, price: 5_000_000, kind: 'FREIGHT', unit: 'SERVICE' },
        { name: 'باسکول', qty: 1, price: 300_000, kind: 'WEIGHBRIDGE', unit: 'SERVICE' },
        { name: 'بارگیری', qty: 250, price: 2_000, kind: 'LOADING' },
      ];
    case 'MULTI_STAGE':
      return [
        { name: 'کالای نمونه الف', qty: 100, price: 1_000_000, shipDate: '1405/09/01' },
        { name: 'کالای نمونه ب', qty: 2.5, price: 4_000_000, unit: 'BRANCH', shipDate: '1405/09/10' },
        { name: 'حمل نمونه', qty: 2, price: 3_000_000, unit: 'SERVICE', shipDate: '1405/09/10' },
      ];
    case 'INVOICE':
      return [
        { name: 'کالای نمونه', qty: 10, price: 1_000_000, code: 'K-001', discount: 500_000 },
        { name: 'کالای دوم', qty: 113.5, price: 2_000_000, code: 'K-002' },
      ];
    case 'SERVICES':
      return [
        { name: 'اجرت نمونه', qty: 1, price: 50_000_000, unit: 'FLOOR' },
        { name: 'خدمات نمونه', qty: 150, price: 100_000, unit: 'PIECE' },
      ];
    case 'GOODS_REQUEST':
    case 'DELIVERY':
      return [
        { name: 'کالای درخواستی نمونه', qty: 500, price: 0, remark: 'توضیح نمونه' },
        { name: 'لوله نمونه', qty: 90, price: 0, unit: 'LINEAR_METER' },
      ];
    case 'CONTRACTING':
      return [];
    default:
      return [
        { name: 'کالای نمونه', qty: 100, price: 1_000_000, discount: 1_000_000 },
        { name: 'کالای دوم', qty: 113.5, price: 2_000_000 },
        { name: 'خدمات نمونه', qty: 2, price: 500_000, unit: 'PIECE' },
      ];
  }
}

export function makeTypedQuotation(
  type: DocTypeKey,
  opts: { rows?: FixtureRow[]; payments?: { date: string; amount: number; note?: string }[]; includeVat?: boolean } = {},
) {
  const spec = docSpec(type);
  const rows = opts.rows ?? defaultRows(type);
  const includeVat = spec.vatMode === 'none' ? false : (opts.includeVat ?? spec.defaultIncludeVat);
  const payments = spec.payments ? (opts.payments ?? [{ date: '1405/09/05', amount: 50_000_000, note: 'واریز نمونه' }]) : [];
  const calc = calcDocument({
    items: rows.map((r) => ({ quantity: r.qty, unitPrice: r.price, lineDiscount: spec.hasDiscount ? r.discount : 0 })),
    vat: { mode: spec.vatMode, include: includeVat, rate: 10 },
    payments: payments.map((p) => ({ amount: p.amount })),
  });
  const items: QuotationItem[] = rows.map((r, i) =>
    makeItem({
      id: `i${i + 1}`,
      rowIndex: i + 1,
      productName: r.name,
      unit: r.unit ?? 'KILOGRAM',
      quantity: D(r.qty),
      unitPrice: D(r.price),
      lineTotal: D(calc.lines[i].lineTotal),
      lineDiscount: D(calc.lines[i].lineDiscount),
      lineVat: D(calc.lines[i].lineVat),
      lineGrandTotal: D(calc.lines[i].lineGrandTotal),
      lineKind: r.kind ?? 'GOODS',
      productCode: r.code ?? null,
      shipDate: r.shipDate ?? null,
      remark: r.remark ?? null,
    }),
  );
  const contracting = spec.contracting ? SAMPLE_CONTRACTING : null;
  const grand = contracting ? computeContracting(contracting).finalAmount : calc.grandTotal;
  const paid = calc.paidAmount;
  const quotation = makeQuotation(
    {
      docType: type,
      includeVat,
      vatRate: D(10),
      itemsSubtotal: D(calc.itemsSubtotal),
      itemsDiscount: D(calc.itemsDiscount),
      vatAmount: D(contracting ? 0 : calc.vatAmount),
      grandTotal: D(grand),
      paidAmount: D(paid),
      remainingAmount: D(grand - paid),
      contracting: contracting as unknown as Prisma.JsonValue,
      bankSnapshot: spec.showsBank
        ? { bankName: 'بانک نمونه', holderName: 'صاحب حساب نمونه', iban: FAKE_IBAN, cardNumber: '', accountNumber: '' }
        : null,
      notes: spec.showsTerms ? '1) شرط نمونه اول.\n2) شرط نمونه دوم.' : null,
    },
    items,
  );
  const paymentRows: QuotationPayment[] = payments.map((p, i) => ({
    id: `p${i + 1}`,
    quotationId: 'q1',
    rowIndex: i + 1,
    paidAt: p.date,
    amount: D(p.amount),
    note: p.note ?? null,
    createdAt: new Date(),
  }));
  return { ...quotation, payments: paymentRows, calc };
}
