import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import bidiFactory from 'bidi-js';
import { ArabicShaper } from 'arabic-persian-reshaper';
import type { CompanySettings, Quotation, QuotationItem } from '@prisma/client';
import { buildOfficialDocument, officialColumns, type OfficialParty } from '@/lib/official-document';
import { formatAmount, formatQty } from '@/lib/invoice-format';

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
}

/** متن بدون تبدیل ارقام (ارقام لاتین با جداکنندهٔ هزارگان مثل برگهٔ اکسل) */
function plain(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/[\u200B\u200E\u200F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ابعاد پایه: A4 افقی (پوینت). A5 افقی با مقیاس کوچک‌تر از همین طرح ساخته می‌شود.
const BASE_W = 841.89;
const BASE_H = 595.28;
const A5_SCALE = 595.28 / 841.89;

export async function renderQuotationPdf(
  quotation: PdfQuotation,
  company: CompanySettings,
  options?: { paperSize?: PaperSize },
): Promise<Buffer> {
  const paperSize: PaperSize = options?.paperSize === 'A5' ? 'A5' : 'A4';
  const scale = paperSize === 'A5' ? A5_SCALE : 1;
  const model = buildOfficialDocument(quotation, company);

  const W = BASE_W;
  const H = BASE_H;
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
    const logoW = 78;
    const logoH = 52;
    if (model.logoDataUrl?.startsWith('data:image/')) {
      try {
        const buffer = Buffer.from(model.logoDataUrl.split(',')[1] ?? '', 'base64');
        doc.image(buffer, W - M - logoW, top + 3, { fit: [logoW, logoH], align: 'center', valign: 'center' });
      } catch {
        /* تصویر نامعتبر نادیده گرفته می‌شود */
      }
    }

    write(model.title, M + 200, top + 6, CW - 400, { align: 'center', size: 20, font: 'faBold', color: NAVY });
    write(model.seller.name, M + 200, top + 36, CW - 400, { align: 'center', size: 9.5, color: MUTED });

    const metaW = 180;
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

  /** ردیف‌های یک بلوک مشخصات: هر خانه برچسب + مقدار، از راست به چپ */
  const partyRows = (party: OfficialParty): { label: string; value: string; share: number }[][] => [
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

  const drawParty = (title: string, party: OfficialParty, y: number): number => {
    let cy = sectionBar(title, y);
    const rowH = 16;
    for (const row of partyRows(party)) {
      let right = W - M;
      for (const cell of row) {
        const w = CW * cell.share;
        const x = right - w;
        box(x, cy, w, rowH);
        doc.font('fa').fontSize(8);
        const labelW = Math.min(w * 0.6, doc.widthOfString(fa(cell.label), { features: ['rtla'] }) + 4);
        write(cell.label, right - 4 - labelW, cy + 3, labelW, { size: 8, color: MUTED });
        write(cell.value, x + 4, cy + 2.7, w - labelW - 12, { size: 8.5, font: 'faMedium', color: NAVY });
        right = x;
      }
      cy += rowH;
    }
    return cy;
  };

  // -------------------------------------------------------------------- table
  const columns = officialColumns(model.currencyLabel);
  const widths = [26, 216, 56, 52, 74, 84, 62, 84, 70];
  widths.push(CW - widths.reduce((a, b) => a + b, 0));
  const colX: number[] = [];
  {
    let right = W - M;
    for (const w of widths) {
      colX.push(right - w);
      right -= w;
    }
  }

  const drawTableHeader = (y: number): number => {
    const size = 7.4;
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

  let y = drawHeader(M);
  y = drawParty('مشخصات فروشنده', model.seller, y);
  y = drawParty('مشخصات خریدار', model.buyer, y + 4);
  y = sectionBar('مشخصات کالا یا خدمات مورد معامله', y + 4);
  y = drawTableHeader(y);

  const bodySize = 8.6;
  const bodyLineH = bodySize * 1.45;
  for (const row of model.rows) {
    const cells = [
      String(row.index),
      row.description,
      formatQty(row.quantity),
      row.unit,
      formatAmount(row.unitPrice),
      formatAmount(row.lineTotal),
      row.lineDiscount ? formatAmount(row.lineDiscount) : '',
      formatAmount(row.afterDiscount),
      formatAmount(row.lineVat),
      formatAmount(row.lineGrandTotal),
    ];
    const descLines = wrap(cells[1], widths[1] - 8, 'faMedium', bodySize);
    const h = Math.max(19, descLines.length * bodyLineH + 6);
    if (y + h > BOTTOM) {
      y = drawTableHeader(newPage());
    }
    cells.forEach((value, i) => {
      box(colX[i], y, widths[i], h);
      if (i === 1) {
        const startY = y + (h - descLines.length * bodyLineH) / 2 + 1;
        descLines.forEach((line, li) =>
          write(line, colX[i] + 4, startY + li * bodyLineH, widths[i] - 8, {
            size: bodySize,
            font: 'faMedium',
            color: NAVY,
          }),
        );
      } else {
        write(value, colX[i] + 2, y + (h - bodyLineH) / 2 + 1, widths[i] - 4, {
          align: 'center',
          size: bodySize,
          color: NAVY,
        });
      }
    });
    y += h;
  }

  // ------------------------------------------------------- totals and footer
  const termsSize = 8.2;
  const termsLineH = termsSize * 1.5;
  // مثل برگهٔ اکسل، بندهای شماره‌دار پشت سر هم در یک پاراگراف چاپ می‌شوند.
  const termsLines = model.termsLines.length
    ? wrap(`توضیحات : ${model.termsLines.join('   ')}`, CW - 16, 'fa', termsSize)
    : [];
  const termsH = termsLines.length ? 8 + termsLines.length * termsLineH : 0;
  const footerNeeded = 21 + model.adjustments.length * 18 + (model.adjustments.length ? 19 : 0) + 22 + termsH + 52;
  if (y + footerNeeded > BOTTOM) {
    y = newPage();
  }

  // ردیف «جمع کل»: جمع همهٔ ردیف‌ها (بدون جمع مبالغ واحد)
  const totalsH = 21;
  const mergedW = widths.slice(0, 5).reduce((a, b) => a + b, 0);
  box(W - M - mergedW, y, mergedW, totalsH, SURFACE);
  write('جمع کل', W - M - mergedW, y + 4.5, mergedW, { align: 'center', size: 9.5, font: 'faBold', color: NAVY });
  const totalValues = [
    model.totals.lineTotal,
    model.totals.lineDiscount,
    model.totals.afterDiscount,
    model.totals.lineVat,
    model.totals.lineGrandTotal,
  ];
  totalValues.forEach((value, k) => {
    const i = k + 5;
    box(colX[i], y, widths[i], totalsH, SURFACE);
    write(k === 1 && !value ? '' : formatAmount(value), colX[i] + 2, y + 5, widths[i] - 4, {
      align: 'center',
      size: 8.8,
      font: 'faBold',
      color: NAVY,
    });
  });
  y += totalsH;

  if (model.adjustments.length) {
    const labelW = CW - widths[9];
    for (const adj of model.adjustments) {
      box(M + widths[9], y, labelW, 18);
      write(adj.amount < 0 ? `${adj.label} (کسر می‌شود)` : adj.label, M + widths[9] + 4, y + 3.5, labelW - 8, {
        size: 8.5,
        color: NAVY,
      });
      box(colX[9], y, widths[9], 18);
      write(formatAmount(Math.abs(adj.amount)), colX[9] + 2, y + 4, widths[9] - 4, { align: 'center', size: 8.6, color: NAVY });
      y += 18;
    }
    box(M + widths[9], y, labelW, 19, SURFACE);
    write('مبلغ قابل پرداخت', M + widths[9] + 4, y + 4, labelW - 8, { size: 9, font: 'faBold', color: NAVY });
    box(colX[9], y, widths[9], 19, SURFACE);
    write(formatAmount(model.grandTotal), colX[9] + 2, y + 4.5, widths[9] - 4, {
      align: 'center',
      size: 8.8,
      font: 'faBold',
      color: NAVY,
    });
    y += 19;
  }

  // شرایط و نحوه فروش (نقدی / غیر نقدی) + جمع کل به حروف
  const saleH = 22;
  box(M, y, CW, saleH);
  let cursor = W - M - 6;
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
  write(`جمع کل به حروف : ${model.grandTotalInWords}`, M + 6, y + 5.5, cursor - M - 14, {
    size: 8.4,
    color: NAVY,
  });
  y += saleH;

  // توضیحات (متن شرایط)
  if (termsLines.length && model.termsLines.length) {
    box(M, y, CW, termsH);
    termsLines.forEach((line, li) =>
      write(line, M + 8, y + 4 + li * termsLineH, CW - 16, { size: termsSize, color: BODY }),
    );
    y += termsH;
  }

  // مهر و امضا
  const signH = 50;
  const half = CW / 2;
  box(M + half, y, half, signH);
  write('مهر و امضاء فروشنده', M + half, y + 6, half, { align: 'center', size: 9.5, font: 'faBold', color: NAVY });
  box(M, y, half, signH);
  write('مهر و امضاء خریدار', M, y + 6, half, { align: 'center', size: 9.5, font: 'faBold', color: NAVY });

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
