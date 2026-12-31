import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildOfficialDocument } from '@/lib/official-document';
import { buildOfficialWorkbook } from '@/lib/excel-export';
import { parseOfficialWorkbook, sideRowKind } from '@/lib/excel-import';
import { renderQuotationPdf } from '@/lib/pdf';
import { DOC_TYPE_KEYS, docSpec, type DocTypeKey } from '@/lib/doc-types';
import { formatIban } from '@/lib/iban';
import { makeCompany } from './helpers/fixtures';
import { FAKE_IBAN, makeTypedQuotation } from './helpers/doc-fixtures';

async function roundTrip(type: DocTypeKey) {
  const q = makeTypedQuotation(type);
  const doc = buildOfficialDocument(q, makeCompany());
  const wb = buildOfficialWorkbook(doc);
  const buffer = await wb.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer as ArrayBuffer);
  return { q, doc, wb, result: parseOfficialWorkbook(loaded) };
}

describe('مدل سند برای هر قالب', () => {
  it('ستون‌های هر نوع سند مطابق برگهٔ اکسل', () => {
    const cols = (t: DocTypeKey) => buildOfficialDocument(makeTypedQuotation(t), makeCompany()).columns.map((c) => c.key);
    expect(cols('PROFORMA')).toHaveLength(10);
    expect(cols('INVOICE')).toContain('productCode');
    expect(cols('INFORMAL_INVOICE')).toEqual(['index', 'description', 'quantity', 'unit', 'unitPrice', 'lineTotal', 'lineVat', 'lineGrandTotal']);
    expect(cols('MULTI_STAGE')).toEqual(['index', 'shipDate', 'description', 'quantity', 'unit', 'unitPrice', 'lineTotal']);
    expect(cols('GOODS_REQUEST')).toEqual(['index', 'description', 'quantity', 'unit', 'remark']);
  });

  it('صورتحساب چندمرحله‌ای: جمع کل، ارزش افزوده، واریزی و مانده؛ شبای حساب انتخاب‌شده', () => {
    const doc = buildOfficialDocument(makeTypedQuotation('MULTI_STAGE'), makeCompany());
    // 100,000,000 + 10,000,000 + 6,000,000 = 116,000,000؛ واریزی 50,000,000
    expect(doc.summary.map((s) => [s.key, s.amount])).toEqual([
      ['subtotal', 116_000_000],
      ['vat', 0],
      ['paid', 50_000_000],
      ['remaining', 66_000_000],
    ]);
    expect(doc.bankText).toContain(FAKE_IBAN);
    expect(formatIban(FAKE_IBAN)).toContain(' ');
    expect(doc.bankText).toContain('صاحب حساب نمونه');
    expect(doc.termsLines).toEqual([]);
  });

  it('شبا فقط روی انواعی که شبا دارند چاپ می‌شود', () => {
    const q = makeTypedQuotation('PROFORMA');
    const doc = buildOfficialDocument({ ...q, bankSnapshot: { iban: FAKE_IBAN, holderName: 'x', bankName: '' } }, makeCompany());
    expect(doc.bank).toBeNull();
    expect(buildOfficialDocument(makeTypedQuotation('INVOICE'), makeCompany()).bank?.iban).toBe(FAKE_IBAN);
  });

  it('صورت حساب غیررسمی: ردیف‌های جانبی بدون واحد و مالیات صفر', () => {
    const doc = buildOfficialDocument(makeTypedQuotation('INFORMAL_INVOICE'), makeCompany());
    expect(doc.rows.map((r) => r.kind)).toEqual(['GOODS', 'FREIGHT', 'WEIGHBRIDGE', 'LOADING']);
    expect(doc.rows[1].unit).toBe('');
    expect(doc.totals.lineVat).toBe(0);
    expect(doc.grandTotal).toBe(255_800_000);
    expect(doc.adjustments).toEqual([]);
  });

  it('صورت وضعیت پیمانکاری: مبلغ نهایی از جدول وزنی', () => {
    const doc = buildOfficialDocument(makeTypedQuotation('CONTRACTING'), makeCompany());
    expect(doc.contracting?.result.totalWeight).toBe(1100);
    expect(doc.contracting?.result.finalAmount).toBe(1_155_000);
    expect(doc.grandTotal).toBe(1_155_000);
  });

  it('تصویر مهر از تنظیمات در مدل سند می‌آید', () => {
    const stamp = 'data:image/png;base64,iVBORw0KGgo=';
    expect(buildOfficialDocument(makeTypedQuotation('PROFORMA'), makeCompany({ stampDataUrl: stamp })).stampDataUrl).toBe(stamp);
  });
});

describe('خروجی و ورود اکسل برای همهٔ قالب‌ها (رفت و برگشت با دادهٔ ساختگی)', () => {
  for (const type of DOC_TYPE_KEYS) {
    it(`${type}: نوع سند، ردیف‌ها و جمع‌ها پس از خروجی و ورود یکسان می‌مانند`, async () => {
      const { q, doc, result } = await roundTrip(type);
      expect(result.docType).toBe(type);
      expect(result.number).toBe('00g166');
      expect(result.buyer.name).toBe('مشتری نمونه');
      expect(result.computedTotal).toBe(doc.grandTotal);
      expect(result.totalMismatch).toBe(false);
      if (type === 'CONTRACTING') {
        expect(result.contracting?.sections).toHaveLength(2);
        expect(result.contracting?.sections[0].title).toBe('بخش نمونهٔ الف');
        expect(result.contracting?.sections[0].rows[1]).toMatchObject({ double: true, height: 0.5, count: 100, weightPerMeter: 8 });
        expect(result.contracting?.servicePricePerKg).toBe(1000);
        expect(result.contracting?.paintPricePerMeter).toBe(500);
        return;
      }
      expect(result.rows).toHaveLength(q.items.length);
      result.rows.forEach((row, i) => {
        expect(row.description).toBe(q.items[i].productName);
        expect(row.quantity).toBe(Number(q.items[i].quantity.toString()));
        if (docSpec(type).priced) expect(row.unitPrice).toBe(Number(q.items[i].unitPrice.toString()));
      });
      if (type === 'INFORMAL_INVOICE') expect(result.rows.map((r) => r.lineKind)).toEqual(['GOODS', 'FREIGHT', 'WEIGHBRIDGE', 'LOADING']);
      if (type === 'INVOICE') expect(result.rows.map((r) => r.productCode)).toEqual(['K-001', 'K-002']);
      if (type === 'MULTI_STAGE') expect(result.rows.map((r) => r.shipDate)).toEqual(['1405/09/01', '1405/09/10', '1405/09/10']);
      if (type === 'GOODS_REQUEST' || type === 'DELIVERY') expect(result.rows[0].remark).toBe('توضیح نمونه');
      if (docSpec(type).payments) {
        expect(result.payments).toEqual([{ date: '1405/09/05', amount: 50_000_000, note: 'واریز نمونه' }]);
        expect(result.computedRemaining).toBe(doc.remainingAmount);
      }
      if (docSpec(type).vatMode === 'line' && type !== 'PROFORMA_SIMPLE') expect(result.vatRate).toBe(10);
    });
  }

  it('فرمول‌های اکسل: مالیات ردیفی، SUM همهٔ ردیف‌ها و مانده = جمع − واریزی', async () => {
    const { wb: informal } = await roundTrip('INFORMAL_INVOICE');
    const ws = informal.worksheets[0];
    expect(ws.pageSetup.orientation).toBe('portrait');
    const formulas: string[] = [];
    ws.eachRow((row) => row.eachCell((cell) => {
      const v = cell.value as ExcelJS.CellFormulaValue;
      if (v && typeof v === 'object' && 'formula' in v) formulas.push(v.formula);
    }));
    expect(formulas.some((f) => /^SUM\(G\d+:G\d+\)$/.test(f))).toBe(true);

    const { wb: multi } = await roundTrip('MULTI_STAGE');
    const mf: string[] = [];
    multi.worksheets[0].eachRow((row) => row.eachCell((cell) => {
      const v = cell.value as ExcelJS.CellFormulaValue;
      if (v && typeof v === 'object' && 'formula' in v) mf.push(v.formula);
    }));
    expect(mf.some((f) => /^H\d+-H\d+$/.test(f))).toBe(true); // مانده
  });
});

/** برگهٔ ساختگی با چیدمان قالب «صورت حساب فروش» (Sheet3): ستون مالیات صفر و ردیف‌های جانبی */
function informalTemplateLike(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet3');
  ws.mergeCells('D1:G2');
  ws.getCell('D1').value = 'صورت حساب فروش';
  ws.getCell('H1').value = 'تاریخ:    1405/09/18   ';
  ws.getCell('B5').value = 'مشخصات خريدار';
  ws.getCell('B6').value = '  نام شخص حقيقي / حقوقي : مشتري نمونه';
  ws.getCell('B7').value = '  نشاني پروژه : پروژهٔ نمونه';
  ws.getCell('H7').value = 'شماره تلفن:02100000000';
  ws.getCell('B8').value = 'مشخصات كالا يا خدمات مورد معامله';
  const head = ['رديف', 'شرح كالا يا خدمات', 'تعداد', 'واحد ', 'مبلغ واحد (ريال )', 'مبلغ كل (ريال)', 'جمع ماليات وعوارض (ريال)', 'جمع مبلغ كل بعلاوه جمع ماليات و عوارض (ريال)'];
  head.forEach((h, i) => (ws.getCell(9, 2 + i).value = h));
  const rows: [string, number, string, number][] = [
    ['کالای نمونه', 200, 'کیلو گرم', 1_000_000],
    ['کرایه بار', 1, '', 4_000_000],
    ['باسکول', 1, '', 250_000],
    ['بارگیری', 200, '', 2_000],
  ];
  rows.forEach(([d, q, u, p], i) => {
    const r = 10 + i;
    ws.getCell(r, 2).value = i + 1;
    ws.getCell(r, 3).value = d;
    ws.getCell(r, 4).value = q;
    ws.getCell(r, 5).value = u;
    ws.getCell(r, 6).value = p;
    ws.getCell(r, 7).value = { formula: `F${r}*D${r}`, result: q * p };
    ws.getCell(r, 8).value = 0;
    ws.getCell(r, 9).value = { formula: `H${r}+G${r}`, result: q * p };
  });
  ws.getCell('B14').value = 'شرايط و نحوه فروش:    نقدي';
  ws.getCell('E14').value = 'جمع کل';
  ws.getCell('I14').value = { formula: 'SUM(I10:I13)', result: 204_650_000 };
  return wb;
}

/** برگهٔ ساختگی با چیدمان «صورتحساب فروش» چندمرحله‌ای: تاریخ ارسال، جمع کل، ارزش افزوده، واریزی، مانده */
function multiStageTemplateLike(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('فاکتور فروش');
  ws.getCell('B1').value = 'صورتحساب فروش ';
  ws.getCell('M2').value = 'شماره سریال :';
  ws.getCell('O2').value = 'TST7';
  ws.getCell('M3').value = 'تاریخ :';
  ws.getCell('O3').value = '1405/09/20';
  ws.getCell('B4').value = 'مشخصات خريدار';
  ws.getCell('B5').value = ' آقای/خانم/شرکت:  مشتری نمونه ';
  ws.getCell('B6').value = '  نشاني پروژه : ';
  ws.getCell('B7').value = 'مشخصات كالا يا خدمات مورد معامله';
  ['رديف', 'تاریخ ارسال ', 'شرح كالا يا خدمات', '', 'تعداد', '', 'واحد', '', 'مبلغ واحد (ريال )', '', '', '', 'جمع کل (ریال)'].forEach((h, i) => {
    if (h) ws.getCell(8, 2 + i).value = h;
  });
  const rows: [string, string, number, string, number][] = [
    ['1405/09/01', 'کالای نمونه', 10, 'کیلوگرم', 1_000_000],
    ['1405/09/15', 'کالای دیگر', 4, 'شاخه', 2_500_000],
  ];
  rows.forEach(([date, d, q, u, p], i) => {
    const r = 9 + i;
    ws.getCell(r, 2).value = i + 1;
    ws.getCell(r, 3).value = date;
    ws.getCell(r, 4).value = d;
    ws.getCell(r, 6).value = q;
    ws.getCell(r, 8).value = u;
    ws.getCell(r, 10).value = p;
    ws.getCell(r, 14).value = { formula: `F${r}*J${r}`, result: q * p };
  });
  ws.getCell('B11').value = 3; // ردیف خالی شماره‌دار قالب
  ws.getCell('N11').value = { formula: 'F11*J11', result: 0 };
  ws.getCell('B12').value = 'جمع کل';
  ws.getCell('N12').value = { formula: 'SUM(N9:Q11)', result: 20_000_000 };
  ws.getCell('B13').value = 'ارزش افزوده';
  ws.getCell('N13').value = 0;
  ws.getCell('B14').value = 'واریزی ';
  ws.getCell('N14').value = 15_000_000;
  ws.getCell('B15').value = 'مانده ';
  ws.getCell('N15').value = { formula: 'N12+N13-N14', result: 5_000_000 };
  return wb;
}

describe('ورود از برگه‌های هم‌چیدمان با قالب شرکت (ساختگی)', () => {
  it('صورت حساب غیررسمی با کرایه بار، باسکول و بارگیری تشخیص داده می‌شود', () => {
    const result = parseOfficialWorkbook(informalTemplateLike());
    expect(result.docType).toBe('INFORMAL_INVOICE');
    expect(result.dateText).toBe('1405/09/18');
    expect(result.buyer.name).toBe('مشتری نمونه');
    expect(result.buyer.address).toBe('پروژهٔ نمونه');
    expect(result.rows.map((r) => r.lineKind)).toEqual(['GOODS', 'FREIGHT', 'WEIGHBRIDGE', 'LOADING']);
    expect(result.rows[1].unit).toBe('SERVICE');
    expect(result.includeVat).toBe(false);
    expect(result.computedTotal).toBe(204_650_000);
    expect(result.totalMismatch).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it('صورتحساب چندمرحله‌ای: تاریخ ارسال، واریزی و مانده', () => {
    const result = parseOfficialWorkbook(multiStageTemplateLike());
    expect(result.docType).toBe('MULTI_STAGE');
    expect(result.number).toBe('TST7');
    expect(result.buyer.name).toBe('مشتری نمونه');
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1]).toMatchObject({ shipDate: '1405/09/15', unit: 'BRANCH', quantity: 4 });
    expect(result.payments).toEqual([{ date: '', amount: 15_000_000, note: 'واریزی (از اکسل)' }]);
    expect(result.computedTotal).toBe(20_000_000);
    expect(result.computedRemaining).toBe(5_000_000);
    expect(result.totalMismatch).toBe(false);
  });

  it('شرح ردیف‌های جانبی', () => {
    expect(sideRowKind('کرایه بار')).toBe('FREIGHT');
    expect(sideRowKind(' باسکول ')).toBe('WEIGHBRIDGE');
    expect(sideRowKind('بارگیری')).toBe('LOADING');
    expect(sideRowKind('کالای نمونه')).toBe('GOODS');
  });
});

describe('PDF هر قالب', () => {
  for (const type of DOC_TYPE_KEYS) {
    it(`${type}: PDF معتبر با جهت صفحهٔ قالب`, async () => {
      const pdf = await renderQuotationPdf(makeTypedQuotation(type), makeCompany());
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      const box = pdf.toString('latin1').match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
      const landscape = Number(box?.[1]) > Number(box?.[2]);
      expect(landscape).toBe(docSpec(type).orientation === 'landscape');
    });
  }
});
