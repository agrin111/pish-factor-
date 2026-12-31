import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fa, renderQuotationPdf } from '@/lib/pdf';
import { buildInvoicePdfFileName, parseContentDispositionFileName } from '@/lib/pdf-filename';
import { jalaliToDate } from '@/lib/jalali';
import { makeCompany, makeItem, makeQuotation } from './helpers/fixtures';

describe('آماده‌سازی متن فارسی برای PDF', () => {
  it('نشانه‌های لاتین و عددی را برای موتور PDF برعکس می‌کند', () => {
    expect(fa('شماره AG-1001')).toContain('1001-GA');
    expect(fa('۱۴۰۵/۰۸/۲۸')).toBe('۸۲/۸۰/۵۰۴۱');
  });

  it('متن بدون حرف فارسی دست‌نخورده می‌ماند', () => {
    expect(fa('AG-1001')).toBe('AG-1001');
    expect(fa('09120000000')).toBe('09120000000');
  });

  it('پرانتزها را آینه می‌کند', () => {
    expect(fa('(نمونه)')).toBe(')نمونه(');
  });

  it('متن خالی را مدیریت می‌کند', () => {
    expect(fa(null)).toBe('');
    expect(fa(undefined)).toBe('');
  });
});

describe('تولید فایل PDF رسمی (افقی)', () => {
  it('یک فایل PDF معتبر A4 افقی با فونت فارسی می‌سازد', async () => {
    const fontRegular = path.join(process.cwd(), 'assets/fonts/Vazirmatn-Regular.ttf');
    expect(fs.existsSync(fontRegular)).toBe(true);
    const pdf = await renderQuotationPdf(makeQuotation(), makeCompany());
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(3000);
    // صفحهٔ افقی: عرض بیشتر از ارتفاع
    const box = pdf.toString('latin1').match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
    expect(box).not.toBeNull();
    expect(Number(box?.[1])).toBeGreaterThan(Number(box?.[2]));
  });

  it('فاکتور فروش با سربرگ متفرقه و فروش غیر نقدی نیز تولید می‌شود', async () => {
    const pdf = await renderQuotationPdf(
      makeQuotation({ docType: 'INVOICE', saleType: 'CREDIT', letterheadType: 'MISC' }),
      makeCompany(),
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('فایل PDF در اندازه A5 نیز معتبر تولید می‌شود', async () => {
    const pdf = await renderQuotationPdf(makeQuotation(), makeCompany(), { paperSize: 'A5' });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const pageCount = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
    expect(pageCount).toBe(1);
  });

  it('اسناد پرردیف را بدون حذف اقلام در چند صفحه تولید می‌کند', async () => {
    const items = Array.from({ length: 50 }, (_, idx) =>
      makeItem({ id: `i-${idx + 1}`, rowIndex: idx + 1, productName: `کالای نمونه ${idx + 1}` }),
    );
    const pdf = await renderQuotationPdf(makeQuotation({}, items), makeCompany());
    const pageCount = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
    expect(pageCount).toBeGreaterThanOrEqual(2);
  });
});

describe('نام فایل PDF خروجی', () => {
  it('نام فایل را با نام مشتری و تاریخ شمسی پیش‌فاکتور می‌سازد', () => {
    const issueDate = jalaliToDate(1405, 8, 28);
    expect(
      buildInvoicePdfFileName({
        customerName: 'شرکت فولاد آگرین',
        issueDate,
        documentNumber: 'AG-1405-0001',
        paperSize: 'A4',
      }),
    ).toBe('شرکت فولاد آگرین - ۱۴۰۵-۰۸-۲۸.pdf');
  });

  it('کاراکترهای غیرمجاز نام فایل را پاک‌سازی و اندازه A5 را لحاظ می‌کند', () => {
    const issueDate = jalaliToDate(1405, 9, 2);
    expect(
      buildInvoicePdfFileName({
        customerName: 'آقای رضایی / پروژه: شمال',
        issueDate,
        paperSize: 'A5',
      }),
    ).toBe('آقای رضایی پروژه شمال - ۱۴۰۵-۰۹-۰۲ - A5.pdf');
  });

  it('نام فایل UTF-8 را از هدر Content-Disposition استخراج می‌کند', () => {
    const encoded = encodeURIComponent('شرکت نمونه - ۱۴۰۵-۰۹-۰۲.pdf');
    expect(
      parseContentDispositionFileName(
        `attachment; filename="invoice-AG-1405-0001-A4.pdf"; filename*=UTF-8''${encoded}`,
      ),
    ).toBe('شرکت نمونه - ۱۴۰۵-۰۹-۰۲.pdf');
  });
});
