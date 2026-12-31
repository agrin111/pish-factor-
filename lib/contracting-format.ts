import type { ContractingInput, ContractingResult } from '@/lib/doc-calc';
import { formatAmount, formatQty } from '@/lib/invoice-format';

/** ستون‌های جدول صورت وضعیت پیمانکاری (برگهٔ «Sheet4») */
export const CONTRACTING_COLUMNS = [
  { key: 'index', label: 'ردیف', weight: 3 },
  { key: 'description', label: 'شرح', weight: 24 },
  { key: 'material', label: 'نوع متریال (سایز)', weight: 9 },
  { key: 'double', label: 'دوبل / تک', weight: 6 },
  { key: 'height', label: 'ارتفاع / طول', weight: 6 },
  { key: 'count', label: 'تعداد کل', weight: 6 },
  { key: 'length', label: 'طول', weight: 7 },
  { key: 'weightPerBranch', label: 'وزن هر شاخه', weight: 7 },
  { key: 'branchLength', label: 'متراژ شاخه', weight: 6 },
  { key: 'weightPerMeter', label: 'وزن یک متر', weight: 6 },
  { key: 'unitWeight', label: 'وزن واحد', weight: 7 },
  { key: 'totalWeight', label: 'وزن کل', weight: 8 },
] as const;

const q = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) && n !== 0 ? formatQty(n) : '';
};

/** ردیف‌های نمایشی (متن هر خانه) برای HTML، PDF و اکسل */
export function contractingDisplayRows(input: ContractingInput, result: ContractingResult) {
  return input.sections.map((section, si) => ({
    title: section.title,
    weight: formatQty(result.sections[si]?.weight ?? 0),
    rows: section.rows.map((row, ri) => {
      const r = result.sections[si].rows[ri];
      return [
        String(ri + 1),
        row.description,
        row.material ?? '',
        row.double ? 'دوبل' : 'ساده',
        q(row.height),
        q(row.count),
        q(r.length),
        q(r.weightPerBranch),
        q(row.branchLength),
        q(row.weightPerMeter),
        q(r.unitWeight),
        formatQty(r.totalWeight),
      ];
    }),
  }));
}

export function contractingFooter(input: ContractingInput, result: ContractingResult, currency = 'ریال') {
  return [
    { label: 'جمع طول (متر)', value: formatQty(result.totalLength) },
    { label: 'وزن کل آهن به کار برده شده در این صورت وضعیت (کیلوگرم)', value: formatQty(result.totalWeight) },
    { label: `قیمت هر کیلو خدمات آهن کشی بر اساس وزن (${currency})`, value: formatAmount(Number(String(input.servicePricePerKg ?? 0))) },
    { label: `قیمت هر متر خدمات رنگ آمیزی (${currency})`, value: formatAmount(Number(String(input.paintPricePerMeter ?? 0))) },
    { label: `مبلغ کل خدمات (وزن کل × قیمت هر کیلو) (${currency})`, value: formatAmount(result.serviceAmount) },
    { label: `مبلغ کل رنگ (جمع طول × قیمت هر متر) (${currency})`, value: formatAmount(result.paintAmount) },
    { label: `مبلغ نهایی (${currency})`, value: formatAmount(result.finalAmount), strong: true },
  ];
}
