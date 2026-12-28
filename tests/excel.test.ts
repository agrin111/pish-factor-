import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { mapUnit, parseOfficialWorkbook, splitNumberedTerms } from '@/lib/excel-import';
import { buildOfficialWorkbook } from '@/lib/excel-export';
import { buildOfficialDocument } from '@/lib/official-document';
import { makeCompany, makeItem, makeQuotation } from './helpers/fixtures';

/**
 * کتاب کار ساختگی با چیدمان برگهٔ «پیش فاکتور رسمی» (همان ستون‌ها و ادغام‌ها)،
 * برچسب‌ها با ي/ك عربی، عدد به‌صورت متن و فرمول SUM ناقص (بدون ردیف آخر).
 * هیچ داده‌ای از فایل‌های واقعی مشتری استفاده نشده است.
 */
function syntheticWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('برگه دیگر').getCell('A1').value = 'یادداشت';
  const ws = wb.addWorksheet('پیش فاکتور رسمی');
  const put = (addr: string, value: ExcelJS.CellValue, merge?: string) => {
    if (merge) ws.mergeCells(merge);
    ws.getCell(addr).value = value;
  };
  put('F1', 'پیش فاکتور ', 'F1:Q2');
  put('T1', 'شماره سريال :', 'T1:U1');
  put('V1', 'TST100');
  put('T2', 'تاریخ :', 'T2:U2');
  put('V2', '۱۴۰۵/۰۹/۱۸');
  put('B3', 'مشخصات فروشنده', 'B3:V3');
  put('B4', '  نام شخص حقيقي / حقوقي : فروشنده نمونه ', 'B4:E4');
  put('B7', 'مشخصات خريدار', 'B7:V7');
  put('B8', '  نام شخص حقيقي / حقوقي : مشتري نمونه ', 'B8:O8');
  put('P8', 'شماره ثبت/شماره ملی : 12345', 'P8:V8');
  put('B9', '  نشاني :  استان :   تهران  ', 'B9:C9');
  put('D9', '  شهرستان :   ', 'D9:E9');
  put('F9', 'کد پستی : 1111111111', 'F9:O9');
  put('P9', ' شهر : تهران', 'P9:V9');
  put('B10', '  نشاني : خیابان نمونه پلاک 1', 'B10:O10');
  put('P10', ' شماره تلفن / نمابر: 02100000000', 'P10:V10');
  put('B11', 'مشخصات كالا يا خدمات مورد معامله', 'B11:V11');
  put('B12', 'رديف');
  put('C12', 'شرح كالا يا خدمات', 'C12:E12');
  put('F12', 'تعداد');
  put('G12', 'واحد ');
  put('H12', 'مبلغ واحد (ريال )', 'H12:I12');
  put('J12', 'مبلغ كل (ريال)', 'J12:M12');
  put('N12', 'مبلغ تخفيف', 'N12:O12');
  put('P12', 'مبلغ كل پس از تخفيف (ريال)', 'P12:Q12');
  put('R12', 'جمع ماليات وعوارض (ريال)');
  put('S12', 'جمع مبلغ كل بعلاوه جمع ماليات و عوارض (ريال)', 'S12:V12');
  const rows: [string, ExcelJS.CellValue, string, ExcelJS.CellValue][] = [
    ['کالای نمونه الف  10 شاخه', 100, 'کیلو گرم', 1000000],
    ['کالای نمونه ب', '113.5', 'کیلو', '2,000,000'],
    ['خدمات نمونه', 2, 'عدد', 500000],
  ];
  rows.forEach(([desc, qty, unit, price], i) => {
    const r = 13 + i;
    put(`B${r}`, i + 1);
    put(`C${r}`, desc, `C${r}:E${r}`);
    put(`F${r}`, qty);
    put(`G${r}`, unit);
    put(`H${r}`, price, `H${r}:I${r}`);
    const total = Number(String(qty)) * Number(String(price).replace(/,/g, ''));
    put(`J${r}`, { formula: `H${r}*F${r}`, result: total }, `J${r}:M${r}`);
    put(`R${r}`, { formula: `J${r}*10%`, result: total / 10 });
    put(`S${r}`, { formula: `J${r}+R${r}`, result: total * 1.1 }, `S${r}:V${r}`);
  });
  put('B16', 'شرايط و نحوه فروش    نقدی    غير نقدي', 'B16:F16');
  put('G16', 'جمع کل');
  // خطای قالب اصلی: SUM بدون ردیف آخر
  put('S16', { formula: 'SUM(S13:V14)', result: 349_800_000 }, 'S16:V16');
  put('B18', 'توضیحات : شرط اول نمونه 2).شرط دوم نمونه. 3) شرط سوم', 'B18:V18');
  wb.views = [{ x: 0, y: 0, width: 1000, height: 1000, visibility: 'visible', activeTab: 1 } as ExcelJS.WorkbookView];
  return wb;
}

describe('ورود از اکسل (قالب پیش فاکتور رسمی)', () => {
  it('برگهٔ فعال را می‌خواند و سربرگ، خریدار و ردیف‌ها را استخراج می‌کند', () => {
    const result = parseOfficialWorkbook(syntheticWorkbook());
    expect(result.sheetName).toBe('پیش فاکتور رسمی');
    expect(result.sheetNames).toEqual(['برگه دیگر', 'پیش فاکتور رسمی']);
    expect(result.number).toBe('TST100');
    expect(result.dateText).toBe('1405/09/18');
    expect(result.docType).toBe('PROFORMA');
    expect(result.buyer.name).toBe('مشتری نمونه');
    expect(result.buyer.nationalId).toBe('12345');
    expect(result.buyer.province).toBe('تهران');
    expect(result.buyer.county).toBe('');
    expect(result.buyer.city).toBe('تهران');
    expect(result.buyer.postalCode).toBe('1111111111');
    expect(result.buyer.address).toBe('خیابان نمونه پلاک 1');
    expect(result.buyer.phone).toBe('02100000000');
    expect(result.rows).toHaveLength(3);
    expect(result.rows[1]).toMatchObject({ quantity: 113.5, unit: 'KILOGRAM', unitPrice: 2_000_000 });
    expect(result.rows[2].unit).toBe('PIECE');
    expect(result.includeVat).toBe(true);
    expect(result.vatRate).toBe(10);
  });

  it('جمع را روی همهٔ ردیف‌ها دوباره محاسبه می‌کند و مغایرت جمع اکسل را گزارش می‌دهد', () => {
    const result = parseOfficialWorkbook(syntheticWorkbook());
    // 100,000,000 + 227,000,000 + 1,000,000 = 328,000,000 → با مالیات 360,800,000
    expect(result.computedSubtotal).toBe(328_000_000);
    expect(result.computedTotal).toBe(360_800_000);
    expect(result.excelTotal).toBe(349_800_000);
    expect(result.totalMismatch).toBe(true);
  });

  it('متن توضیحات را به بندهای شماره‌دار تبدیل می‌کند', () => {
    const result = parseOfficialWorkbook(syntheticWorkbook());
    expect(result.terms.split('\n')).toEqual(['1) شرط اول نمونه', '2) شرط دوم نمونه', '3) شرط سوم']);
    expect(splitNumberedTerms('توضیحات : الف 2) ب')).toBe('1) الف\n2) ب');
  });

  it('برگهٔ بدون جدول کالا خطای روشن فارسی می‌دهد', () => {
    expect(() => parseOfficialWorkbook(syntheticWorkbook(), 'برگه دیگر')).toThrow(/شرح کالا یا خدمات/);
  });

  it('واحدهای رایج اکسل را به واحدهای سامانه نگاشت می‌کند', () => {
    expect(mapUnit('کیلو گرم')).toBe('KILOGRAM');
    expect(mapUnit('متر طول')).toBe('LINEAR_METER');
    expect(mapUnit('متر')).toBe('METER');
    expect(mapUnit('طبقه')).toBe('FLOOR');
    expect(mapUnit('مترمربع')).toBe('SQUARE_METER');
    expect(mapUnit('نامشخص')).toBeNull();
  });
});

describe('خروجی اکسل', () => {
  const D = (v: number) => new Prisma.Decimal(v);
  const items = [
    makeItem({ id: 'a', rowIndex: 1, productName: 'کالای نمونه', branchCount: D(10), lengthMeters: D(6) }),
    makeItem({
      id: 'b',
      rowIndex: 2,
      productName: 'کالای دوم',
      quantity: D(113.5),
      unitPrice: D(2_000_000),
      lineTotal: D(227_000_000),
      lineVat: D(22_700_000),
      lineGrandTotal: D(249_700_000),
    }),
  ];
  const quotation = makeQuotation({ grandTotal: D(260_700_000) }, items);

  it('فرمول ردیف‌ها و SUM روی همهٔ ردیف‌ها، برگهٔ راست‌به‌چپ و چاپ افقی دارد', () => {
    const wb = buildOfficialWorkbook(buildOfficialDocument(quotation, makeCompany()));
    const ws = wb.worksheets[0];
    expect(ws.views[0]).toMatchObject({ rightToLeft: true });
    expect(ws.pageSetup.orientation).toBe('landscape');
    expect((ws.getCell('G13').value as ExcelJS.CellFormulaValue).formula).toBe('ROUND(D13*F13,0)');
    expect((ws.getCell('K15').value as ExcelJS.CellFormulaValue).formula).toBe('SUM(K13:K14)');
    expect((ws.getCell('K15').value as ExcelJS.CellFormulaValue).result).toBe(260_700_000);
    expect(ws.getCell('C13').value).toBe('کالای نمونه — 10 شاخه 6 متری');
    expect(ws.getCell('D14').value).toBe(113.5);
  });

  it('فایل خروجی دوباره با همان تجزیه‌گر ورود خوانده می‌شود', async () => {
    const wb = buildOfficialWorkbook(buildOfficialDocument(quotation, makeCompany()));
    const buffer = await wb.xlsx.writeBuffer();
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    const result = parseOfficialWorkbook(loaded);
    expect(result.number).toBe('00g166');
    expect(result.buyer.name).toBe('مشتری نمونه');
    expect(result.buyer.postalCode).toBe('1111111111');
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1].quantity).toBe(113.5);
    expect(result.computedTotal).toBe(260_700_000);
    expect(result.totalMismatch).toBe(false);
  });
});
