import type { CellValue, Workbook, Worksheet } from 'exceljs';
import type { DocType, UnitType } from '@prisma/client';
import { calcDocument, computeContracting, type ContractingInput, type ContractingRowInput } from '@/lib/doc-calc';
import { docSpec, type LineKindKey } from '@/lib/doc-types';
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
  /** کالا یا ردیف جانبی (کرایه بار، باسکول، بارگیری) */
  lineKind: LineKindKey;
  productCode: string;
  shipDate: string;
  remark: string;
}

export interface ImportedPayment {
  date: string;
  amount: number;
  note: string;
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
  /** واریزی‌ها (صورتحساب چندمرحله‌ای / صورت وضعیت) */
  payments: ImportedPayment[];
  /** جدول صورت وضعیت پیمانکاری */
  contracting: ContractingInput | null;
  terms: string;
  /** جمعی که خود اکسل نشان می‌دهد (در صورت وجود) */
  excelTotal: number | null;
  /** جمع واقعی محاسبه‌شده روی همهٔ ردیف‌ها */
  computedTotal: number;
  computedSubtotal: number;
  computedVat: number;
  computedPaid: number;
  computedRemaining: number;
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
  {
    key: 'name',
    re: 'نام\\s*شخص\\s*حقیقی\\s*/?\\s*حقوقی|آقا[ی]?\\s*/\\s*خانم\\s*/\\s*شرکت|نام\\s*تأمین\\s*کننده|تحویل\\s*گیرنده\\s*/\\s*پروژه',
  },
  { key: 'economicCode', re: 'کد\\s*اقتصادی' },
  { key: 'nationalId', re: 'شماره\\s*ثبت\\s*/?\\s*شماره\\s*ملی|شناسه\\s*ملی|کد\\s*ملی' },
  { key: 'postalCode', re: 'کد\\s*پستی' },
  { key: 'phone', re: 'شماره\\s*تلفن\\s*/?\\s*نمابر|تلفن' },
  { key: 'province', re: 'استان' },
  { key: 'county', re: 'شهرستان' },
  { key: 'city', re: 'شهر(?!ستان)' },
  { key: 'address', re: 'نشانی(?:\\s*پروژه)?' },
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
  | 'productCode'
  | 'shipDate'
  | 'description'
  | 'quantity'
  | 'unit'
  | 'unitPrice'
  | 'lineTotal'
  | 'discount'
  | 'afterDiscount'
  | 'vat'
  | 'grand'
  | 'remark';

function classifyHeader(compact: string): ColumnKey | null {
  if (!compact) return null;
  if (compact.includes('کدکالا')) return 'productCode';
  if (compact.includes('تاریخارسال')) return 'shipDate';
  if (compact.includes('شرح')) return 'description';
  if (compact.includes('ردیف')) return 'index';
  if (compact.includes('بعلاوه')) return 'grand';
  if (compact.includes('پسازتخفیف')) return 'afterDiscount';
  if (compact.includes('تخفیف')) return 'discount';
  if (compact.includes('مالیات')) return 'vat';
  if (compact.includes('مبلغواحد')) return 'unitPrice';
  if (compact.includes('مبلغکل') || compact.includes('جمعکل')) return 'lineTotal';
  if (compact.includes('تعداد') || compact.includes('مقدار')) return 'quantity';
  if (compact.includes('واحد')) return 'unit';
  if (compact.includes('توضیحات')) return 'remark';
  return null;
}

/** برگهٔ پیش‌فرض: برگهٔ فعال کتاب کار */
export function activeSheetName(wb: Workbook): string {
  const views = (wb.views ?? []) as { activeTab?: number }[];
  const index = views[0]?.activeTab ?? 0;
  const sheet = wb.worksheets[index] ?? wb.worksheets[0];
  return sheet?.name ?? '';
}

/** نوع ردیف جانبی از روی شرح (قالب صورت حساب غیررسمی) */
export function sideRowKind(description: string): LineKindKey {
  const c = compactKey(description);
  if (/^(کرایه(بار|حمل)?|حمل(بار)?)$/.test(c)) return 'FREIGHT';
  if (c === 'باسکول' || c === 'هزینهباسکول') return 'WEIGHBRIDGE';
  if (c === 'بارگیری' || c === 'هزینهبارگیری') return 'LOADING';
  return 'GOODS';
}

/**
 * تشخیص نوع سند از عنوان، نام برگه و ستون‌ها (هر برگهٔ قالب شرکت یک نوع سند است).
 * کاربر در پیش‌نمایش می‌تواند نوع را عوض کند.
 */
export function detectDocType(input: {
  title: string;
  sheetName: string;
  columns: Set<ColumnKey>;
  hasSellerBlock: boolean;
  hasSideRows: boolean;
  hasPaymentRows: boolean;
  contracting: boolean;
  hasPrice: boolean;
}): DocType {
  const t = compactKey(input.title);
  const sheet = compactKey(input.sheetName);
  if (input.contracting) return 'CONTRACTING';
  if (t.includes('درخواست') || sheet.includes('درخواست')) return 'GOODS_REQUEST';
  if (t.includes('تحویل') || sheet.includes('تحویل')) return 'DELIVERY';
  if (input.columns.has('shipDate')) return 'MULTI_STAGE';
  if (input.columns.has('productCode') || sheet.includes('فاکتورفروشرسمی')) return 'INVOICE';
  if (!input.hasPrice) return 'DELIVERY';
  if (t.includes('صورتوضعیت') || (input.hasPaymentRows && !t.includes('فروش'))) return 'STATEMENT';
  if (input.hasPaymentRows) return 'MULTI_STAGE';
  if (t.includes('صورتحساب') || input.hasSideRows) return 'INFORMAL_INVOICE';
  if (input.hasSellerBlock) return /پیش/.test(input.title) ? 'PROFORMA' : 'INVOICE';
  if (!input.columns.has('discount') && input.columns.has('vat')) return 'SERVICES';
  return 'PROFORMA_SIMPLE';
}

const FOOTER_KEYS = [
  'شرایط و نحوه فروش',
  'جمع کل',
  'جمع طول',
  'توضیحات',
  'ارزش افزوده',
  'واریزی',
  'مانده',
  'درخواست کننده',
  'تحویل گیرنده',
  'تحویل گیرنه',
  'واحد مالی',
  'مهر و امضاء',
  'لطفا مبلغ',
  'لطفاً مبلغ',
].map(compactKey);

function isFooterText(text: string): boolean {
  const c = compactKey(text);
  return Boolean(c) && FOOTER_KEYS.some((key) => c === key || c.startsWith(key));
}

// ------------------------------------------------------------------ contracting

function parseContracting(ws: Worksheet, headerRow: number): ContractingInput {
  const cols = new Map<string, number>();
  for (const cell of masterCells(ws, headerRow)) {
    const c = compactKey(cell.text);
    const key = c.includes('نوعمتریال')
      ? 'material'
      : c.includes('دوبل')
        ? 'double'
        : c.includes('ارتفاع')
          ? 'height'
          : c.includes('تعدادکل')
            ? 'count'
            : c.includes('وزنهرشاخه') || c.includes('وزنهرشاحه')
              ? 'weightPerBranch'
              : c.includes('متراژشاخه')
                ? 'branchLength'
                : c.includes('وزنیکمتر')
                  ? 'weightPerMeter'
                  : c.includes('وزنواحد')
                    ? 'unitWeight'
                    : c.includes('وزنکل')
                      ? 'totalWeight'
                      : c.includes('شرح')
                        ? 'description'
                        : c.includes('ردیف')
                          ? 'index'
                          : c === 'طول'
                            ? 'length'
                            : null;
    if (key && !cols.has(key)) cols.set(key, cell.col);
  }
  const at = (r: number, key: string) => (cols.has(key) ? ws.getCell(r, cols.get(key)!).value : undefined);
  const sections: ContractingInput['sections'] = [];
  let current: ContractingInput['sections'][number] | null = null;
  let servicePricePerKg = 0;
  let paintPricePerMeter = 0;
  const lastCol = Math.max(...cols.values());
  for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
    const cells = masterCells(ws, r);
    if (cells.length === 0) continue;
    const joined = cells.map((c) => c.text).join(' ');
    const c = compactKey(joined);
    if (c.includes('مهروامضا')) break;
    const lastNumber = () => {
      for (let col = lastCol; col >= 1; col -= 1) {
        const n = cellNumber(ws.getCell(r, col).value);
        if (n !== null) return n;
      }
      return 0;
    };
    if (c.includes('قیمتهرکیلو')) {
      servicePricePerKg = lastNumber();
      continue;
    }
    if (c.includes('قیمتهرمتر')) {
      paintPricePerMeter = lastNumber();
      continue;
    }
    if (c.includes('وزنآهنآلات') || c.includes('جمعطول') || c.includes('وزنکل') || c.includes('مبلغ')) {
      if (c.includes('وزنآهنآلات') && !c.includes('جمعطول')) current = null;
      continue;
    }
    const index = cellNumber(at(r, 'index'));
    const description = normalizeFa(cellText(at(r, 'description')));
    if (index === null && cells.length <= 2 && joined.length > 0) {
      current = { title: normalizeFa(joined), rows: [] };
      sections.push(current);
      continue;
    }
    if (!description) continue;
    if (!current) {
      current = { title: '', rows: [] };
      sections.push(current);
    }
    const num = (key: string) => {
      const raw = at(r, key);
      const text = normalizeNumberString(normalizeFa(cellText(raw))).replace(/\s+/g, '');
      const n = cellNumber(raw) ?? (text && /^-?\d*\.?\d+$/.test(text) ? Number(text) : null);
      return n === null || !Number.isFinite(n) ? undefined : n;
    };
    const row: ContractingRowInput = {
      description,
      material: normalizeFa(cellText(at(r, 'material'))),
      double: compactKey(cellText(at(r, 'double'))).startsWith('دوبل'),
      height: num('height'),
      count: num('count'),
      weightPerMeter: num('weightPerMeter'),
      branchLength: num('branchLength'),
    };
    const length = num('length');
    if (length !== undefined && !(row.height && row.count)) row.lengthOverride = length;
    const weight = num('totalWeight');
    if (weight !== undefined && !(row.count && row.height)) row.weightOverride = weight;
    current.rows.push(row);
  }
  return {
    sections: sections.filter((section) => section.rows.length > 0),
    servicePricePerKg,
    paintPricePerMeter,
  };
}

// ------------------------------------------------------------------- parser

export function parseOfficialWorkbook(wb: Workbook, sheetName?: string): ExcelImportResult {
  const sheetNames = wb.worksheets.map((sheet) => sheet.name);
  if (sheetNames.length === 0) throw new ExcelImportError('فایل اکسل هیچ برگه‌ای ندارد.');
  const chosen = sheetName && sheetNames.includes(sheetName) ? sheetName : activeSheetName(wb);
  const ws = wb.getWorksheet(chosen);
  if (!ws) throw new ExcelImportError('برگهٔ انتخاب‌شده پیدا نشد.');

  const warnings: string[] = [];

  // عنوان سند (سه ردیف اول)
  let title = '';
  for (let r = 1; r <= 3 && !title; r += 1) {
    const cell = masterCells(ws, r).find(
      (c) => /فاکتور|صورت\s*حساب|صورتحساب|صورت\s*وضعیت|فرم/.test(c.text) && c.text.length < 90,
    );
    if (cell) title = cell.text;
  }

  // جدول وزنی صورت وضعیت پیمانکاری
  const contractingHeader = findRow(ws, (c) => c.includes('وزنکل') && !c.includes('آهن'), 1, 40);
  const isContracting =
    contractingHeader > 0 &&
    masterCells(ws, contractingHeader).some((cell) => compactKey(cell.text).includes('نوعمتریال'));

  const headerKey = compactKey('شرح کالا یا خدمات');
  const requestKey = compactKey('شرح درخواست');
  const headerRow = isContracting
    ? contractingHeader
    : findRow(ws, (c) => c.includes(headerKey) || c.includes(requestKey));
  if (headerRow < 0) {
    throw new ExcelImportError(
      `در برگهٔ «${chosen}» ستون «شرح کالا یا خدمات» پیدا نشد؛ این برگه در قالب اسناد شرکت نیست.`,
    );
  }

  const hasSellerBlock = findRow(ws, (c) => c.includes(compactKey('مشخصات فروشنده')), 1, headerRow) > 0;
  let number = valueAfterLabel(ws, /شماره\s*سریال|^شماره(?!\s*(تلفن|ثبت|اقتصادی|شبا))/, headerRow);
  let dateRaw = valueAfterLabel(ws, /^تاری?خ/, headerRow);
  // برگه‌هایی که شماره و تاریخ را بدون برچسب در گوشهٔ سربرگ دارند
  for (let r = 1; r <= 3 && (!number || !dateRaw); r += 1) {
    for (const cell of masterCells(ws, r)) {
      const text = normalizeNumberString(cell.text).trim();
      if (!dateRaw && /^1[34]\d\d[/.-]\d{1,2}[/.-]\d{1,2}$/.test(text)) dateRaw = text;
      else if (!number && /^[A-Za-z0-9-]{0,8}\d{2,}$/.test(text) && /[A-Za-z]/.test(text)) number = text;
    }
  }
  const dateText = normalizeNumberString(dateRaw).replace(/[-.]/g, '/').replace(/\s+/g, '');

  // مشخصات خریدار (بین «مشخصات خریدار/پروژه» و «مشخصات کالا یا خدمات»)
  const buyerRow = findRow(
    ws,
    (c) => c.includes(compactKey('مشخصات خریدار')) || c.includes(compactKey('مشخصات پروژه')),
    1,
    headerRow,
  );
  const goodsRow = findRow(ws, (c) => c.includes(compactKey('مشخصات کالا')), 1, headerRow);
  let buyer: ImportedBuyer;
  if (buyerRow > 0) {
    buyer = parseParty(ws, buyerRow + 1, (goodsRow > buyerRow ? goodsRow : headerRow) - 1);
    // قالب‌های ساده: «آقای/خانم/شرکت:» و «نشانی پروژه :»
    if (!buyer.name) {
      buyer.name = valueAfterLabel(ws, /آقا[ی]?\s*\/\s*خانم\s*\/\s*شرکت\s*:?\s*:?/, headerRow);
    }
  } else {
    // فرم‌ها: سطر طرف حساب (بدون نوار عنوان) بین سربرگ و جدول
    buyer = parseParty(ws, 3, headerRow - 1);
  }

  if (isContracting) {
    const contracting = parseContracting(ws, headerRow);
    const totalRows = contracting.sections.reduce((acc, s) => acc + s.rows.length, 0);
    if (totalRows === 0) warnings.push('هیچ ردیفی در جدول صورت وضعیت پیدا نشد.');
    const result = computeContracting(contracting);
    return {
      sheetNames,
      sheetName: chosen,
      title,
      docType: 'CONTRACTING',
      number,
      dateText,
      buyer,
      rows: [],
      includeVat: false,
      vatRate: 0,
      payments: [],
      contracting,
      terms: '',
      excelTotal: null,
      computedTotal: result.finalAmount,
      computedSubtotal: result.finalAmount,
      computedVat: 0,
      computedPaid: 0,
      computedRemaining: result.finalAmount,
      totalMismatch: false,
      warnings,
    };
  }

  // ستون‌ها از روی ردیف عنوان
  const columns = new Map<ColumnKey, number>();
  for (const cell of masterCells(ws, headerRow)) {
    const key = classifyHeader(compactKey(cell.text));
    if (key && !columns.has(key)) columns.set(key, cell.col);
  }
  for (const required of ['description', 'quantity'] as ColumnKey[]) {
    if (!columns.has(required)) {
      throw new ExcelImportError('ستون «تعداد/مقدار» در ردیف عنوان جدول پیدا نشد.');
    }
  }
  const hasPrice = columns.has('unitPrice');

  const at = (r: number, key: ColumnKey): CellValue | undefined => {
    const col = columns.get(key);
    return col ? ws.getCell(r, col).value : undefined;
  };

  // ردیف‌ها تا ردیف‌های پایانی (جمع کل، شرایط فروش، واریزی، امضاها...)
  const rows: ImportedRow[] = [];
  let totalsRow = -1;
  for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
    const cells = masterCells(ws, r);
    if (cells.some((cell) => isFooterText(cell.text))) {
      totalsRow = r;
      break;
    }
    const description = normalizeFa(cellText(at(r, 'description')));
    const quantity = cellNumber(at(r, 'quantity'));
    const unitPrice = hasPrice ? cellNumber(at(r, 'unitPrice')) : null;
    if ((!description || description === '0') && !quantity && !unitPrice) continue;
    if (!description || description === '0') {
      warnings.push(`ردیف ${r} اکسل شرح ندارد و وارد نشد.`);
      continue;
    }
    if (!quantity || quantity <= 0) {
      warnings.push(`ردیف «${description}» مقدار معتبر ندارد و وارد نشد.`);
      continue;
    }
    const lineKind = hasPrice ? sideRowKind(description) : 'GOODS';
    const unitLabel = normalizeFa(cellText(at(r, 'unit')));
    let unit = mapUnit(unitLabel);
    if (!unit) {
      if (lineKind === 'FREIGHT' || lineKind === 'WEIGHBRIDGE') unit = 'SERVICE';
      else if (lineKind === 'LOADING') unit = 'KILOGRAM';
      else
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
      lineKind,
      productCode: normalizeFa(cellText(at(r, 'productCode'))),
      shipDate: normalizeNumberString(normalizeFa(cellText(at(r, 'shipDate')))).replace(/\s+/g, ''),
      remark: normalizeFa(cellText(at(r, 'remark'))),
    });
  }
  if (rows.length === 0) warnings.push('هیچ ردیف کالایی در جدول پیدا نشد.');

  // ردیف‌های پایانی: جمع کل، ارزش افزوده، واریزی (یا جدول واریزی‌ها)، مانده
  const footerValue = (label: string): number | null => {
    const key = compactKey(label);
    for (let r = totalsRow > 0 ? totalsRow : headerRow + 1; r <= ws.rowCount; r += 1) {
      const cells = masterCells(ws, r);
      const first = cells[0];
      if (!first || !compactKey(first.text).startsWith(key)) continue;
      // اولین عدد پس از برچسب (خانه‌های بعدی ممکن است جمع کمکی مثل N34+N35 داشته باشند)
      for (let k = 1; k < cells.length; k += 1) {
        const n = cellNumber(cells[k].value);
        if (n !== null) return n;
      }
      return 0;
    }
    return null;
  };

  const payments: ImportedPayment[] = [];
  const paymentsTitle = findRow(ws, (c) => c === compactKey('واریزی‌ها'), headerRow + 1);
  if (paymentsTitle > 0) {
    for (let r = paymentsTitle + 2; r <= ws.rowCount; r += 1) {
      const cells = masterCells(ws, r);
      if (cells.length < 3) break;
      const amount = cellNumber(cells[2].value);
      if (amount === null || amount <= 0) break;
      payments.push({
        date: normalizeNumberString(cells[1].text).replace(/\s+/g, ''),
        amount,
        note: cells[3]?.text ?? '',
      });
    }
  } else {
    const paid = footerValue('واریزی');
    if (paid && paid > 0) payments.push({ date: '', amount: paid, note: 'واریزی (از اکسل)' });
  }
  const hasPaymentRows = footerValue('واریزی') !== null || footerValue('مانده') !== null;
  const hasSideRows = rows.some((row) => row.lineKind !== 'GOODS');

  const docType = detectDocType({
    title,
    sheetName: chosen,
    columns: new Set(columns.keys()),
    hasSellerBlock,
    hasSideRows,
    hasPaymentRows,
    contracting: false,
    hasPrice,
  });
  const spec = docSpec(docType);
  if (!spec.sideRows) for (const row of rows) row.lineKind = 'GOODS';

  // نرخ مالیات: ردیفی از ستون مالیات، یا یک‌جا از ردیف «ارزش افزوده»
  let includeVat = false;
  let vatRate = 10;
  if (spec.vatMode === 'line' && columns.has('vat')) {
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
  const docVat = spec.vatMode === 'document' ? footerValue('ارزش افزوده') : null;

  // جمع خود اکسل از ردیف جمع کل
  let excelTotal: number | null = null;
  if (totalsRow > 0 && !spec.payments) {
    const grand = cellNumber(at(totalsRow, 'grand'));
    if (grand !== null) excelTotal = grand;
    else {
      const total = cellNumber(at(totalsRow, 'lineTotal'));
      const vat = cellNumber(at(totalsRow, 'vat'));
      if (total !== null) excelTotal = total + (vat ?? 0);
    }
  } else if (spec.payments) {
    excelTotal = footerValue('جمع کل');
  }

  // متن توضیحات (شرایط)
  let terms = '';
  for (let r = (totalsRow > 0 ? totalsRow : headerRow) + 1; r <= ws.rowCount && !terms; r += 1) {
    const cell = masterCells(ws, r).find((c) => compactKey(c.text).startsWith(compactKey('توضیحات')));
    if (cell) terms = splitNumberedTerms(cell.text);
  }

  const base = calcDocument({
    items: rows.map((row) => ({ quantity: row.quantity, unitPrice: row.unitPrice, lineDiscount: spec.hasDiscount ? row.lineDiscount : 0 })),
    vat: { mode: spec.vatMode, include: false, rate: 0 },
  });
  if (docVat && docVat > 0 && base.netSubtotal > 0) {
    includeVat = true;
    vatRate = Math.round((docVat / base.netSubtotal) * 10000) / 100;
  }
  const totals = calcDocument({
    items: rows.map((row) => ({ quantity: row.quantity, unitPrice: row.unitPrice, lineDiscount: spec.hasDiscount ? row.lineDiscount : 0 })),
    vat: { mode: spec.vatMode, include: includeVat, rate: vatRate },
    payments: spec.payments ? payments : [],
  });
  const computedTotal = totals.grandTotal;
  const compareTo = spec.payments ? totals.netSubtotal : computedTotal;
  const totalMismatch = excelTotal !== null && Math.abs(excelTotal - compareTo) >= 1;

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
    payments: spec.payments ? payments : [],
    contracting: null,
    terms,
    excelTotal,
    computedTotal,
    computedSubtotal: totals.itemsSubtotal,
    computedVat: totals.vatAmount,
    computedPaid: totals.paidAmount,
    computedRemaining: totals.remainingAmount,
    totalMismatch,
    warnings,
  };
}
