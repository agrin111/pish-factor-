import ExcelJS from 'exceljs';
import { officialColumns, type OfficialDocument, type OfficialParty } from '@/lib/official-document';

/**
 * خروجی اکسل سند رسمی با همان بلوک‌ها و ستون‌های برگهٔ «پیش فاکتور رسمی»:
 * فرمول واقعی برای مبالغ هر ردیف و SUM روی «همهٔ» ردیف‌ها، برگهٔ راست‌به‌چپ و چاپ افقی.
 * ستون‌ها: B ردیف | C شرح | D تعداد | E واحد | F مبلغ واحد | G مبلغ کل | H تخفیف |
 *          I پس از تخفیف | J مالیات | K جمع کل
 */
const FONT = 'Tahoma';
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
};
const SURFACE: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F5' } };
const AMOUNT_FORMAT = '#,##0';
const QTY_FORMAT = '#,##0.###';

export const EXPORT_FIRST_ITEM_ROW = 13;

function style(
  cell: ExcelJS.Cell,
  opts: { bold?: boolean; size?: number; align?: 'right' | 'center' | 'left'; fill?: boolean; wrap?: boolean } = {},
) {
  cell.font = { name: FONT, size: opts.size ?? 10, bold: opts.bold ?? false };
  cell.alignment = {
    horizontal: opts.align ?? 'right',
    vertical: 'middle',
    wrapText: opts.wrap ?? false,
    readingOrder: 'rtl',
  };
  cell.border = BORDER;
  if (opts.fill) cell.fill = SURFACE;
}

function mergeText(
  ws: ExcelJS.Worksheet,
  range: string,
  text: string,
  opts: Parameters<typeof style>[1] = {},
) {
  ws.mergeCells(range);
  const [first] = range.split(':');
  const cell = ws.getCell(first);
  cell.value = text;
  style(cell, opts);
  // کادر دور همهٔ خانه‌های ادغام‌شده
  const [start, end] = range.split(':');
  const from = ws.getCell(start);
  const to = ws.getCell(end ?? start);
  for (let r = Number(from.row); r <= Number(to.row); r += 1) {
    for (let c = Number(from.col); c <= Number(to.col); c += 1) {
      ws.getCell(r, c).border = BORDER;
    }
  }
}

function partyBlock(ws: ExcelJS.Worksheet, top: number, title: string, party: OfficialParty) {
  mergeText(ws, `B${top}:K${top}`, title, { bold: true, align: 'center', fill: true });
  const r1 = top + 1;
  mergeText(ws, `B${r1}:D${r1}`, `نام شخص حقیقی / حقوقی : ${party.name}`);
  mergeText(ws, `E${r1}:H${r1}`, `کد اقتصادی : ${party.economicCode}`);
  mergeText(ws, `I${r1}:K${r1}`, `شماره ثبت / شماره ملی : ${party.nationalId}`);
  const r2 = top + 2;
  mergeText(ws, `B${r2}:C${r2}`, `استان : ${party.province}`);
  ws.getCell(`D${r2}`).value = `شهرستان : ${party.county}`;
  style(ws.getCell(`D${r2}`));
  mergeText(ws, `E${r2}:H${r2}`, `کد پستی : ${party.postalCode}`);
  mergeText(ws, `I${r2}:K${r2}`, `شهر : ${party.city}`);
  const r3 = top + 3;
  mergeText(ws, `B${r3}:H${r3}`, `نشانی : ${party.address}`);
  mergeText(ws, `I${r3}:K${r3}`, `شماره تلفن / نمابر : ${party.phone}`);
  for (const r of [top, r1, r2, r3]) ws.getRow(r).height = 20;
}

function imageExtension(dataUrl: string): 'png' | 'jpeg' | 'gif' | null {
  const m = dataUrl.match(/^data:image\/(png|jpe?g|gif);base64,/i);
  if (!m) return null;
  const ext = m[1].toLowerCase();
  return ext === 'jpg' ? 'jpeg' : (ext as 'png' | 'jpeg' | 'gif');
}

export function buildOfficialWorkbook(doc: OfficialDocument): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = doc.seller.name || 'PishFactor';
  wb.created = new Date();

  const sheetName = doc.docType === 'INVOICE' ? 'فاکتور فروش رسمی' : 'پیش فاکتور رسمی';
  const ws = wb.addWorksheet(sheetName, {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0, footer: 0 },
    },
  });

  ws.columns = [
    { width: 2 }, // A حاشیه
    { width: 6 }, // B ردیف
    { width: 44 }, // C شرح
    { width: 12 }, // D تعداد
    { width: 11 }, // E واحد
    { width: 15 }, // F مبلغ واحد
    { width: 17 }, // G مبلغ کل
    { width: 13 }, // H تخفیف
    { width: 17 }, // I پس از تخفیف
    { width: 16 }, // J مالیات
    { width: 19 }, // K جمع کل
  ];

  // سربرگ
  ws.mergeCells('B1:C2');
  if (doc.logoDataUrl) {
    const ext = imageExtension(doc.logoDataUrl);
    if (ext) {
      const imageId = wb.addImage({ base64: doc.logoDataUrl, extension: ext });
      ws.addImage(imageId, { tl: { col: 1.2, row: 0.15 }, ext: { width: 110, height: 52 } });
    }
  }
  ws.mergeCells('D1:H2');
  const title = ws.getCell('D1');
  title.value = doc.title;
  title.font = { name: FONT, size: 20, bold: true };
  title.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl' };
  const meta = (row: number, label: string, value: string) => {
    ws.mergeCells(`I${row}:J${row}`);
    const l = ws.getCell(`I${row}`);
    l.value = label;
    l.font = { name: FONT, size: 11, bold: true };
    l.alignment = { horizontal: 'left', vertical: 'middle', readingOrder: 'rtl' };
    const v = ws.getCell(`K${row}`);
    v.value = value;
    v.font = { name: FONT, size: 11, bold: true };
    v.alignment = { horizontal: 'center', vertical: 'middle' };
  };
  meta(1, 'شماره سریال :', doc.number);
  meta(2, 'تاریخ :', doc.dateLabel);
  ws.getRow(1).height = 28;
  ws.getRow(2).height = 28;

  partyBlock(ws, 3, 'مشخصات فروشنده', doc.seller);
  partyBlock(ws, 7, 'مشخصات خریدار', doc.buyer);

  mergeText(ws, 'B11:K11', 'مشخصات کالا یا خدمات مورد معامله', { bold: true, align: 'center', fill: true });

  const columns = officialColumns(doc.currencyLabel);
  const letters = ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
  columns.forEach((col, i) => {
    const cell = ws.getCell(`${letters[i]}12`);
    cell.value = col.label;
    style(cell, { bold: true, align: 'center', fill: true, wrap: true, size: 9 });
  });
  ws.getRow(12).height = 42;

  const vatFactor = doc.includeVat ? doc.vatRate / 100 : 0;
  let r = EXPORT_FIRST_ITEM_ROW;
  for (const row of doc.rows) {
    const set = (col: string, value: ExcelJS.CellValue, numFmt?: string, align: 'right' | 'center' = 'center') => {
      const cell = ws.getCell(`${col}${r}`);
      cell.value = value;
      style(cell, { align, wrap: col === 'C' });
      if (numFmt) cell.numFmt = numFmt;
    };
    set('B', row.index);
    set('C', row.description, undefined, 'right');
    set('D', row.quantity, QTY_FORMAT);
    set('E', row.unit);
    set('F', row.unitPrice, AMOUNT_FORMAT);
    set('G', { formula: `ROUND(D${r}*F${r},0)`, result: row.lineTotal }, AMOUNT_FORMAT);
    set('H', row.lineDiscount, AMOUNT_FORMAT);
    set('I', { formula: `G${r}-H${r}`, result: row.afterDiscount }, AMOUNT_FORMAT);
    set('J', { formula: `ROUND(I${r}*${vatFactor},0)`, result: row.lineVat }, AMOUNT_FORMAT);
    set('K', { formula: `I${r}+J${r}`, result: row.lineGrandTotal }, AMOUNT_FORMAT);
    ws.getRow(r).height = row.description.length > 48 ? 32 : 20;
    r += 1;
  }
  const lastItem = Math.max(EXPORT_FIRST_ITEM_ROW, r - 1);

  // جمع کل: SUM روی همهٔ ردیف‌ها (برخلاف قالب قدیمی که ردیف آخر را جا می‌انداخت)
  const totalsRow = r;
  mergeText(ws, `B${totalsRow}:F${totalsRow}`, 'جمع کل', { bold: true, align: 'center', fill: true });
  const sums: [string, number][] = [
    ['G', doc.totals.lineTotal],
    ['H', doc.totals.lineDiscount],
    ['I', doc.totals.afterDiscount],
    ['J', doc.totals.lineVat],
    ['K', doc.totals.lineGrandTotal],
  ];
  for (const [col, result] of sums) {
    const cell = ws.getCell(`${col}${totalsRow}`);
    cell.value = { formula: `SUM(${col}${EXPORT_FIRST_ITEM_ROW}:${col}${lastItem})`, result };
    style(cell, { bold: true, align: 'center', fill: true });
    cell.numFmt = AMOUNT_FORMAT;
  }
  ws.getRow(totalsRow).height = 22;
  r += 1;

  if (doc.adjustments.length) {
    const firstAdj = r;
    for (const adj of doc.adjustments) {
      mergeText(ws, `B${r}:J${r}`, adj.label);
      const cell = ws.getCell(`K${r}`);
      cell.value = adj.amount;
      style(cell, { align: 'center' });
      cell.numFmt = AMOUNT_FORMAT;
      r += 1;
    }
    mergeText(ws, `B${r}:J${r}`, 'مبلغ قابل پرداخت', { bold: true, fill: true });
    const cell = ws.getCell(`K${r}`);
    cell.value = { formula: `K${totalsRow}+SUM(K${firstAdj}:K${r - 1})`, result: doc.grandTotal };
    style(cell, { bold: true, align: 'center', fill: true });
    cell.numFmt = AMOUNT_FORMAT;
    r += 1;
  }

  const mark = (on: boolean) => (on ? '☑' : '☐');
  mergeText(
    ws,
    `B${r}:K${r}`,
    `شرایط و نحوه فروش :     ${mark(doc.saleType === 'CASH')} نقدی     ${mark(doc.saleType === 'CREDIT')} غیر نقدی          جمع کل به حروف : ${doc.grandTotalInWords}`,
    { bold: true },
  );
  ws.getRow(r).height = 22;
  r += 1;

  if (doc.termsLines.length) {
    const text = `توضیحات : ${doc.termsLines.join('   ')}`;
    mergeText(ws, `B${r}:K${r}`, text, { wrap: true, size: 9 });
    ws.getRow(r).height = Math.max(30, Math.ceil(text.length / 170) * 15 + 6);
    r += 1;
  }

  mergeText(ws, `B${r}:F${r}`, 'مهر و امضاء فروشنده', { bold: true, align: 'center' });
  mergeText(ws, `G${r}:K${r}`, 'مهر و امضاء خریدار', { bold: true, align: 'center' });
  ws.getCell(`B${r}`).alignment = { horizontal: 'center', vertical: 'top', readingOrder: 'rtl' };
  ws.getCell(`G${r}`).alignment = { horizontal: 'center', vertical: 'top', readingOrder: 'rtl' };
  ws.getRow(r).height = 60;

  ws.pageSetup.printArea = `B1:K${r}`;
  // تکرار سطر عنوان جدول در صفحه‌های بعدی چاپ
  ws.pageSetup.printTitlesRow = '12:12';
  return wb;
}

export async function officialWorkbookBuffer(doc: OfficialDocument): Promise<Buffer> {
  const wb = buildOfficialWorkbook(doc);
  const data = await wb.xlsx.writeBuffer();
  return Buffer.from(data as ArrayBuffer);
}
