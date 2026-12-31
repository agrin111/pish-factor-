import { describe, expect, it } from 'vitest';
import {
  calcDocument,
  calcLine,
  computeContracting,
  contractingRow,
  goodsWeightKg,
  mulRial,
  percentRial,
  rial,
} from '@/lib/doc-calc';

/** همهٔ اعداد ساختگی‌اند (نه از ردیف‌های واقعی اکسل). */
describe('فرمول پیش فاکتور / فاکتور فروش رسمی (مالیات ۱۰٪ روی مبلغ پس از تخفیف)', () => {
  const vat = { mode: 'line' as const, include: true, rate: 10 };

  it('مبلغ کل = تعداد × مبلغ واحد و مالیات ۱۰٪', () => {
    expect(calcLine({ quantity: 100, unitPrice: 1_000_000 }, vat)).toEqual({
      lineTotal: 100_000_000,
      lineDiscount: 0,
      afterDiscount: 100_000_000,
      lineVat: 10_000_000,
      lineGrandTotal: 110_000_000,
    });
  });

  it('تخفیف ردیفی پیش از مالیات کم می‌شود و از مبلغ کل بیشتر نمی‌شود', () => {
    const line = calcLine({ quantity: 10, unitPrice: 1_000_000, lineDiscount: 1_000_000 }, vat);
    expect(line.afterDiscount).toBe(9_000_000);
    expect(line.lineVat).toBe(900_000);
    expect(line.lineGrandTotal).toBe(9_900_000);
    expect(calcLine({ quantity: 1, unitPrice: 500, lineDiscount: 900 }, vat).afterDiscount).toBe(0);
  });

  it('نرخ ۹٪ (قالب قدیمی فاکتور فروش رسمی) با گرد کردن نیم به بالا', () => {
    expect(percentRial(155, 9)).toBe(14); // 13.95 → 14
    expect(calcLine({ quantity: 1, unitPrice: 155 }, { mode: 'line', include: true, rate: 9 }).lineVat).toBe(14);
  });

  it('جمع سند روی همهٔ ردیف‌ها (ردیف آخر جا نمی‌افتد)', () => {
    const doc = calcDocument({
      items: [
        { quantity: 100, unitPrice: 1_000_000 },
        { quantity: 113.5, unitPrice: 2_000_000 },
        { quantity: 2, unitPrice: 500_000 },
      ],
      vat,
    });
    expect(doc.itemsSubtotal).toBe(328_000_000);
    expect(doc.vatAmount).toBe(32_800_000);
    expect(doc.grandTotal).toBe(360_800_000);
  });
});

describe('حساب صحیح ریالی بدون خطای ممیز شناور', () => {
  it('مقدار اعشاری × قیمت دقیق گرد می‌شود', () => {
    expect(mulRial(113.5, 1_999_999)).toBe(226_999_887); // 226,999,886.5
    expect(mulRial(1.005, 1000)).toBe(1005); // در ممیز شناور 1004.9999…
    expect(mulRial(0.1 + 0.2, 10)).toBe(3);
    expect(mulRial('1,250.5', '۲۰۰۰')).toBe(2_501_000);
    expect(rial(2.5)).toBe(3);
    expect(rial(-2.5)).toBe(-3);
  });

  it('مبالغ بزرگ (میلیاردی) دقیق می‌مانند', () => {
    expect(mulRial(12_345.678, 98_765_432)).toBe(1_219_326_221_003);
  });
});

describe('صورت حساب غیررسمی: بدون مالیات، کرایه بار، باسکول و بارگیری (وزن × نرخ)', () => {
  it('ردیف‌های جانبی مثل بقیهٔ ردیف‌ها جمع می‌شوند و مالیات صفر است', () => {
    const kg = goodsWeightKg([
      { quantity: 200, unit: 'KILOGRAM' },
      { quantity: 0.05, unit: 'TON' },
      { quantity: 3, unit: 'PIECE' },
      { quantity: 999, unit: 'KILOGRAM', lineKind: 'LOADING' },
    ]);
    expect(kg).toBe(250);
    const doc = calcDocument({
      items: [
        { quantity: 250, unitPrice: 1_000_000 },
        { quantity: 1, unitPrice: 5_000_000 }, // کرایه بار
        { quantity: 1, unitPrice: 300_000 }, // باسکول
        { quantity: kg, unitPrice: 2_000 }, // بارگیری
      ],
      vat: { mode: 'none', include: true, rate: 10 },
    });
    expect(doc.lines.map((l) => l.lineVat)).toEqual([0, 0, 0, 0]);
    expect(doc.lines[3].lineTotal).toBe(500_000);
    expect(doc.grandTotal).toBe(250_000_000 + 5_000_000 + 300_000 + 500_000);
  });
});

describe('صورتحساب چندمرحله‌ای و صورت وضعیت: ارزش افزوده، واریزی و مانده', () => {
  it('مانده = جمع کل − Σ واریزی‌ها', () => {
    const doc = calcDocument({
      items: [
        { quantity: 10, unitPrice: 1_000_000 },
        { quantity: 2.5, unitPrice: 4_000_000 },
      ],
      vat: { mode: 'document', include: false, rate: 10 },
      payments: [{ amount: 5_000_000 }, { amount: '3,000,000' }],
    });
    expect(doc.netSubtotal).toBe(20_000_000);
    expect(doc.vatAmount).toBe(0);
    expect(doc.paidAmount).toBe(8_000_000);
    expect(doc.remainingAmount).toBe(12_000_000);
  });

  it('ارزش افزوده یک‌جا روی جمع کل (نه ردیفی) و مانده با ارزش افزوده', () => {
    const doc = calcDocument({
      items: [
        { quantity: 1, unitPrice: 105 },
        { quantity: 1, unitPrice: 105 },
      ],
      vat: { mode: 'document', include: true, rate: 10 },
      payments: [{ amount: 100 }],
    });
    // ردیفی: 11 + 11 = 22؛ یک‌جا: گرد(210 × 10٪) = 21
    expect(doc.vatAmount).toBe(21);
    expect(doc.grandTotal).toBe(231);
    expect(doc.remainingAmount).toBe(131);
  });

  it('پیش‌پرداخت بیشتر از جمع، مانده منفی (بستانکار) می‌دهد', () => {
    const doc = calcDocument({
      items: [{ quantity: 1, unitPrice: 1000 }],
      vat: { mode: 'none', include: false, rate: 0 },
      payments: [{ amount: 1500 }],
    });
    expect(doc.remainingAmount).toBe(-500);
  });
});

describe('صورت وضعیت پیمانکاری (وزن هر شاخه، وزن یک متر، وزن کل، قیمت هر کیلو، رنگ)', () => {
  it('فرمول‌های ردیف: طول، وزن هر شاخه، وزن واحد (دوبل ×۲) و وزن کل', () => {
    expect(contractingRow({ description: 'ستون نمونه', height: 2, count: 10, weightPerMeter: 10, branchLength: 6 })).toEqual({
      length: 20,
      weightPerBranch: 60,
      unitWeight: 20,
      totalWeight: 200,
    });
    expect(
      contractingRow({ description: 'ساپورت دوبل', double: true, height: 0.5, count: 100, weightPerMeter: 8 }),
    ).toMatchObject({ length: 50, unitWeight: 8, totalWeight: 800 });
    // فقط طول (بدون ارتفاع/تعداد): وزن = طول × وزن یک متر
    expect(contractingRow({ description: 'نبشی نمونه', lengthOverride: 40, weightPerMeter: 2.5 }).totalWeight).toBe(100);
    // وزن دستی
    expect(contractingRow({ description: 'دستی', height: 1, count: 1, weightPerMeter: 1, weightOverride: 77 }).totalWeight).toBe(77);
  });

  it('جمع بخش‌ها، جمع طول، مبلغ خدمات = وزن کل × قیمت هر کیلو، رنگ = جمع طول × قیمت هر متر', () => {
    const result = computeContracting({
      sections: [
        {
          title: 'بخش الف',
          rows: [
            { description: 'ستون نمونه', height: 2, count: 10, weightPerMeter: 10 },
            { description: 'ساپورت دوبل', double: true, height: 0.5, count: 100, weightPerMeter: 8 },
          ],
        },
        { title: 'بخش ب', rows: [{ description: 'نبشی نمونه', lengthOverride: 40, weightPerMeter: 2.5 }] },
      ],
      servicePricePerKg: 1_000,
      paintPricePerMeter: 500,
    });
    expect(result.sections.map((s) => s.weight)).toEqual([1000, 100]);
    expect(result.totalLength).toBe(110);
    expect(result.totalWeight).toBe(1100);
    expect(result.serviceAmount).toBe(1_100_000);
    expect(result.paintAmount).toBe(55_000);
    expect(result.finalAmount).toBe(1_155_000);
  });
});
