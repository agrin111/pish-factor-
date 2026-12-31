'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, FileSpreadsheet, Upload } from 'lucide-react';
import type { DocType } from '@prisma/client';
import { saveQuotationAction } from '@/actions/quotations';
import { initialActionState } from '@/lib/forms';
import { formatNumber, formatPersianText } from '@/lib/format';
import { calcDocument } from '@/lib/doc-calc';
import { DOC_TYPE_KEYS, DOC_TYPE_SPECS, docSpec } from '@/lib/doc-types';
import { DOC_TYPE_LABEL, UNIT_LABEL } from '@/lib/labels';
import { formatJalali, parseJalaliInput } from '@/lib/jalali';
import type { ExcelImportResult } from '@/lib/excel-import';
import { PageHeader } from '@/components/ui/page-header';

interface Props {
  defaults: { notes: string; validDays: number; currency: 'TOMAN' | 'RIAL' };
}

/** ورود پیش‌فاکتور از فایل اکسل (قالب «پیش فاکتور رسمی») با پیش‌نمایش پیش از ذخیره */
export function ExcelImportView({ defaults }: Props) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [sheet, setSheet] = useState('');
  const [result, setResult] = useState<ExcelImportResult | null>(null);
  const [buyerName, setBuyerName] = useState('');
  const [docType, setDocType] = useState<DocType>('PROFORMA');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const parse = async (selected: File, sheetName?: string) => {
    setLoading(true);
    setError('');
    try {
      const form = new FormData();
      form.set('file', selected);
      if (sheetName) form.set('sheet', sheetName);
      const response = await fetch('/api/invoices/import', { method: 'POST', body: form });
      const data = (await response.json()) as
        | { ok: true; result: ExcelImportResult }
        | { ok: false; error: string; sheetNames?: string[] };
      if (!data.ok) {
        setResult(null);
        setError(data.error);
        if (data.sheetNames?.length) {
          setSheetNames(data.sheetNames);
          if (sheetName) setSheet(sheetName);
        }
        return;
      }
      setResult(data.result);
      setSheetNames(data.result.sheetNames);
      setSheet(data.result.sheetName);
      setBuyerName(data.result.buyer.name);
      setDocType(data.result.docType);
    } catch {
      setError('ارتباط با سرور برقرار نشد.');
    } finally {
      setLoading(false);
    }
  };

  const spec = docSpec(docType);
  const totals = result
    ? calcDocument({
        items: result.rows.map((row) => ({
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          lineDiscount: spec.hasDiscount ? row.lineDiscount : 0,
        })),
        vat: { mode: spec.vatMode, include: spec.vatMode !== 'none' && result.includeVat, rate: result.vatRate },
        payments: spec.payments ? result.payments : [],
      })
    : null;

  const create = async () => {
    if (!result) return;
    if (!buyerName.trim()) {
      setError('نام خریدار را وارد کنید.');
      return;
    }
    if (result.rows.length === 0 && !(spec.contracting && result.contracting)) {
      setError('هیچ ردیف کالایی برای ایجاد سند وجود ندارد.');
      return;
    }
    setCreating(true);
    setError('');
    const issueDate = parseJalaliInput(result.dateText) ? result.dateText : formatJalali(new Date());
    const notes = [result.terms || defaults.notes, result.number ? `شماره در اکسل: ${result.number}` : '']
      .filter(Boolean)
      .join('\n');
    const payload = {
      buyer: { ...result.buyer, name: buyerName.trim() },
      docType,
      saleType: 'CASH',
      issueDate,
      validDays: defaults.validDays,
      status: 'DRAFT',
      currency: 'RIAL',
      includeVat: spec.vatMode !== 'none' && result.includeVat,
      vatRate: result.vatRate,
      transportCost: 0,
      discountAmount: 0,
      notes,
      letterheadType: 'MAIN',
      payments: spec.payments
        ? result.payments.map((p) => ({ paidAt: p.date, amount: p.amount, note: p.note }))
        : [],
      contracting: spec.contracting ? (result.contracting ?? undefined) : undefined,
      items: spec.contracting
        ? []
        : result.rows.map((row, index) => ({
            rowIndex: index + 1,
            productName: row.description,
            unit: row.unit,
            quantity: row.quantity,
            unitPrice: spec.priced ? row.unitPrice : 0,
            lineDiscount: spec.hasDiscount ? row.lineDiscount : 0,
            weightKg: 0,
            lineKind: spec.sideRows ? row.lineKind : 'GOODS',
            productCode: row.productCode,
            shipDate: row.shipDate,
            remark: row.remark,
          })),
    };
    const form = new FormData();
    form.set('payload', JSON.stringify(payload));
    try {
      const saved = await saveQuotationAction(initialActionState, form);
      if (!saved.ok) {
        const details = saved.errors ? Object.values(saved.errors).flat().join(' — ') : '';
        setError([saved.message, details].filter(Boolean).join(' '));
        return;
      }
      const data = saved.data as { id?: string } | undefined;
      router.push(data?.id ? `/invoices/${data.id}` : '/invoices');
    } catch {
      setError('ارتباط با سرور برقرار نشد.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="ورود از اکسل"
        description="فایل پیش‌فاکتور اکسل (قالب‌های شرکت: پیش فاکتور رسمی، صورت حساب، صورتحساب چندمرحله‌ای، صورت وضعیت، فرم‌ها) را انتخاب کنید؛ نوع سند خودکار تشخیص داده می‌شود؛ پس از بررسی پیش‌نمایش، پیش‌نویس با شمارهٔ جدید ساخته می‌شود."
        actions={
          <Link href="/invoices" className="btn btn-secondary">
            بازگشت به آرشیو
          </Link>
        }
      />

      <div className="card card-pad flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1">
          <label className="label" htmlFor="excel-file">
            فایل اکسل (.xlsx)
          </label>
          <input
            id="excel-file"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="input"
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null;
              setFile(selected);
              setResult(null);
              setSheetNames([]);
              setSheet('');
              if (selected) void parse(selected);
            }}
          />
        </div>
        {sheetNames.length > 1 && (
          <div className="min-w-[200px]">
            <label className="label" htmlFor="excel-sheet">
              برگه
            </label>
            <select
              id="excel-sheet"
              className="select"
              value={sheet}
              onChange={(event) => {
                setSheet(event.target.value);
                if (file) void parse(file, event.target.value);
              }}
            >
              {sheetNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
        {loading && <span className="muted text-xs">در حال خواندن فایل...</span>}
      </div>

      {error && (
        <div className="alert alert-danger">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && totals && (
        <>
          {result.totalMismatch && result.excelTotal !== null && (
            <div className="alert alert-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                جمع اکسل {formatNumber(result.excelTotal, 0)} با جمع واقعی {formatNumber(totals.grandTotal, 0)}{' '}
                فرق دارد. سند با جمع واقعی (همهٔ ردیف‌ها) ساخته می‌شود.
              </span>
            </div>
          )}
          {result.warnings.map((warning) => (
            <div key={warning} className="alert alert-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{warning}</span>
            </div>
          ))}

          <div className="card card-pad grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <span className="label">عنوان در اکسل</span>
              <div>{result.title || '—'}</div>
            </div>
            <div>
              <span className="label">شماره در اکسل</span>
              <div dir="ltr" className="text-right">
                {result.number || '—'}
              </div>
            </div>
            <div>
              <span className="label">تاریخ</span>
              <div className="numeric">{result.dateText || '—'}</div>
            </div>
            <div>
              <label className="label" htmlFor="import-doc-type">
                نوع سند جدید
              </label>
              <select
                id="import-doc-type"
                className="select"
                value={docType}
                onChange={(event) => setDocType(event.target.value as DocType)}
              >
                {DOC_TYPE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {DOC_TYPE_SPECS[key].label}
                    {key === result.docType ? ' (تشخیص خودکار)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="import-buyer">
                نام خریدار *
              </label>
              <input
                id="import-buyer"
                className="input"
                value={buyerName}
                onChange={(event) => setBuyerName(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <span className="label">سایر مشخصات خریدار</span>
              <div className="leading-relaxed">
                {[
                  result.buyer.nationalId && `شماره ثبت/ملی: ${result.buyer.nationalId}`,
                  result.buyer.economicCode && `کد اقتصادی: ${result.buyer.economicCode}`,
                  result.buyer.province && `استان: ${result.buyer.province}`,
                  result.buyer.city && `شهر: ${result.buyer.city}`,
                  result.buyer.postalCode && `کد پستی: ${result.buyer.postalCode}`,
                  result.buyer.address && `نشانی: ${result.buyer.address}`,
                  result.buyer.phone && `تلفن: ${result.buyer.phone}`,
                ]
                  .filter(Boolean)
                  .map((part) => formatPersianText(String(part)))
                  .join(' · ') || '—'}
              </div>
            </div>
          </div>

          {result.contracting && (
            <div className="alert alert-info">
              جدول صورت وضعیت پیمانکاری با {formatNumber(result.contracting.sections.length, 0)} بخش خوانده شد؛ مبلغ نهایی
              محاسبه‌شده: {formatNumber(result.computedTotal, 0)}
            </div>
          )}
          {result.payments.length > 0 && (
            <div className="alert alert-info">
              واریزی‌ها: {formatNumber(totals.paidAmount, 0)} · مانده: {formatNumber(totals.remainingAmount, 0)}
            </div>
          )}
          <div className={`card overflow-hidden${result.rows.length ? '' : ' hidden'}`}>
            <div className="table-wrap !rounded-none !border-0">
              <table className="data" style={{ minWidth: 900 }}>
                <thead>
                  <tr>
                    <th>ردیف</th>
                    <th>شرح کالا یا خدمات</th>
                    <th>تعداد/مقدار</th>
                    <th>واحد</th>
                    <th>مبلغ واحد</th>
                    <th>مبلغ کل</th>
                    <th>تخفیف</th>
                    <th>مالیات و عوارض</th>
                    <th>جمع کل</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, index) => {
                    const line = totals.lines[index];
                    return (
                      <tr key={`${row.description}-${index}`}>
                        <td className="numeric">{formatNumber(index + 1, 0)}</td>
                        <td>{formatPersianText(row.description)}</td>
                        <td className="numeric">{formatNumber(row.quantity, 3)}</td>
                        <td>
                          {UNIT_LABEL[row.unit]}
                          {row.unitLabel && row.unitLabel.replace(/\s/g, '') !== UNIT_LABEL[row.unit].replace(/\s/g, '') ? (
                            <span className="muted"> ({row.unitLabel})</span>
                          ) : null}
                        </td>
                        <td className="numeric">{formatNumber(row.unitPrice, 0)}</td>
                        <td className="numeric">{formatNumber(line.lineTotal, 0)}</td>
                        <td className="numeric">{formatNumber(line.lineDiscount, 0)}</td>
                        <td className="numeric">{formatNumber(line.lineVat, 0)}</td>
                        <td className="numeric font-semibold">{formatNumber(line.lineGrandTotal, 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold">
                    <td colSpan={5}>جمع کل (همهٔ ردیف‌ها)</td>
                    <td className="numeric">{formatNumber(totals.itemsSubtotal, 0)}</td>
                    <td className="numeric">{formatNumber(totals.itemsDiscount, 0)}</td>
                    <td className="numeric">{formatNumber(totals.vatAmount, 0)}</td>
                    <td className="numeric">{formatNumber(totals.grandTotal, 0)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="muted text-xs">
              {result.includeVat
                ? `مالیات و عوارض ${formatNumber(result.vatRate, 2)}٪ روی هر ردیف`
                : 'بدون مالیات'}{' '}
              · مشتری و شرح کالاها در حافظه ذخیره می‌شوند
            </span>
            <button type="button" className="btn btn-primary" onClick={create} disabled={creating}>
              <FileSpreadsheet className="h-4 w-4" />
              {creating ? 'در حال ایجاد...' : `ایجاد ${DOC_TYPE_LABEL[docType]}`}
            </button>
          </div>
        </>
      )}

      {!result && !error && !loading && (
        <div className="card card-pad muted flex items-center gap-2 text-xs">
          <Upload className="h-4 w-4" />
          پس از انتخاب فایل، پیش‌نمایش ردیف‌ها و جمع‌ها اینجا نمایش داده می‌شود.
        </div>
      )}
    </div>
  );
}
