import ExcelJS from 'exceljs';
import type { OfficialDocument, OfficialParty } from '@/lib/official-document';
import { COLUMN_WEIGHT, type ColumnKey } from '@/lib/doc-types';
import { CONTRACTING_COLUMNS } from '@/lib/contracting-format';
import { contractingRow } from '@/lib/doc-calc';

/**
 * خروجی اکسل همهٔ انواع سند با همان بلوک‌ها و ستون‌های برگه‌های قالب شرکت:
 * فرمول واقعی برای مبالغ هر ردیف و SUM روی «همهٔ» ردیف‌ها، برگهٔ راست‌به‌چپ و جهت چاپ هر قالب.
 * ستون‌ها از B شروع می‌شوند؛ ستون A حاشیه است. (پیش فاکتور رسمی: B ردیف | C شرح | D تعداد |
 * E واحد | F مبلغ واحد | G مبلغ کل | H تخفیف | I پس از تخفیف | J مالیات | K جمع کل)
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

/** اولین ردیف اقلام در پیش فاکتور رسمی (ردیف ۱۲ عنوان ستون‌ها) */
export const EXPORT_FIRST_ITEM_ROW = 13;

type StyleOpts = { bold?: boolean; size?: number; align?: 'right' | 'center' | 'left'; fill?: boolean; wrap?: boolean };

function style(cell: ExcelJS.Cell, opts: StyleOpts = {}) {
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

function colLetter(index: number): string {
  // index 1 = A
  let n = index;
  let out = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    out = String.fromCharCode(65 + m) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function mergeText(ws: ExcelJS.Worksheet, range: string, text: ExcelJS.CellValue, opts: StyleOpts = {}) {
  const [start, end] = range.split(':');
  if (end && end !== start) ws.mergeCells(range);
  const cell = ws.getCell(start);
  cell.value = text;
  style(cell, opts);
  const from = ws.getCell(start);
  const to = ws.getCell(end ?? start);
  for (let r = Number(from.row); r <= Number(to.row); r += 1) {
    for (let c = Number(from.col); c <= Number(to.col); c += 1) {
      ws.getCell(r, c).border = BORDER;
    }
  }
}

function imageExtension(dataUrl: string): 'png' | 'jpeg' | 'gif' | null {
  const m = dataUrl.match(/^data:image\/(png|jpe?g|gif);base64,/i);
  if (!m) return null;
  const ext = m[1].toLowerCase();
  return ext === 'jpg' ? 'jpeg' : (ext as 'png' | 'jpeg' | 'gif');
}

/** تقسیم N ستون (از B) به بازه‌هایی با سهم نسبی؛ خروجی [ستون شروع، ستون پایان] */
function splitColumns(first: number, last: number, shares: number[]): [number, number][] {
  const total = last - first + 1;
  const out: [number, number][] = [];
  let cursor = first;
  const sum = shares.reduce((a, b) => a + b, 0);
  shares.forEach((share, i) => {
    const remaining = shares.length - i - 1;
    let width = i === shares.length - 1 ? last - cursor + 1 : Math.max(1, Math.round((share / sum) * total));
    width = Math.min(width, last - cursor + 1 - remaining);
    out.push([cursor, cursor + width - 1]);
    cursor += width;
  });
  return out;
}

export function buildOfficialWorkbook(doc: OfficialDocument): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = doc.seller.name || 'PishFactor';
  wb.created = new Date();
  const spec = doc.spec;

  const ws = wb.addWorksheet(spec.sheetName, {
    views: [{ rightToLeft: true, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: spec.orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0, footer: 0 },
    },
  });

  const contracting = doc.contracting;
  const keys: string[] = contracting ? CONTRACTING_COLUMNS.map((c) => c.key) : doc.columns.map((c) => c.key);
  const labels: string[] = contracting ? CONTRACTING_COLUMNS.map((c) => c.label) : doc.columns.map((c) => c.label);
  const FIRST = 2; // B
  const LAST = FIRST + keys.length - 1;
  const L = (key: string) => colLetter(FIRST + keys.indexOf(key));
  const A = colLetter(FIRST);
  const Z = colLetter(LAST);

  const scale = spec.orientation === 'portrait' ? 0.75 : 1;
  ws.columns = [
    { width: 2 },
    ...keys.map((key) => {
      const weight = contracting
        ? (CONTRACTING_COLUMNS.find((c) => c.key === key)?.weight ?? 6)
        : COLUMN_WEIGHT[key as ColumnKey];
      return { width: Math.max(6, Math.round(weight * 1.65 * scale)) };
    }),
  ];

  // ------------------------------------------------------------ سربرگ
  // سربرگ: لوگو (راست)، عنوان (وسط)، برچسب و مقدار شماره/تاریخ (چپ؛ همیشه دو خانهٔ جدا)
  const n = keys.length;
  const side = Math.max(1, Math.floor(n * 0.2));
  const logoRange: [number, number] = [FIRST, FIRST + side - 1];
  const metaLabel: [number, number] = [LAST - side, LAST - 1];
  const titleRange: [number, number] = [logoRange[1] + 1, metaLabel[0] - 1];
  if (logoRange[1] > logoRange[0]) ws.mergeCells(1, logoRange[0], 2, logoRange[1]);
  if (doc.logoDataUrl) {
    const ext = imageExtension(doc.logoDataUrl);
    if (ext) {
      const imageId = wb.addImage({ base64: doc.logoDataUrl, extension: ext });
      ws.addImage(imageId, { tl: { col: FIRST - 1 + 0.2, row: 0.15 }, ext: { width: 110, height: 52 } });
    }
  }
  ws.mergeCells(1, titleRange[0], 2, titleRange[1]);
  const title = ws.getCell(1, titleRange[0]);
  title.value = doc.title;
  title.font = { name: FONT, size: 20, bold: true };
  title.alignment = { horizontal: 'center', vertical: 'middle', readingOrder: 'rtl' };
  const meta = (row: number, label: string, value: string) => {
    if (metaLabel[1] > metaLabel[0]) ws.mergeCells(row, metaLabel[0], row, metaLabel[1]);
    const l = ws.getCell(row, metaLabel[0]);
    l.value = label;
    l.font = { name: FONT, size: 11, bold: true };
    l.alignment = { horizontal: 'left', vertical: 'middle', readingOrder: 'rtl' };
    const v = ws.getCell(row, LAST);
    v.value = value;
    v.font = { name: FONT, size: 11, bold: true };
    v.alignment = { horizontal: 'center', vertical: 'middle' };
  };
  meta(1, 'شماره سریال :', doc.number);
  meta(2, 'تاریخ :', doc.dateLabel);
  ws.getRow(1).height = 28;
  ws.getRow(2).height = 28;

  let r = 3;
  const fullRow = (text: string, opts: StyleOpts = {}) => {
    mergeText(ws, `${A}${r}:${Z}${r}`, text, opts);
    ws.getRow(r).height = 20;
    r += 1;
  };
  const cellsRow = (cells: { text: string; share: number }[]) => {
    const ranges = splitColumns(FIRST, LAST, cells.map((c) => c.share));
    cells.forEach((cell, i) => {
      mergeText(ws, `${colLetter(ranges[i][0])}${r}:${colLetter(ranges[i][1])}${r}`, cell.text);
    });
    ws.getRow(r).height = 20;
    r += 1;
  };
  const partyBlock = (titleText: string, party: OfficialParty) => {
    fullRow(titleText, { bold: true, align: 'center', fill: true });
    cellsRow([
      { text: `نام شخص حقیقی / حقوقی : ${party.name}`, share: 3 },
      { text: `کد اقتصادی : ${party.economicCode}`, share: 4 },
      { text: `شماره ثبت / شماره ملی : ${party.nationalId}`, share: 3 },
    ]);
    cellsRow([
      { text: `استان : ${party.province}`, share: 2 },
      { text: `شهرستان : ${party.county}`, share: 1 },
      { text: `کد پستی : ${party.postalCode}`, share: 4 },
      { text: `شهر : ${party.city}`, share: 3 },
    ]);
    cellsRow([
      { text: `نشانی : ${party.address}`, share: 7 },
      { text: `شماره تلفن / نمابر : ${party.phone}`, share: 3 },
    ]);
  };

  if (spec.header === 'official') {
    partyBlock('مشخصات فروشنده', doc.seller);
    partyBlock(spec.partyTitle, doc.buyer);
  } else if (spec.header === 'simple') {
    cellsRow([
      { text: doc.seller.address, share: 7 },
      { text: `تلفن : ${doc.seller.phone}`, share: 3 },
    ]);
    if (doc.sellerSubtitle) fullRow(doc.sellerSubtitle, { align: 'center' });
    fullRow(spec.partyTitle, { bold: true, align: 'center', fill: true });
    cellsRow([
      { text: `${spec.partyNameLabel} : ${doc.buyer.name}`, share: 7 },
      { text: `تلفن : ${doc.buyer.phone}`, share: 3 },
    ]);
    fullRow(`${spec.addressLabel} : ${doc.buyer.address}`);
  } else if (doc.buyer.name || doc.buyer.address) {
    cellsRow([
      { text: `${spec.partyNameLabel} : ${doc.buyer.name}`, share: 6 },
      { text: `${spec.addressLabel} : ${doc.buyer.address}`, share: 4 },
    ]);
  }

  if (!contracting) fullRow('مشخصات کالا یا خدمات مورد معامله', { bold: true, align: 'center', fill: true });

  // ------------------------------------------------------------ عنوان ستون‌ها
  const headerRow = r;
  labels.forEach((label, i) => {
    const cell = ws.getCell(headerRow, FIRST + i);
    cell.value = label;
    style(cell, { bold: true, align: 'center', fill: true, wrap: true, size: 9 });
  });
  ws.getRow(headerRow).height = 42;
  r += 1;

  const setCell = (col: string, row: number, value: ExcelJS.CellValue, numFmt?: string, opts: StyleOpts = {}) => {
    const cell = ws.getCell(`${col}${row}`);
    cell.value = value;
    style(cell, { align: 'center', ...opts });
    if (numFmt) cell.numFmt = numFmt;
  };

  if (contracting) {
    writeContracting();
  } else {
    writeItems();
  }

  function writeContracting() {
    if (!contracting) return;
    const { input, result } = contracting;
    const sectionTotals: string[] = [];
    const lengthCells: string[] = [];
    input.sections.forEach((section, si) => {
      if (section.title) {
        mergeText(ws, `${A}${r}:${Z}${r}`, section.title, { bold: true, fill: true, wrap: true });
        ws.getRow(r).height = section.title.length > 120 ? 32 : 20;
        r += 1;
      }
      const firstRow = r;
      section.rows.forEach((row, ri) => {
        const res = result.sections[si].rows[ri];
        const n = (v: unknown) => {
          const num = Number(String(v ?? '').replace(/,/g, ''));
          return Number.isFinite(num) && num !== 0 ? num : null;
        };
        setCell(L('index'), r, ri + 1);
        setCell(L('description'), r, row.description, undefined, { align: 'right', wrap: true });
        setCell(L('material'), r, row.material ?? '');
        setCell(L('double'), r, row.double ? 'دوبل' : 'ساده');
        setCell(L('height'), r, n(row.height), QTY_FORMAT);
        setCell(L('count'), r, n(row.count), QTY_FORMAT);
        const h = `${L('height')}${r}`;
        const c = `${L('count')}${r}`;
        const wpm = `${L('weightPerMeter')}${r}`;
        const lengthOverride = n(row.lengthOverride);
        setCell(
          L('length'),
          r,
          lengthOverride !== null || !(n(row.height) && n(row.count))
            ? res.length
            : { formula: `ROUND(${h}*${c},3)`, result: res.length },
          QTY_FORMAT,
        );
        setCell(L('weightPerBranch'), r, { formula: `ROUND(${L('branchLength')}${r}*${wpm},3)`, result: res.weightPerBranch }, QTY_FORMAT);
        setCell(L('branchLength'), r, n(row.branchLength), QTY_FORMAT);
        setCell(L('weightPerMeter'), r, n(row.weightPerMeter), QTY_FORMAT);
        setCell(
          L('unitWeight'),
          r,
          n(row.height) ? { formula: `ROUND(${h}*${wpm}*${row.double ? 2 : 1},3)`, result: res.unitWeight } : null,
          QTY_FORMAT,
        );
        const auto = contractingRow({ ...row, weightOverride: undefined }).totalWeight;
        const overridden = n(row.weightOverride) !== null && Math.abs(res.totalWeight - auto) > 0.0005;
        setCell(
          L('totalWeight'),
          r,
          overridden || !(n(row.count) && res.unitWeight > 0)
            ? res.totalWeight
            : { formula: `ROUND(${c}*${L('unitWeight')}${r},3)`, result: res.totalWeight },
          QTY_FORMAT,
        );
        lengthCells.push(`${L('length')}${r}`);
        r += 1;
      });
      const lastRow = Math.max(firstRow, r - 1);
      mergeText(ws, `${A}${r}:${colLetter(LAST - 1)}${r}`, 'وزن آهن آلات به کار برده شده', { bold: true, fill: true });
      setCell(
        Z,
        r,
        section.rows.length ? { formula: `SUM(${Z}${firstRow}:${Z}${lastRow})`, result: result.sections[si].weight } : 0,
        QTY_FORMAT,
        { bold: true, fill: true },
      );
      sectionTotals.push(`${Z}${r}`);
      r += 1;
    });
    const footer = (label: string, value: ExcelJS.CellValue, fmt: string, strong = false) => {
      mergeText(ws, `${A}${r}:${colLetter(LAST - 1)}${r}`, label, { bold: strong, fill: strong });
      setCell(Z, r, value, fmt, { bold: strong, fill: strong });
      const at = `${Z}${r}`;
      r += 1;
      return at;
    };
    const lengthAt = footer('جمع طول (متر)', { formula: lengthCells.length ? `SUM(${lengthCells.join(',')})` : '0', result: result.totalLength }, QTY_FORMAT);
    const weightAt = footer(
      'وزن کل آهن به کار برده شده در این صورت وضعیت (کیلوگرم)',
      { formula: sectionTotals.length ? `SUM(${sectionTotals.join(',')})` : '0', result: result.totalWeight },
      QTY_FORMAT,
      true,
    );
    const priceAt = footer(`قیمت هر کیلو خدمات آهن کشی بر اساس وزن (${doc.currencyLabel})`, Number(String(input.servicePricePerKg ?? 0)), AMOUNT_FORMAT);
    const paintAt = footer(`قیمت هر متر خدمات رنگ آمیزی (${doc.currencyLabel})`, Number(String(input.paintPricePerMeter ?? 0)), AMOUNT_FORMAT);
    const serviceAt = footer(`مبلغ کل خدمات (${doc.currencyLabel})`, { formula: `ROUND(${weightAt}*${priceAt},0)`, result: result.serviceAmount }, AMOUNT_FORMAT);
    const paintTotalAt = footer(`مبلغ کل رنگ (${doc.currencyLabel})`, { formula: `ROUND(${lengthAt}*${paintAt},0)`, result: result.paintAmount }, AMOUNT_FORMAT);
    footer(`مبلغ نهایی (${doc.currencyLabel})`, { formula: `${serviceAt}+${paintTotalAt}`, result: result.finalAmount }, AMOUNT_FORMAT, true);
  }

  function writeItems() {
    const has = (key: ColumnKey) => keys.includes(key);
    const vatFactor = doc.includeVat && spec.vatMode === 'line' ? doc.vatRate / 100 : 0;
    const firstItem = r;
    for (const row of doc.rows) {
      const at = (key: ColumnKey) => `${L(key)}${r}`;
      if (has('index')) setCell(L('index'), r, row.index);
      if (has('productCode')) setCell(L('productCode'), r, row.productCode);
      if (has('shipDate')) setCell(L('shipDate'), r, row.shipDate);
      if (has('description')) setCell(L('description'), r, row.description, undefined, { align: 'right', wrap: true });
      if (has('quantity')) setCell(L('quantity'), r, row.quantity, QTY_FORMAT);
      if (has('unit')) setCell(L('unit'), r, row.unit);
      if (has('unitPrice')) setCell(L('unitPrice'), r, row.unitPrice, AMOUNT_FORMAT);
      if (has('lineTotal')) {
        setCell(L('lineTotal'), r, { formula: `ROUND(${at('quantity')}*${at('unitPrice')},0)`, result: row.lineTotal }, AMOUNT_FORMAT);
      }
      if (has('lineDiscount')) setCell(L('lineDiscount'), r, row.lineDiscount, AMOUNT_FORMAT);
      const base = has('afterDiscount') ? at('afterDiscount') : at('lineTotal');
      if (has('afterDiscount')) {
        setCell(L('afterDiscount'), r, { formula: `${at('lineTotal')}-${at('lineDiscount')}`, result: row.afterDiscount }, AMOUNT_FORMAT);
      }
      if (has('lineVat')) {
        setCell(L('lineVat'), r, vatFactor ? { formula: `ROUND(${base}*${vatFactor},0)`, result: row.lineVat } : row.lineVat, AMOUNT_FORMAT);
      }
      if (has('lineGrandTotal')) {
        setCell(L('lineGrandTotal'), r, { formula: `${base}+${at('lineVat')}`, result: row.lineGrandTotal }, AMOUNT_FORMAT);
      }
      if (has('remark')) setCell(L('remark'), r, row.remark, undefined, { align: 'right', wrap: true });
      ws.getRow(r).height = row.description.length > 48 ? 32 : 20;
      r += 1;
    }
    const lastItem = Math.max(firstItem, r - 1);
    const sumOf = (key: ColumnKey, result: number): ExcelJS.CellValue =>
      doc.rows.length ? { formula: `SUM(${L(key)}${firstItem}:${L(key)}${lastItem})`, result } : 0;

    const showLineTotals = spec.priced && !spec.payments && spec.vatMode !== 'document';
    let totalsCell = '';
    if (showLineTotals) {
      // جمع کل: SUM روی همهٔ ردیف‌ها (برخلاف قالب قدیمی که ردیف آخر را جا می‌انداخت)
      const totalKeys: [ColumnKey, number][] = (
        [
          ['lineTotal', doc.totals.lineTotal],
          ['lineDiscount', doc.totals.lineDiscount],
          ['afterDiscount', doc.totals.afterDiscount],
          ['lineVat', doc.totals.lineVat],
          ['lineGrandTotal', doc.totals.lineGrandTotal],
        ] as [ColumnKey, number][]
      ).filter(([key]) => has(key));
      const firstTotalCol = Math.min(...totalKeys.map(([key]) => keys.indexOf(key)));
      mergeText(ws, `${A}${r}:${colLetter(FIRST + firstTotalCol - 1)}${r}`, 'جمع کل', { bold: true, align: 'center', fill: true });
      for (let i = firstTotalCol; i < keys.length; i += 1) {
        const key = keys[i] as ColumnKey;
        const found = totalKeys.find(([k]) => k === key);
        setCell(colLetter(FIRST + i), r, found ? sumOf(key, found[1]) : null, AMOUNT_FORMAT, { bold: true, fill: true });
      }
      totalsCell = `${Z}${r}`;
      ws.getRow(r).height = 22;
      r += 1;
    }

    const labelRow = (label: string, value: ExcelJS.CellValue, strong = false) => {
      mergeText(ws, `${A}${r}:${colLetter(LAST - 1)}${r}`, label, { bold: strong, fill: strong });
      setCell(Z, r, value, AMOUNT_FORMAT, { bold: strong, fill: strong });
      const at = `${Z}${r}`;
      r += 1;
      return at;
    };

    // صورتحساب چندمرحله‌ای / صورت وضعیت: جمع کل، ارزش افزوده، واریزی، مانده
    let paidCellRow = 0;
    if (doc.summary.length) {
      const subtotal = doc.summary.find((s) => s.key === 'subtotal');
      const vat = doc.summary.find((s) => s.key === 'vat');
      const lineKey: ColumnKey = has('afterDiscount') ? 'afterDiscount' : 'lineTotal';
      const subAt = labelRow('جمع کل', sumOf(lineKey, subtotal?.amount ?? 0), true);
      const rate = doc.includeVat ? doc.vatRate / 100 : 0;
      const vatAt = labelRow('ارزش افزوده', rate ? { formula: `ROUND(${subAt}*${rate},0)`, result: vat?.amount ?? 0 } : (vat?.amount ?? 0));
      let totalAt = subAt;
      if ((vat?.amount ?? 0) > 0) {
        totalAt = labelRow('جمع کل با ارزش افزوده', { formula: `${subAt}+${vatAt}`, result: (subtotal?.amount ?? 0) + (vat?.amount ?? 0) });
      }
      if (spec.payments) {
        paidCellRow = r;
        const paidAt = labelRow('واریزی', doc.paidAmount);
        labelRow('مانده', { formula: `${totalAt}-${paidAt}`, result: doc.remainingAmount }, true);
      }
    }

    if (doc.adjustments.length) {
      const firstAdj = r;
      for (const adj of doc.adjustments) labelRow(adj.label, adj.amount);
      labelRow(
        'مبلغ قابل پرداخت',
        { formula: `${totalsCell || `${Z}${firstAdj - 1}`}+SUM(${Z}${firstAdj}:${Z}${r - 1})`, result: doc.grandTotal },
        true,
      );
    }

    if (spec.priced) {
      const mark = (on: boolean) => (on ? '☑' : '☐');
      const sale = spec.saleTypeRow
        ? `شرایط و نحوه فروش :     ${mark(doc.saleType === 'CASH')} نقدی     ${mark(doc.saleType === 'CREDIT')} غیر نقدی          `
        : '';
      mergeText(ws, `${A}${r}:${Z}${r}`, `${sale}جمع کل به حروف : ${doc.grandTotalInWords}`, { bold: true });
      ws.getRow(r).height = 22;
      r += 1;
    }

    // واریزی‌ها: جدول جداگانه؛ خانهٔ «واریزی» جمع همین جدول است
    if (doc.payments.length) {
      r += 1;
      fullRow('واریزی‌ها', { bold: true, align: 'center', fill: true });
      const ranges = splitColumns(FIRST, LAST, [1, 3, 3, 4]);
      const prow = (cells: ExcelJS.CellValue[], header = false) => {
        cells.forEach((value, i) => {
          const range = `${colLetter(ranges[i][0])}${r}:${colLetter(ranges[i][1])}${r}`;
          mergeText(ws, range, value, { align: i === 3 ? 'right' : 'center', bold: header, fill: header });
          if (!header && i === 2) ws.getCell(`${colLetter(ranges[i][0])}${r}`).numFmt = AMOUNT_FORMAT;
        });
        r += 1;
      };
      prow(['ردیف', 'تاریخ', `مبلغ (${doc.currencyLabel})`, 'توضیحات'], true);
      const firstPay = r;
      for (const p of doc.payments) prow([p.index, p.date, p.amount, p.note]);
      if (paidCellRow) {
        const amountCol = colLetter(ranges[2][0]);
        ws.getCell(`${Z}${paidCellRow}`).value = {
          formula: `SUM(${amountCol}${firstPay}:${amountCol}${r - 1})`,
          result: doc.paidAmount,
        };
      }
    }
  }

  if (doc.bankText) {
    mergeText(ws, `${A}${r}:${Z}${r}`, doc.bankText, { wrap: true, bold: true });
    ws.getRow(r).height = Math.max(22, Math.ceil(doc.bankText.length / 150) * 15 + 6);
    r += 1;
  }

  if (doc.termsLines.length) {
    const text = `توضیحات : ${doc.termsLines.join('   ')}`;
    mergeText(ws, `${A}${r}:${Z}${r}`, text, { wrap: true, size: 9 });
    ws.getRow(r).height = Math.max(30, Math.ceil(text.length / 170) * 15 + 6);
    r += 1;
  }

  const signRanges = splitColumns(FIRST, LAST, spec.signatures.map(() => 1));
  spec.signatures.forEach((label, i) => {
    const range = `${colLetter(signRanges[i][0])}${r}:${colLetter(signRanges[i][1])}${r}`;
    mergeText(ws, range, label, { bold: true, align: 'center' });
    ws.getCell(`${colLetter(signRanges[i][0])}${r}`).alignment = { horizontal: 'center', vertical: 'top', readingOrder: 'rtl' };
  });
  ws.getRow(r).height = 60;
  if (doc.stampDataUrl) {
    const ext = imageExtension(doc.stampDataUrl);
    const stampIndex = spec.signatures.findIndex((label) => /فروشنده|پیمانکار/.test(label));
    if (ext && stampIndex >= 0) {
      const imageId = wb.addImage({ base64: doc.stampDataUrl, extension: ext });
      ws.addImage(imageId, { tl: { col: signRanges[stampIndex][0] - 1 + 0.3, row: r - 1 + 0.35 }, ext: { width: 90, height: 45 } });
    }
  }

  ws.pageSetup.printArea = `${A}1:${Z}${r}`;
  // تکرار سطر عنوان جدول در صفحه‌های بعدی چاپ
  ws.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;
  return wb;
}

export async function officialWorkbookBuffer(doc: OfficialDocument): Promise<Buffer> {
  const wb = buildOfficialWorkbook(doc);
  const data = await wb.xlsx.writeBuffer();
  return Buffer.from(data as ArrayBuffer);
}
