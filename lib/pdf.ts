import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import bidiFactory from 'bidi-js';
import { ArabicShaper } from 'arabic-persian-reshaper';
import type { CompanySettings, Quotation, QuotationItem, QuotationPayment } from '@prisma/client';
import {
  buildOfficialDocument,
  cellDisplay,
  totalDisplay,
  type OfficialParty,
} from '@/lib/official-document';
import { formatAmount, formatQty } from '@/lib/invoice-format';
import { COLUMN_WEIGHT } from '@/lib/doc-types';
import { CONTRACTING_COLUMNS, contractingDisplayRows, contractingFooter } from '@/lib/contracting-format';

const bidi = bidiFactory();

/**
 * آماده‌سازی متن فارسی برای PDFKit:
 * PDFKit ترتیب کلمات را برای متن راست‌به‌چپ اصلاح می‌کند اما نشانه‌های
 * لاتین/عددی (مثل AG-1001 و ۱٬۲۵۰٬۰۰۰) را برعکس می‌کند؛ بنابراین آن‌ها را
 * از قبل برعکس می‌کنیم و پرانتزها را آینه می‌کنیم.
 */
const LTR_TOKEN =
  /[A-Za-z0-9\u06F0-\u06F9\u0660-\u0669][A-Za-z0-9\u06F0-\u06F9\u0660-\u0669\u066B\u066C,.:/\-_%+\u2013]*/g;

const MIRROR: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
  '«': '»',
  '»': '«',
};

export function fa(text: string | null | undefined): string {
  if (!text) return '';
  // متنی که هیچ حرف فارسی/عربی ندارد (مثل شماره موبایل یا کد لاتین) بدون تغییر می‌ماند؛
  // چون PDFKit چنین متنی را راست‌به‌چپ بازآرایی نمی‌کند.
  if (!/[\u0600-\u06FF]/.test(text)) return text;
  const mirrored = [...text].map((c) => MIRROR[c] ?? c).join('');
  return mirrored.replace(LTR_TOKEN, (token) => [...token].reverse().join(''));
}

/** شاخص‌های کتابخانه‌ی bidi برای اطمینان از پشتیبانی */
void bidi;
void ArabicShaper;

// هر مقدار دقیقاً برابر یک توکن پالت رابط کاربری است (app/globals.css → @theme)؛
// PDFKit رنگ CSS نمی‌فهمد، پس همان کدهای hex تکرار می‌شوند.
const NAVY = '#0f1a24'; // ink-900 — سربرگ، جدول، عنوان
const BODY = '#16232f'; // ink-800 — متن بدنه جدول و شرایط
const ACCENT = '#a85d2c'; // accent-600 — کاشی لوگوی جایگزین
const GRAY = '#dfe5ea'; // line — کادرها و خطوط
const TABLE_GRID = '#b9c4cc'; // steel-300 — خطوط جدول برای وضوح در چاپ
const MUTED = '#5f6d78'; // steel-500 — متن کم‌اهمیت
const SURFACE = '#f4f6f7'; // surface — پس‌زمینه جعبه‌ها
const RULE = '#35454f'; // steel-700 — جداکننده ستون‌های هدر جدول

export type PaperSize = 'A4' | 'A5';

function fontPath(file: string): string {
  const candidates = [
    path.join(process.cwd(), 'assets', 'fonts', file),
    path.join(process.cwd(), 'node_modules', 'vazirmatn', 'fonts', 'ttf', file),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`قلم فارسی یافت نشد: ${file}`);
}

export interface PdfQuotation extends Quotation {
  items: QuotationItem[];
  payments?: QuotationPayment[];
}

/** متن بدون تبدیل ارقام (ارقام لاتین با جداکنندهٔ هزارگان مثل برگهٔ اکسل) */
function plain(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/[\u200B\u200E\u200F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ابعاد پایه: A4 افقی یا عمودی (پوینت، بسته به نوع سند). A5 با مقیاس کوچک‌تر از همین طرح ساخته می‌شود.
const A4_LONG = 841.89;
const A4_SHORT = 595.28;
const A5_SCALE = 595.28 / 841.89;

function imageBuffer(dataUrl: string | null | undefined): Buffer | null {
  if (!dataUrl?.startsWith('data:image/')) return null;
  try {
    return Buffer.from(dataUrl.split(',')[1] ?? '', 'base64');
  } catch {
    return null;
  }
}

export async function renderQuotationPdf(
  quotation: PdfQuotation,
  company: CompanySettings,
  options?: { paperSize?: PaperSize },
): Promise<Buffer> {
  const paperSize: PaperSize = options?.paperSize === 'A5' ? 'A5' : 'A4';
  const scale = paperSize === 'A5' ? A5_SCALE : 1;
  const model = buildOfficialDocument(quotation, company);
  const spec = model.spec;
  const portrait = spec.orientation === 'portrait';

  const W = portrait ? A4_SHORT : A4_LONG;
  const H = portrait ? A4_LONG : A4_SHORT;
  const M = 22;
  const CW = W - M * 2;
  const BOTTOM = H - M - 12;

  const doc = new PDFDocument({
    size: [W * scale, H * scale],
    // حاشیهٔ پایین منفی: صفحه‌بندی خودکار PDFKit خاموش است و همهٔ شکستن صفحه‌ها دستی انجام می‌شود.
    margins: { top: 0, bottom: -100000, left: 0, right: 0 },
    bufferPages: true,
    info: {
      Title: `${model.title} ${model.number}`,
      Author: model.seller.name,
      Subject: model.title,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));
  });

  if (scale !== 1) {
    doc.scale(scale);
    doc.on('pageAdded', () => doc.scale(scale));
  }

  doc.registerFont('fa', fontPath('Vazirmatn-Regular.ttf'));
  doc.registerFont('faBold', fontPath('Vazirmatn-Bold.ttf'));
  doc.registerFont('faMedium', fontPath('Vazirmatn-Medium.ttf'));

  type Align = 'right' | 'center' | 'left';
  const write = (
    value: string,
    x: number,
    y: number,
    width: number,
    opts: { align?: Align; size?: number; font?: string; color?: string; height?: number } = {},
  ) => {
    const str = plain(value);
    if (!str) return;
    doc
      .font(opts.font ?? 'fa')
      .fontSize(opts.size ?? 8.5)
      .fillColor(opts.color ?? BODY);
    doc.text(fa(str), x, y, {
      width,
      align: opts.align ?? 'right',
      lineBreak: false,
      ellipsis: true,
      height: opts.height,
      features: ['rtla'],
    });
  };

  const prepareLine = (line: string, isRtl: boolean) =>
    isRtl && !/^[\u0600-\u06FF]/.test(line) ? `\u061C${line}` : line;

  /** شکستن متن راست‌به‌چپ به چند خط در عرض داده‌شده (فونت فعلی) */
  const wrap = (raw: string, maxWidth: number, font: string, size: number): string[] => {
    doc.font(font).fontSize(size);
    const result: string[] = [];
    for (const logical of String(raw ?? '').split(/\r?\n/)) {
      const trimmed = plain(logical);
      if (!trimmed) continue;
      const isRtl = /[\u0600-\u06FF]/.test(trimmed);
      let current = '';
      for (const word of trimmed.split(' ')) {
        const candidate = current ? `${current} ${word}` : word;
        if (
          current &&
          doc.widthOfString(fa(prepareLine(candidate, isRtl)), { features: ['rtla'] }) > maxWidth
        ) {
          result.push(prepareLine(current, isRtl));
          current = word;
        } else {
          current = candidate;
        }
      }
      if (current) result.push(prepareLine(current, isRtl));
    }
    return result.length ? result : [''];
  };

  const box = (x: number, y: number, w: number, h: number, fill?: string, lineWidth = 0.7) => {
    if (fill) doc.rect(x, y, w, h).fillColor(fill).fill();
    doc.rect(x, y, w, h).lineWidth(lineWidth).strokeColor(NAVY).stroke();
  };

  // ------------------------------------------------------------------ header
  const drawHeader = (top: number): number => {
    const headerH = 54;
    // لوگو (همان تصویر تنظیمات، بدون تغییر)
    const logoW = portrait ? 70 : 78;
    const logoH = 52;
    const logo = imageBuffer(model.logoDataUrl);
    if (logo) {
      try {
        doc.image(logo, W - M - logoW, top + 3, { fit: [logoW, logoH], align: 'center', valign: 'center' });
      } catch {
        /* تصویر نامعتبر نادیده گرفته می‌شود */
      }
    }
    const metaW = portrait ? 150 : 180;
    const titleW = CW - metaW - logoW - 24;
    const titleX = M + metaW + 12;
    write(model.title, titleX, top + 6, titleW, { align: 'center', size: portrait ? 17 : 20, font: 'faBold', color: NAVY });
    write(model.seller.name, titleX, top + 36, titleW, { align: 'center', size: 9.5, color: MUTED });

    box(M, top + 6, metaW, 44, SURFACE);
    write(`شماره سریال : ${model.number}`, M + 6, top + 12, metaW - 12, { size: 10, font: 'faBold', color: NAVY });
    write(`تاریخ : ${model.dateLabel}`, M + 6, top + 30, metaW - 12, { size: 10, font: 'faBold', color: NAVY });
    return top + headerH + 4;
  };

  const sectionBar = (title: string, y: number): number => {
    const h = 15;
    box(M, y, CW, h, SURFACE);
    write(title, M, y + 2.5, CW, { align: 'center', size: 9, font: 'faBold', color: NAVY });
    return y + h;
  };

  type PartyCell = { label: string; value: string; share: number };

  const drawCells = (rows: PartyCell[][], y: number): number => {
    let cy = y;
    const rowH = 16;
    for (const row of rows) {
      let right = W - M;
      for (const cell of row) {
        const w = CW * cell.share;
        const x = right - w;
        box(x, cy, w, rowH);
        doc.font('fa').fontSize(8);
        const labelW = cell.label
          ? Math.min(w * 0.6, doc.widthOfString(fa(cell.label), { features: ['rtla'] }) + 4)
          : 0;
        if (cell.label) write(cell.label, right - 4 - labelW, cy + 3, labelW, { size: 8, color: MUTED });
        write(cell.value, x + 4, cy + 2.7, w - labelW - 12, { size: 8.5, font: 'faMedium', color: NAVY });
        right = x;
      }
      cy += rowH;
    }
    return cy;
  };

  /** ردیف‌های یک بلوک مشخصات: هر خانه برچسب + مقدار، از راست به چپ */
  const partyRows = (party: OfficialParty): PartyCell[][] => [
    [
      { label: 'نام شخص حقیقی / حقوقی :', value: party.name, share: 0.42 },
      { label: 'کد اقتصادی :', value: party.economicCode, share: 0.28 },
      { label: 'شماره ثبت / شماره ملی :', value: party.nationalId, share: 0.3 },
    ],
    [
      { label: 'استان :', value: party.province, share: 0.21 },
      { label: 'شهرستان :', value: party.county, share: 0.21 },
      { label: 'کد پستی :', value: party.postalCode, share: 0.28 },
      { label: 'شهر :', value: party.city, share: 0.3 },
    ],
    [
      { label: 'نشانی :', value: party.address, share: 0.62 },
      { label: 'شماره تلفن / نمابر :', value: party.phone, share: 0.38 },
    ],
  ];

  const drawParty = (title: string, party: OfficialParty, y: number): number =>
    drawCells(partyRows(party), sectionBar(title, y));

  const drawSimpleParty = (y: number): number => {
    let cy = drawCells(
      [
        [
          { label: '', value: model.seller.address, share: 0.68 },
          { label: 'تلفن :', value: model.seller.phone, share: 0.32 },
        ],
      ],
      y,
    );
    if (model.sellerSubtitle) {
      box(M, cy, CW, 16);
      write(model.sellerSubtitle, M, cy + 3, CW, { align: 'center', size: 8.5, color: NAVY });
      cy += 16;
    }
    cy = sectionBar(spec.partyTitle, cy + 4);
    return drawCells(
      [
        [
          { label: `${spec.partyNameLabel} :`, value: model.buyer.name, share: 0.68 },
          { label: 'تلفن :', value: model.buyer.phone, share: 0.32 },
        ],
        [{ label: `${spec.addressLabel} :`, value: model.buyer.address, share: 1 }],
      ],
      cy,
    );
  };

  const drawFormParty = (y: number): number => {
    if (!model.buyer.name && !model.buyer.address) return y;
    return drawCells(
      [
        [
          { label: `${spec.partyNameLabel} :`, value: model.buyer.name, share: 0.55 },
          { label: `${spec.addressLabel} :`, value: model.buyer.address, share: 0.45 },
        ],
      ],
      y,
    );
  };

  // -------------------------------------------------------------------- table
  const columns = model.contracting
    ? CONTRACTING_COLUMNS.map((c) => ({ key: c.key as string, label: c.label, weight: c.weight }))
    : model.columns.map((c) => ({ key: c.key as string, label: c.label, weight: COLUMN_WEIGHT[c.key] }));
  const weightSum = columns.reduce((a, c) => a + c.weight, 0) || 1;
  const widths = columns.map((c) => (CW * c.weight) / weightSum);
  const colX: number[] = [];
  {
    let right = W - M;
    for (const w of widths) {
      colX.push(right - w);
      right -= w;
    }
  }

  const drawTableHeader = (y: number): number => {
    const size = portrait ? 7 : 7.4;
    const lineH = size * 1.35;
    const wrapped = columns.map((col, i) => wrap(col.label, widths[i] - 6, 'faBold', size));
    const maxLines = Math.max(...wrapped.map((lines) => lines.length));
    const h = Math.max(24, maxLines * lineH + 8);
    columns.forEach((_, i) => {
      box(colX[i], y, widths[i], h, SURFACE);
      const lines = wrapped[i];
      const startY = y + (h - lines.length * lineH) / 2;
      lines.forEach((line, li) =>
        write(line, colX[i] + 3, startY + li * lineH, widths[i] - 6, {
          align: 'center',
          size,
          font: 'faBold',
          color: NAVY,
        }),
      );
    });
    return y + h;
  };

  const newPage = (): number => {
    doc.addPage();
    let y = M;
    write(`${model.title} شماره ${model.number} — ادامه`, M, y, CW, { size: 8.5, color: MUTED });
    y += 16;
    return y;
  };

  const bodySize = portrait ? 8.2 : 8.6;
  const bodyLineH = bodySize * 1.45;
  const wrapIdx = new Set(
    columns.map((c, i) => (c.key === 'description' || c.key === 'remark' ? i : -1)).filter((i) => i >= 0),
  );

  /** یک ردیف جدول با شکستن متن ستون‌های شرح */
  const drawRow = (cells: string[], y: number, fill?: string): number => {
    const wrappedCells = cells.map((value, i) =>
      wrapIdx.has(i) ? wrap(value, widths[i] - 8, 'faMedium', bodySize) : [value],
    );
    const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
    const h = Math.max(19, maxLines * bodyLineH + 6);
    let top = y;
    if (top + h > BOTTOM) top = drawTableHeader(newPage());
    cells.forEach((_, i) => {
      box(colX[i], top, widths[i], h, fill);
      const lines = wrappedCells[i];
      const startY = top + (h - lines.length * bodyLineH) / 2 + 1;
      lines.forEach((line, li) =>
        write(line, colX[i] + (wrapIdx.has(i) ? 4 : 2), startY + li * bodyLineH, widths[i] - (wrapIdx.has(i) ? 8 : 4), {
          align: wrapIdx.has(i) ? 'right' : 'center',
          size: bodySize,
          font: wrapIdx.has(i) ? 'faMedium' : 'fa',
          color: NAVY,
        }),
      );
    });
    return top + h;
  };

  /** ردیف برچسب + مبلغ در ستون آخر (یا دو ستون آخر) */
  const labelValueRow = (label: string, value: string, y: number, strong = false, valueCols = 1): number => {
    const h = 19;
    let top = y;
    if (top + h > BOTTOM) top = newPage();
    const valueW = widths.slice(widths.length - valueCols).reduce((a, b) => a + b, 0);
    const labelW = CW - valueW;
    box(M + valueW, top, labelW, h, strong ? SURFACE : undefined);
    write(label, M + valueW + 4, top + 4, labelW - 8, { size: 8.6, font: strong ? 'faBold' : 'fa', color: NAVY });
    box(M, top, valueW, h, strong ? SURFACE : undefined);
    write(value, M + 2, top + 4.5, valueW - 4, { align: 'center', size: 8.6, font: strong ? 'faBold' : 'fa', color: NAVY });
    return top + h;
  };

  let y = drawHeader(M);
  if (spec.header === 'official') {
    y = drawParty('مشخصات فروشنده', model.seller, y);
    y = drawParty(spec.partyTitle, model.buyer, y + 4);
  } else if (spec.header === 'simple') {
    y = drawSimpleParty(y);
  } else {
    y = drawFormParty(y);
  }

  if (model.contracting) {
    y = drawTableHeader(y + 4);
    const sections = contractingDisplayRows(model.contracting.input, model.contracting.result);
    for (const section of sections) {
      if (section.title) {
        const lines = wrap(section.title, CW - 12, 'faBold', 8.4);
        const h = Math.max(17, lines.length * 12 + 5);
        if (y + h > BOTTOM) y = drawTableHeader(newPage());
        box(M, y, CW, h, SURFACE);
        lines.forEach((line, li) => write(line, M + 6, y + 3 + li * 12, CW - 12, { size: 8.4, font: 'faBold', color: NAVY }));
        y += h;
      }
      for (const cells of section.rows) y = drawRow(cells, y);
      y = labelValueRow('وزن آهن آلات به کار برده شده', section.weight, y, true, 2);
    }
    for (const line of contractingFooter(model.contracting.input, model.contracting.result, model.currencyLabel)) {
      y = labelValueRow(line.label, line.value, y, Boolean(line.strong), 2);
    }
  } else {
    y = sectionBar('مشخصات کالا یا خدمات مورد معامله', y + 4);
    y = drawTableHeader(y);
    const keys = model.columns.map((c) => c.key);
    for (const row of model.rows) {
      const cells = keys.map((key) => cellDisplay(row, key, { amount: formatAmount, qty: formatQty }));
      y = drawRow(cells, y, row.kind !== 'GOODS' ? SURFACE : undefined);
    }

    // ردیف «جمع کل»: جمع همهٔ ردیف‌ها (بدون جمع مبالغ واحد)
    const showLineTotals = spec.priced && !spec.payments && spec.vatMode !== 'document';
    const totalsCells = keys.map((key) => totalDisplay(model, key, formatAmount));
    const leading = totalsCells.findIndex((v) => v !== null);
    if (showLineTotals && leading > 0) {
      const totalsH = 21;
      if (y + totalsH > BOTTOM) y = newPage();
      const mergedW = widths.slice(0, leading).reduce((a, b) => a + b, 0);
      box(W - M - mergedW, y, mergedW, totalsH, SURFACE);
      write('جمع کل', W - M - mergedW, y + 4.5, mergedW, { align: 'center', size: 9.5, font: 'faBold', color: NAVY });
      for (let i = leading; i < keys.length; i += 1) {
        box(colX[i], y, widths[i], totalsH, SURFACE);
        write(totalsCells[i] ?? '', colX[i] + 2, y + 5, widths[i] - 4, {
          align: 'center',
          size: 8.6,
          font: 'faBold',
          color: NAVY,
        });
      }
      y += totalsH;
    }
    for (const line of model.summary) {
      y = labelValueRow(line.label, formatAmount(line.amount), y, line.strong);
    }
    for (const adj of model.adjustments) {
      y = labelValueRow(adj.amount < 0 ? `${adj.label} (کسر می‌شود)` : adj.label, formatAmount(Math.abs(adj.amount)), y);
    }
    if (model.adjustments.length) {
      y = labelValueRow('مبلغ قابل پرداخت', formatAmount(model.grandTotal), y, true);
    }
  }

  // ------------------------------------------------------- footer
  const termsSize = 8.2;
  const termsLineH = termsSize * 1.5;
  // مثل برگهٔ اکسل، بندهای شماره‌دار پشت سر هم در یک پاراگراف چاپ می‌شوند.
  const termsLines = model.termsLines.length
    ? wrap(`توضیحات : ${model.termsLines.join('   ')}`, CW - 16, 'fa', termsSize)
    : [];
  const termsH = termsLines.length ? 8 + termsLines.length * termsLineH : 0;
  const bankLines = model.bankText ? wrap(model.bankText, CW - 16, 'faMedium', 8.4) : [];
  const bankH = bankLines.length ? 8 + bankLines.length * 12.6 : 0;
  const paymentsH = model.payments.length ? 15 + 18 + model.payments.length * 17 : 0;
  const saleH = spec.priced && !model.contracting ? 22 : 0;
  const signH = 56;
  if (y + saleH + paymentsH + bankH + termsH + signH > BOTTOM) {
    y = newPage();
  }

  // شرایط و نحوه فروش (نقدی / غیر نقدی) + جمع کل به حروف
  if (saleH) {
    box(M, y, CW, saleH);
    let cursor = W - M - 6;
    if (spec.saleTypeRow) {
      write('شرایط و نحوه فروش :', cursor - 104, y + 5, 104, { size: 9, font: 'faBold', color: NAVY });
      cursor -= 112;
      for (const option of [
        { key: 'CASH', label: 'نقدی' },
        { key: 'CREDIT', label: 'غیر نقدی' },
      ]) {
        const bx = cursor - 10;
        doc.rect(bx, y + 6.5, 9, 9).lineWidth(0.8).strokeColor(NAVY).stroke();
        if (model.saleType === option.key) {
          doc
            .moveTo(bx + 1.8, y + 11)
            .lineTo(bx + 4, y + 13.8)
            .lineTo(bx + 7.6, y + 8)
            .lineWidth(1.4)
            .strokeColor(NAVY)
            .stroke();
        }
        write(option.label, bx - 54, y + 5, 50, { size: 9, color: NAVY });
        cursor = bx - 66;
      }
    }
    write(`جمع کل به حروف : ${model.grandTotalInWords}`, M + 6, y + 5.5, cursor - M - 14, {
      size: 8.4,
      color: NAVY,
    });
    y += saleH;
  }

  // واریزی‌ها
  if (model.payments.length) {
    y = sectionBar('واریزی‌ها', y + 4);
    const pw = [0.08, 0.22, 0.3, 0.4].map((f) => CW * f);
    const px: number[] = [];
    {
      let right = W - M;
      for (const w of pw) {
        px.push(right - w);
        right -= w;
      }
    }
    const prow = (cells: string[], fill?: string, h = 17) => {
      cells.forEach((value, i) => {
        box(px[i], y, pw[i], h, fill);
        write(value, px[i] + 3, y + (h - 11) / 2, pw[i] - 6, { align: i === 3 ? 'right' : 'center', size: 8.4, color: NAVY, font: fill ? 'faBold' : 'fa' });
      });
      y += h;
    };
    prow(['ردیف', 'تاریخ', `مبلغ (${model.currencyLabel})`, 'توضیحات'], SURFACE, 18);
    for (const p of model.payments) prow([String(p.index), p.date, formatAmount(p.amount), p.note]);
  }

  // شمارهٔ شبا (حساب انتخاب‌شده در سند)
  if (bankLines.length) {
    box(M, y, CW, bankH);
    bankLines.forEach((line, li) => write(line, M + 8, y + 4 + li * 12.6, CW - 16, { size: 8.4, font: 'faMedium', color: NAVY }));
    y += bankH;
  }

  // توضیحات (متن شرایط)
  if (termsLines.length) {
    box(M, y, CW, termsH);
    termsLines.forEach((line, li) =>
      write(line, M + 8, y + 4 + li * termsLineH, CW - 16, { size: termsSize, color: BODY }),
    );
    y += termsH;
  }

  // مهر و امضا (تعداد کادرها از نوع سند)؛ مهر شرکت در کادر فروشنده/پیمانکار
  const signCount = spec.signatures.length;
  const signW = CW / signCount;
  const stamp = imageBuffer(model.stampDataUrl);
  const stampIndex = spec.signatures.findIndex((label) => /فروشنده|پیمانکار/.test(label));
  spec.signatures.forEach((label, i) => {
    const x = W - M - signW * (i + 1);
    box(x, y, signW, signH);
    write(label, x, y + 6, signW, { align: 'center', size: 9.5, font: 'faBold', color: NAVY });
    if (stamp && i === stampIndex) {
      try {
        doc.image(stamp, x + signW / 2 - 45, y + 20, { fit: [90, signH - 24], align: 'center', valign: 'center' });
      } catch {
        /* تصویر نامعتبر نادیده گرفته می‌شود */
      }
    }
  });

  // شمارهٔ صفحه (فقط برای اسناد چندصفحه‌ای)
  const range = doc.bufferedPageRange();
  if (range.count > 1) {
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      write(`صفحه ${i + 1} از ${range.count}`, M, H - M - 6, CW, { align: 'center', size: 7.5, color: MUTED });
    }
  }

  doc.end();
  return finished;
}
