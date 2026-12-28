import type { CellValue, Workbook, Worksheet } from 'exceljs';
import type { DocType, UnitType } from '@prisma/client';
import { computeTotals } from '@/lib/money';
import { compactKey, normalizeFa } from '@/lib/normalize';
import { normalizeNumberString } from '@/lib/format';

/**
 * خواندن برگهٔ «پیش فاکتور رسمی» (قالب اکسل شرکت) به داده‌های ساخت‌یافته.
 * تابع خالص روی یک Workbook از exceljs؛ جمع‌ها دوباره محاسبه می‌شوند و جمع خود
 * اکسل فقط برای هشدار مغایرت استفاده می‌شود (قالب اصلی ردیف آخر را از SUM جا می‌انداخت).
 */

export interface ImportedBuyer {
  name: string;
  economicCode: string;
  nationalId: string;
  province: string;
  county: string;
  city: string;
  postalCode: string;
  address: string;
  phone: string;
}

export interface ImportedRow {
  description: string;
  quantity: number;
  unit: UnitType;
  unitLabel: string;
  unitPrice: number;
  lineDiscount: number;
}

export interface ExcelImportResult {
  sheetNames: string[];
  sheetName: string;
  title: string;
  docType: DocType;
  number: string;
  dateText: string;
  buyer: ImportedBuyer;
  rows: ImportedRow[];
  includeVat: boolean;
  vatRate: number;
  terms: string;
  /** جمعی که خود اکسل نشان می‌دهد (در صورت وجود) */
  excelTotal: number | null;
  /** جمع واقعی محاسبه‌شده روی همهٔ ردیف‌ها */
  computedTotal: number;
  computedSubtotal: number;
  computedVat: number;
  totalMismatch: boolean;
  warnings: string[];
}

export class ExcelImportError extends Error {}

// ------------------------------------------------------------------ helpers

/** متن یک سلول (رشته، عدد، متن غنی، نتیجهٔ فرمول، تاریخ) */
export function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    const v = value as unknown as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return (v.richText as { text?: string }[]).map((part) => part.text ?? '').join('');
    }
    if ('result' in v) return cellText(v.result as CellValue);
    if ('text' in v && typeof v.text === 'string') return v.text;
    if ('error' in v) return '';
  }
  return '';
}

/** عدد یک سلول؛ رشته‌های عددی (با ارقام فارسی یا جداکننده) هم پذیرفته می‌شوند. */
export function cellNumber(value: CellValue | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = normalizeNumberString(normalizeFa(cellText(value)));
  if (!text) return null;
  const match = text.match(/^-?\d+(\.\d+)?$/);
  if (!match) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const UNIT_MAP: { keys: string[]; unit: UnitType }[] = [
  { keys: ['کیلوگرم', 'کیلو', 'کیلوگرم', 'kg'], unit: 'KILOGRAM' },
  { keys: ['عدد', 'دستگاه'], unit: 'PIECE' },
  { keys: ['برگ'], unit: 'SHEET' },
  { keys: ['شاخه'], unit: 'BRANCH' },
  { keys: ['مترطول', 'مترطولی'], unit: 'LINEAR_METER' },
  { keys: ['مترمربع'], unit: 'SQUARE_METER' },
  { keys: ['متر'], unit: 'METER' },
  { keys: ['تن'], unit: 'TON' },
  { keys: ['طبقه'], unit: 'FLOOR' },
  { keys: ['سرویس'], unit: 'SERVICE' },
];

export function mapUnit(label: string): UnitType | null {
  const key = compactKey(label);
  if (!key) return null;
  for (const entry of UNIT_MAP) {
    if (entry.keys.includes(key)) return entry.unit;
  }
  return null;
}

interface Cell {
  row: number;
  col: number;
  text: string;
  value: CellValue;
}

/** فقط سلول‌های اصلی (master) هر ردیف، به ترتیب ستون */
function masterCells(ws: Worksheet, rowNumber: number): Cell[] {
  const out: Cell[] = [];
  const row = ws.getRow(rowNumber);
  row.eachCell({ includeEmpty: false }, (cell, col) => {
    if (cell.isMerged && cell.master && cell.master.address !== cell.address) return;
    const text = normalizeFa(cellText(cell.value));
    out.push({ row: rowNumber, col, text, value: cell.value });
  });
  return out;
}

function findRow(ws: Worksheet, predicate: (compact: string) => boolean, from = 1, to?: number): number {
  const last = to ?? ws.rowCount;
  for (let r = from; r <= last; r += 1) {
    if (masterCells(ws, r).some((cell) => predicate(compactKey(cell.text)))) return r;
  }
  return -1;
}

const stripLead = (value: string) => value.replace(/^[\s:：/\\\-–—]+/, '').replace(/[\s:：]+$/, '').trim();

// برچسب‌های بلوک مشخصات (به ترتیب: طولانی‌ترها اول تا «شهر» با «شهرستان» اشتباه نشود)
const PARTY_LABELS: { key: keyof ImportedBuyer; re: string }[] = [
  { key: 'name', re: 'نام\\s*شخص\\s*حقیقی\\s*/?\\s*حقوقی' },
  { key: 'economicCode', re: 'کد\\s*اقتصادی' },
  { key: 'nationalId', re: 'شماره\\s*ثبت\\s*/?\\s*شماره\\s*ملی|شناسه\\s*ملی|کد\\s*ملی' },
  { key: 'postalCode', re: 'کد\\s*پستی' },
  { key: 'phone', re: 'شماره\\s*تلفن\\s*/?\\s*نمابر|تلفن' },
  { key: 'province', re: 'استان' },
  { key: 'county', re: 'شهرستان' },
  { key: 'city', re: 'شهر(?!ستان)' },
  { key: 'address', re: 'نشانی' },
];
const PARTY_RE = new RegExp(PARTY_LABELS.map((label) => `(${label.re})`).join('|'), 'g');

function labelKeyOf(match: RegExpExecArray): keyof ImportedBuyer | null {
  for (let i = 0; i < PARTY_LABELS.length; i += 1) {
    if (match[i + 1] !== undefined) return PARTY_LABELS[i].key;
  }
  return null;
}

/** استخراج جفت‌های «برچسب : مقدار» از ردیف‌های یک بلوک مشخصات */
function parseParty(ws: Worksheet, fromRow: number, toRow: number): ImportedBuyer {
  const result: ImportedBuyer = {
    name: '',
    economicCode: '',
    nationalId: '',
    province: '',
    county: '',
    city: '',
    postalCode: '',
    address: '',
    phone: '',
  };
  for (let r = fromRow; r <= toRow; r += 1) {
    const cells = masterCells(ws, r);
    cells.forEach((cell, idx) => {
      const text = cell.text;
      PARTY_RE.lastIndex = 0;
      const matches: { key: keyof ImportedBuyer; start: number; end: number }[] = [];
      let m: RegExpExecArray | null;
      while ((m = PARTY_RE.exec(text)) !== null) {
        const key = labelKeyOf(m);
        if (key) matches.push({ key, start: m.index, end: m.index + m[0].length });
      }
      matches.forEach((match, mi) => {
        const nextStart = mi + 1 < matches.length ? matches[mi + 1].start : text.length;
        let value = stripLead(text.slice(match.end, nextStart));
        if (!value && mi === matches.length - 1) {
          // مقدار در سلول بعدی همان ردیف (سلولی که خودش برچسب ندارد)
          for (let k = idx + 1; k < cells.length; k += 1) {
            PARTY_RE.lastIndex = 0;
            if (PARTY_RE.test(cells[k].text)) break;
            const candidate = stripLead(cells[k].text);
            if (candidate) {
              value = candidate;
              break;
            }
          }
        }
        if (value && !result[match.key]) result[match.key] = value;
      });
    });
  }
  return result;
}

/** مقدار پس از یک برچسب (همان سلول بعد از «:» یا اولین سلول غیرخالی بعدی همان ردیف) */
function valueAfterLabel(ws: Worksheet, label: RegExp, maxRow: number): string {
  for (let r = 1; r <= maxRow; r += 1) {
    const cells = masterCells(ws, r);
    for (let i = 0; i < cells.length; i += 1) {
      const m = cells[i].text.match(label);
      if (!m || m.index === undefined) continue;
      // برچسب کوتاه (مثل «تاریخ :») نه یک پاراگراف که اتفاقاً آن واژه را دارد
      if (cells[i].text.length > m[0].length + 30) continue;
      const inline = stripLead(cells[i].text.slice(m.index + m[0].length));
      if (inline) return inline;
      for (let k = i + 1; k < cells.length; k += 1) {
        const candidate = stripLead(cells[k].text);
        if (candidate) return candidate;
      }
    }
  }
  return '';
}

/** «1) ... 2) ...» → هر بند در یک خط */
export function splitNumberedTerms(text: string): string {
  const cleaned = normalizeFa(text)
    .replace(/^توضیحات\s*[:：]?\s*/, '')
    .replace(/\s*\.?\s*(\d{1,2})\s*\)\s*\.?\s*/g, '\n$1) ')
    .trim();
  const lines = cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^\d{1,2}\)\s*$/.test(line));
  if (lines.length && !/^\d{1,2}\)/.test(lines[0])) lines[0] = `1) ${lines[0]}`;
  return lines.join('\n');
}

type ColumnKey =
  | 'index'
  | 'description'
  | 'quantity'
  | 'unit'
  | 'unitPrice'
  | 'lineTotal'
  | 'discount'
  | 'afterDiscount'
  | 'vat'
  | 'grand';

function classifyHeader(compact: string): ColumnKey | null {
  if (!compact) return null;
  if (compact.includes('شرح')) return 'description';
  if (compact.includes('ردیف')) return 'index';
  if (compact.includes('بعلاوه')) return 'grand';
  if (compact.includes('پسازتخفیف')) return 'afterDiscount';
  if (compact.includes('تخفیف')) return 'discount';
  if (compact.includes('مالیات')) return 'vat';
  if (compact.includes('مبلغواحد')) return 'unitPrice';
  if (compact.includes('مبلغکل')) return 'lineTotal';
  if (compact.includes('تعداد') || compact.includes('مقدار')) return 'quantity';
  if (compact.includes('واحد')) return 'unit';
  return null;
}

/** برگهٔ پیش‌فرض: برگهٔ فعال کتاب کار */
export function activeSheetName(wb: Workbook): string {
  const views = (wb.views ?? []) as { activeTab?: number }[];
  const index = views[0]?.activeTab ?? 0;
  const sheet = wb.worksheets[index] ?? wb.worksheets[0];
  return sheet?.name ?? '';
}

// ------------------------------------------------------------------- parser

export function parseOfficialWorkbook(wb: Workbook, sheetName?: string): ExcelImportResult {
  const sheetNames = wb.worksheets.map((sheet) => sheet.name);
  if (sheetNames.length === 0) throw new ExcelImportError('فایل اکسل هیچ برگه‌ای ندارد.');
  const chosen = sheetName && sheetNames.includes(sheetName) ? sheetName : activeSheetName(wb);
  const ws = wb.getWorksheet(chosen);
  if (!ws) throw new ExcelImportError('برگهٔ انتخاب‌شده پیدا نشد.');

  const warnings: string[] = [];
  const headerKey = compactKey('شرح کالا یا خدمات');
  const headerRow = findRow(ws, (c) => c.includes(headerKey));
  if (headerRow < 0) {
    throw new ExcelImportError(
      `در برگهٔ «${chosen}» ستون «شرح کالا یا خدمات» پیدا نشد؛ این برگه در قالب پیش فاکتور رسمی نیست.`,
    );
  }

  // ستون‌ها از روی ردیف عنوان
  const columns = new Map<ColumnKey, number>();
  for (const cell of masterCells(ws, headerRow)) {
    const key = classifyHeader(compactKey(cell.text));
    if (key && !columns.has(key)) columns.set(key, cell.col);
  }
  for (const required of ['description', 'quantity', 'unitPrice'] as ColumnKey[]) {
    if (!columns.has(required)) {
      throw new ExcelImportError('ستون‌های «تعداد» و «مبلغ واحد» در ردیف عنوان جدول پیدا نشد.');
    }
  }

  const at = (r: number, key: ColumnKey): CellValue | undefined => {
    const col = columns.get(key);
    return col ? ws.getCell(r, col).value : undefined;
  };

  // ردیف‌های کالا تا «شرایط و نحوه فروش» / «جمع کل»
  const rows: ImportedRow[] = [];
  let totalsRow = -1;
  const stopKeys = [compactKey('شرایط و نحوه فروش'), compactKey('جمع کل'), compactKey('توضیحات')];
  for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
    const cells = masterCells(ws, r);
    const isStop = cells.some((cell) => {
      const c = compactKey(cell.text);
      return stopKeys.some((key) => c === key || c.startsWith(key));
    });
    if (isStop) {
      totalsRow = r;
      break;
    }
    const description = normalizeFa(cellText(at(r, 'description')));
    const quantity = cellNumber(at(r, 'quantity'));
    const unitPrice = cellNumber(at(r, 'unitPrice'));
    if (!description && quantity === null && unitPrice === null) continue;
    if (!description) {
      warnings.push(`ردیف ${r} اکسل شرح ندارد و وارد نشد.`);
      continue;
    }
    if (!quantity || quantity <= 0) {
      warnings.push(`ردیف «${description}» مقدار معتبر ندارد و وارد نشد.`);
      continue;
    }
    const unitLabel = normalizeFa(cellText(at(r, 'unit')));
    const unit = mapUnit(unitLabel);
    if (!unit) {
      warnings.push(
        unitLabel
          ? `واحد «${unitLabel}» در ردیف «${description}» شناخته نشد؛ «کیلوگرم» در نظر گرفته شد.`
          : `ردیف «${description}» واحد ندارد؛ «کیلوگرم» در نظر گرفته شد.`,
      );
    }
    rows.push({
      description,
      quantity,
      unit: unit ?? 'KILOGRAM',
      unitLabel,
      unitPrice: unitPrice ?? 0,
      lineDiscount: Math.max(0, cellNumber(at(r, 'discount')) ?? 0),
    });
  }
  if (rows.length === 0) warnings.push('هیچ ردیف کالایی در جدول پیدا نشد.');

  // نرخ مالیات از ستون مالیات (اگر مقدار دارد)
  let includeVat = false;
  let vatRate = 10;
  if (columns.has('vat')) {
    for (let r = headerRow + 1; r < (totalsRow > 0 ? totalsRow : ws.rowCount + 1); r += 1) {
      const vat = cellNumber(at(r, 'vat'));
      const lineTotal = cellNumber(at(r, 'lineTotal'));
      const after = cellNumber(at(r, 'afterDiscount'));
      const base = after && after > 0 ? after : lineTotal;
      if (vat && vat > 0 && base && base > 0) {
        includeVat = true;
        vatRate = Math.round((vat / base) * 10000) / 100;
        break;
      }
    }
  }

  // جمع خود اکسل از ردیف جمع کل
  let excelTotal: number | null = null;
  if (totalsRow > 0) {
    const grand = cellNumber(at(totalsRow, 'grand'));
    if (grand !== null) excelTotal = grand;
    else {
      const total = cellNumber(at(totalsRow, 'lineTotal'));
      const vat = cellNumber(at(totalsRow, 'vat'));
      if (total !== null) excelTotal = total + (vat ?? 0);
    }
  }

  // مشخصات خریدار (بین «مشخصات خریدار» و «مشخصات کالا یا خدمات»)
  const buyerRow = findRow(ws, (c) => c.includes(compactKey('مشخصات خریدار')), 1, headerRow);
  const goodsRow = findRow(ws, (c) => c.includes(compactKey('مشخصات کالا')), 1, headerRow);
  let buyer: ImportedBuyer;
  if (buyerRow > 0) {
    buyer = parseParty(ws, buyerRow + 1, (goodsRow > buyerRow ? goodsRow : headerRow) - 1);
  } else {
    warnings.push('بلوک «مشخصات خریدار» پیدا نشد.');
    buyer = parseParty(ws, 1, 0);
  }
  if (!buyer.name) warnings.push('نام خریدار در فایل پیدا نشد؛ پیش از ایجاد سند آن را وارد کنید.');

  const number = valueAfterLabel(ws, /شماره\s*سریال/, headerRow);
  const dateRaw = valueAfterLabel(ws, /^تاریخ/, headerRow);
  const dateText = normalizeNumberString(dateRaw).replace(/[-.]/g, '/');

  // عنوان سند
  let title = '';
  for (let r = 1; r <= Math.min(headerRow, 3) && !title; r += 1) {
    const cell = masterCells(ws, r).find((c) => /فاکتور/.test(c.text) && c.text.length < 30);
    if (cell) title = cell.text;
  }
  const docType: DocType = /پیش/.test(title) || !title ? 'PROFORMA' : 'INVOICE';

  // متن توضیحات (شرایط)
  let terms = '';
  for (let r = (totalsRow > 0 ? totalsRow : headerRow) + 1; r <= ws.rowCount && !terms; r += 1) {
    const cell = masterCells(ws, r).find((c) => compactKey(c.text).startsWith(compactKey('توضیحات')));
    if (cell) terms = splitNumberedTerms(cell.text);
  }

  const totals = computeTotals({
    items: rows.map((row) => ({
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      lineDiscount: row.lineDiscount,
    })),
    includeVat,
    vatRate,
    transportCost: 0,
    discountAmount: 0,
  });
  const computedTotal = Number(totals.grandTotal.toString());
  const totalMismatch = excelTotal !== null && Math.abs(excelTotal - computedTotal) >= 1;

  return {
    sheetNames,
    sheetName: chosen,
    title,
    docType,
    number,
    dateText,
    buyer,
    rows,
    includeVat,
    vatRate,
    terms,
    excelTotal,
    computedTotal,
    computedSubtotal: Number(totals.itemsSubtotal.toString()),
    computedVat: Number(totals.vatAmount.toString()),
    totalMismatch,
    warnings,
  };
}
