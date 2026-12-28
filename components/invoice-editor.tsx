'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import type { DocType, LetterheadType, QuotationStatus, SaleType, UnitType } from '@prisma/client';
import { saveQuotationAction } from '@/actions/quotations';
import { initialActionState } from '@/lib/forms';
import { SubmitButton } from '@/components/submit-button';
import { AutocompleteInput, type AutocompleteOption } from '@/components/autocomplete-input';
import {
  amountInWords,
  formatCurrency,
  formatDocumentNumber,
  formatNumber,
  toEnglishDigits,
  toNumber,
  toPersianDigits,
} from '@/lib/format';
import { NumberField } from '@/components/number-field';
import {
  DOC_TYPE_LABEL,
  SALE_TYPE_LABEL,
  STATUS_LABEL,
  UNITS,
  UNIT_LABEL,
} from '@/lib/labels';
import { addDays, formatJalali, parseJalaliInput } from '@/lib/jalali';
import { computeClientTotals } from '@/lib/invoice-math';
import { nameKey } from '@/lib/normalize';

export interface EditorCustomer {
  id: string;
  name: string;
  mobile: string;
  secondaryPhone?: string | null;
  nationalId?: string | null;
  economicCode?: string | null;
  province?: string | null;
  county?: string | null;
  city?: string | null;
  postalCode?: string | null;
  address: string | null;
}

/** یک ردیف «حافظهٔ کالا» برای پیشنهاد خودکار */
export interface EditorProductMemory {
  id: string;
  name: string;
  unit: UnitType;
  lastUnitPrice: string;
  useCount: number;
  lastUsedAt: string;
}

export interface EditorBuyer {
  customerId: string;
  name: string;
  economicCode: string;
  nationalId: string;
  province: string;
  county: string;
  city: string;
  postalCode: string;
  address: string;
  phone: string;
  mobile: string;
}

export interface EditorQuotation {
  id: string;
  number: string;
  buyer: EditorBuyer;
  docType: DocType;
  saleType: SaleType;
  issueDateLabel: string;
  validDays: number;
  status: QuotationStatus;
  currency: 'TOMAN' | 'RIAL';
  includeVat: boolean;
  vatRate: string;
  transportCost: string;
  discountAmount: string;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  notes: string | null;
  letterheadType: LetterheadType;
  items: {
    id: string;
    productName: string;
    unit: UnitType;
    quantity: string;
    unitPrice: string;
    lineDiscount: string;
    branchCount: string;
    lengthMeters: string;
    weightKg: string;
  }[];
}

interface Props {
  customers: EditorCustomer[];
  productMemory: EditorProductMemory[];
  nextNumberPreview?: string;
  defaults: {
    currency: 'TOMAN' | 'RIAL';
    includeVat: boolean;
    vatRate: string;
    validDays: number;
    paymentTerms: string | null;
    deliveryTerms: string | null;
    notes?: string | null;
  };
  existing?: EditorQuotation;
}

interface RowState {
  key: string;
  productName: string;
  unit: UnitType;
  quantity: string;
  unitPrice: string;
  lineDiscount: string;
  branchCount: string;
  lengthMeters: string;
  weightKg: string;
}

let rowCounter = 0;
const newKey = () => `row-${Date.now()}-${(rowCounter += 1)}`;

function emptyRow(): RowState {
  return {
    key: newKey(),
    productName: '',
    unit: 'KILOGRAM',
    quantity: '',
    unitPrice: '',
    lineDiscount: '',
    branchCount: '',
    lengthMeters: '',
    weightKg: '0',
  };
}

const EMPTY_BUYER: EditorBuyer = {
  customerId: '',
  name: '',
  economicCode: '',
  nationalId: '',
  province: 'تهران',
  county: '',
  city: '',
  postalCode: '',
  address: '',
  phone: '',
  mobile: '',
};

const SUGGESTION_LIMIT = 12;

export function InvoiceEditor({ customers, productMemory, nextNumberPreview, defaults, existing }: Props) {
  const router = useRouter();

  const [buyer, setBuyer] = useState<EditorBuyer>(existing?.buyer ?? EMPTY_BUYER);
  const [docType, setDocType] = useState<DocType>(existing?.docType ?? 'PROFORMA');
  const [saleType, setSaleType] = useState<SaleType>(existing?.saleType ?? 'CASH');
  const [issueDate, setIssueDate] = useState(
    existing?.issueDateLabel ?? formatJalali(new Date()),
  );
  const [validDays, setValidDays] = useState(String(existing?.validDays ?? defaults.validDays));
  const [status, setStatus] = useState<QuotationStatus>(existing?.status ?? 'DRAFT');
  const [currency, setCurrency] = useState<'TOMAN' | 'RIAL'>(
    existing?.currency ?? defaults.currency,
  );
  const [includeVat, setIncludeVat] = useState(existing?.includeVat ?? defaults.includeVat);
  const [vatRate, setVatRate] = useState(existing?.vatRate ?? defaults.vatRate);
  const [transportCost, setTransportCost] = useState(existing?.transportCost ?? '0');
  const [discountAmount, setDiscountAmount] = useState(existing?.discountAmount ?? '0');
  const [paymentTerms, setPaymentTerms] = useState(
    existing ? (existing.paymentTerms ?? '') : (defaults.paymentTerms ?? ''),
  );
  const [deliveryTerms, setDeliveryTerms] = useState(
    existing ? (existing.deliveryTerms ?? '') : (defaults.deliveryTerms ?? ''),
  );
  const [notes, setNotes] = useState(existing ? (existing.notes ?? '') : (defaults.notes ?? ''));
  const [letterheadType, setLetterheadType] = useState<LetterheadType>(
    existing?.letterheadType ?? 'MAIN',
  );

  const [rows, setRows] = useState<RowState[]>(
    existing && existing.items.length > 0
      ? existing.items.map((item) => ({
          key: newKey(),
          productName: item.productName,
          unit: item.unit,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineDiscount: item.lineDiscount === '0' ? '' : item.lineDiscount,
          branchCount: item.branchCount,
          lengthMeters: item.lengthMeters,
          weightKg: item.weightKg,
        }))
      : [emptyRow()],
  );

  const [state, setState] = useState(initialActionState);
  const [submitting, setSubmitting] = useState(false);
  const [clientError, setClientError] = useState('');

  const currencyLabel = currency === 'RIAL' ? 'ریال' : 'تومان';

  const totals = useMemo(
    () =>
      computeClientTotals({
        items: rows.map((row) => ({
          quantity: toNumber(row.quantity),
          unitPrice: toNumber(row.unitPrice),
          lineDiscount: toNumber(row.lineDiscount),
        })),
        includeVat,
        vatRate: toNumber(vatRate),
        transportCost: toNumber(transportCost),
        discountAmount: toNumber(discountAmount),
      }),
    [rows, includeVat, vatRate, transportCost, discountAmount],
  );

  const sortedMemory = useMemo(
    () =>
      [...productMemory]
        .map((item) => ({ ...item, key: nameKey(item.name) }))
        .sort(
          (a, b) =>
            b.useCount - a.useCount ||
            new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime(),
        ),
    [productMemory],
  );

  const customerIndex = useMemo(
    () => customers.map((customer) => ({ customer, key: nameKey(customer.name) })),
    [customers],
  );

  useEffect(() => {
    if (state.ok) {
      const created = state.data as { id?: string } | undefined;
      if (created?.id) router.push(`/invoices/${created.id}`);
      else router.push('/invoices');
    }
  }, [state, router]);

  const updateRow = (key: string, patch: Partial<RowState>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const moveRow = (index: number, delta: -1 | 1) => {
    setRows((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const productOptions = (text: string): AutocompleteOption[] => {
    const query = nameKey(text);
    const list = query
      ? sortedMemory.filter((item) => item.key.includes(query) && item.key !== query)
      : sortedMemory;
    return list.slice(0, SUGGESTION_LIMIT).map((item) => ({
      key: item.id,
      label: item.name,
      hint: `${UNIT_LABEL[item.unit]} · آخرین قیمت ${formatNumber(item.lastUnitPrice, 0)} · ${formatNumber(item.useCount, 0)} بار`,
    }));
  };

  const applyMemory = (rowKey: string, memoryId: string) => {
    const memory = productMemory.find((item) => item.id === memoryId);
    if (!memory) return;
    updateRow(rowKey, {
      productName: memory.name,
      unit: memory.unit,
      unitPrice: toNumber(memory.lastUnitPrice) > 0 ? memory.lastUnitPrice : '',
    });
  };

  const customerOptions = (text: string): AutocompleteOption[] => {
    const query = nameKey(text);
    if (!query) return [];
    return customerIndex
      .filter((entry) => entry.key.includes(query))
      .slice(0, SUGGESTION_LIMIT)
      .map(({ customer }) => ({
        key: customer.id,
        label: customer.name,
        hint: [customer.city, customer.economicCode || customer.nationalId, customer.secondaryPhone]
          .filter(Boolean)
          .join(' · '),
      }));
  };

  const applyCustomer = (customerId: string) => {
    const customer = customers.find((item) => item.id === customerId);
    if (!customer) return;
    setBuyer({
      customerId: customer.id,
      name: customer.name,
      economicCode: customer.economicCode ?? '',
      nationalId: customer.nationalId ?? '',
      province: customer.province ?? 'تهران',
      county: customer.county ?? '',
      city: customer.city ?? '',
      postalCode: customer.postalCode ?? '',
      address: customer.address ?? '',
      phone: customer.secondaryPhone ?? '',
      mobile: customer.mobile ?? '',
    });
  };

  const setBuyerField = (field: keyof EditorBuyer, value: string) =>
    setBuyer((current) => ({ ...current, [field]: value }));

  const buildPayload = () => ({
    id: existing?.id,
    buyer: { ...buyer, customerId: buyer.customerId || undefined },
    docType,
    saleType,
    issueDate,
    validDays: Number(validDays) || 0,
    status,
    currency,
    includeVat,
    vatRate: toNumber(vatRate),
    transportCost: toNumber(transportCost),
    discountAmount: toNumber(discountAmount),
    paymentTerms,
    deliveryTerms,
    notes,
    letterheadType,
    items: rows.map((row, index) => ({
      rowIndex: index + 1,
      productName: row.productName,
      unit: row.unit,
      quantity: toNumber(row.quantity),
      unitPrice: toNumber(row.unitPrice),
      lineDiscount: toNumber(row.lineDiscount),
      branchCount: toNumber(row.branchCount) || undefined,
      lengthMeters: toNumber(row.lengthMeters) || undefined,
      weightKg: toNumber(row.weightKg),
    })),
  });

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setClientError('');

    if (!buyer.name.trim()) {
      setClientError('نام خریدار (شخص حقیقی/حقوقی) را وارد کنید.');
      return;
    }
    if (!parseJalaliInput(issueDate)) {
      setClientError('تاریخ صدور معتبر نیست. نمونه صحیح: ۱۴۰۵/۰۹/۱۸');
      return;
    }
    if (rows.length === 0 || rows.some((row) => !row.productName.trim())) {
      setClientError('هر ردیف باید شرح کالا یا خدمات داشته باشد.');
      return;
    }
    if (rows.some((row) => toNumber(row.quantity) <= 0)) {
      setClientError('تعداد/مقدار هر ردیف باید بزرگ‌تر از صفر باشد.');
      return;
    }
    if (rows.some((row) => row.unitPrice.trim() === '')) {
      setClientError('مبلغ واحد هر ردیف را وارد کنید.');
      return;
    }

    const formData = new FormData();
    formData.set('payload', JSON.stringify(buildPayload()));

    setSubmitting(true);
    try {
      const result = await saveQuotationAction(initialActionState, formData);
      setState(result);
    } catch {
      setClientError('ارتباط با سرور برقرار نشد. دوباره تلاش کنید.');
    } finally {
      setSubmitting(false);
    }
  };

  const validityDate = parseJalaliInput(issueDate);
  const validUntilLabel = validityDate
    ? formatJalali(addDays(validityDate, Number(validDays) || 0))
    : '—';

  const docLabel = DOC_TYPE_LABEL[docType];

  const buyerField = (
    field: keyof EditorBuyer,
    label: string,
    options?: { ltr?: boolean; span?: string; placeholder?: string },
  ) => (
    <div className={options?.span}>
      <label className="label" htmlFor={`buyer-${field}`}>
        {label}
      </label>
      <input
        id={`buyer-${field}`}
        className={`input${options?.ltr ? ' numeric' : ''}`}
        dir={options?.ltr ? 'ltr' : undefined}
        value={buyer[field]}
        placeholder={options?.placeholder}
        onChange={(event) => setBuyerField(field, event.target.value)}
      />
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">
            {existing
              ? `ویرایش ${docLabel} ${formatDocumentNumber(existing.number)}`
              : `صدور ${docLabel} جدید`}
          </h1>
          <p className="muted mt-1 text-xs">
            {existing
              ? 'با ذخیره، نسخهٔ فعلی در «نسخه‌های قبلی» نگه داشته می‌شود.'
              : nextNumberPreview
                ? `شمارهٔ سریال به‌صورت خودکار صادر می‌شود (شمارهٔ بعدی: ${formatDocumentNumber(nextNumberPreview)}).`
                : 'شمارهٔ سریال به‌صورت خودکار صادر می‌شود.'}{' '}
            مشتری و شرح کالاها خودکار در حافظه ذخیره می‌شوند.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={existing ? `/invoices/${existing.id}` : '/invoices'} className="btn btn-secondary">
            بازگشت
          </Link>
          <SubmitButton className="btn btn-primary" pending={submitting} pendingLabel="در حال ذخیره...">
            <Save className="h-4 w-4" />
            ذخیره {docLabel}
          </SubmitButton>
        </div>
      </div>

      {(clientError || state.message) && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            state.ok && !clientError ? 'alert-success' : 'alert-danger'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p>{clientError || state.message}</p>
            {state.errors && (
              <ul className="list-inside list-disc space-y-0.5">
                {Object.entries(state.errors).map(([field, messages]) => (
                  <li key={field}>{messages?.[0]}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="card card-pad grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <label className="label" htmlFor="docType">
            نوع سند
          </label>
          <select
            id="docType"
            className="select"
            value={docType}
            onChange={(event) => setDocType(event.target.value as DocType)}
          >
            <option value="PROFORMA">{DOC_TYPE_LABEL.PROFORMA}</option>
            <option value="INVOICE">{DOC_TYPE_LABEL.INVOICE}</option>
          </select>
        </div>

        <div>
          <label className="label" htmlFor="issueDate">
            تاریخ *
          </label>
          <input
            id="issueDate"
            className="input numeric"
            dir="ltr"
            value={toPersianDigits(issueDate)}
            onChange={(event) => setIssueDate(toEnglishDigits(event.target.value))}
            placeholder="۱۴۰۵/۰۹/۱۸"
            required
          />
        </div>

        <div>
          <span className="label">شرایط و نحوه فروش</span>
          <div className="flex h-[38px] items-center gap-3 text-xs">
            {(['CASH', 'CREDIT'] as SaleType[]).map((item) => (
              <label key={item} className="flex items-center gap-1">
                <input
                  type="radio"
                  name="saleType"
                  className="h-4 w-4"
                  checked={saleType === item}
                  onChange={() => setSaleType(item)}
                />
                {SALE_TYPE_LABEL[item]}
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="vatRate">
            مالیات و عوارض (٪)
          </label>
          <div className="flex items-center gap-2">
            <NumberField
              id="vatRate"
              className="input numeric"
              value={vatRate}
              onValueChange={setVatRate}
            />
            <label className="flex items-center gap-1 whitespace-nowrap text-xs">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={includeVat}
                onChange={(event) => setIncludeVat(event.target.checked)}
              />
              اعمال
            </label>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="status">
            وضعیت سند
          </label>
          <select
            id="status"
            className="select"
            value={status}
            onChange={(event) => setStatus(event.target.value as QuotationStatus)}
          >
            {(['DRAFT', 'SENT', 'APPROVED', 'CANCELLED'] as QuotationStatus[]).map((item) => (
              <option key={item} value={item}>
                {STATUS_LABEL[item]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label" htmlFor="letterheadType">
            سربرگ
          </label>
          <select
            id="letterheadType"
            className="select"
            value={letterheadType}
            onChange={(event) => setLetterheadType(event.target.value as LetterheadType)}
          >
            <option value="MAIN">سربرگ اصلی شرکت</option>
            <option value="MISC">سربرگ متفرقه</option>
          </select>
        </div>
      </div>

      <div className="card card-pad space-y-3">
        <h2 className="section-title">مشخصات خریدار</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label className="label" htmlFor="buyer-name">
              نام شخص حقیقی / حقوقی *
            </label>
            <AutocompleteInput
              id="buyer-name"
              value={buyer.name}
              onChange={(value) =>
                setBuyer((current) => ({
                  ...current,
                  name: value,
                  // با تغییر نام، اتصال به مشتری قبلی برداشته می‌شود (تطبیق نهایی در سرور با نام است)
                  customerId: current.customerId && nameKey(value) === nameKey(current.name) ? current.customerId : '',
                }))
              }
              options={customerOptions(buyer.name)}
              onPick={applyCustomer}
              placeholder="نام را تایپ کنید؛ مشتریان قبلی پیشنهاد می‌شوند"
              required
            />
            {buyer.customerId ? (
              <p className="field-hint">مشتری ثبت‌شده — تغییرات هنگام ذخیره در پروندهٔ مشتری هم اعمال می‌شود.</p>
            ) : buyer.name.trim() ? (
              <p className="field-hint">مشتری جدید — هنگام ذخیرهٔ سند خودکار ثبت می‌شود.</p>
            ) : null}
          </div>
          {buyerField('economicCode', 'کد اقتصادی', { ltr: true })}
          {buyerField('nationalId', 'شماره ثبت / شماره ملی', { ltr: true })}
          {buyerField('province', 'استان')}
          {buyerField('county', 'شهرستان')}
          {buyerField('city', 'شهر')}
          {buyerField('postalCode', 'کد پستی', { ltr: true })}
          {buyerField('address', 'نشانی', { span: 'sm:col-span-2' })}
          {buyerField('phone', 'شماره تلفن / نمابر', { ltr: true })}
          {buyerField('mobile', 'موبایل (اختیاری)', { ltr: true })}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="section-title">مشخصات کالا یا خدمات مورد معامله</h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setRows((current) => [...current, emptyRow()])}
          >
            <Plus className="h-3.5 w-3.5" />
            افزودن ردیف
          </button>
        </div>

        <div className="table-wrap max-h-[70vh] !rounded-none !border-0">
          <table className="data" style={{ minWidth: 1280 }}>
            <thead className="sticky top-0 z-10">
              <tr>
                <th style={{ width: 34 }}>ردیف</th>
                <th style={{ width: 230 }}>شرح کالا یا خدمات *</th>
                <th style={{ width: 62 }}>تعداد شاخه</th>
                <th style={{ width: 62 }}>طول شاخه (متر)</th>
                <th style={{ width: 82 }}>تعداد / مقدار *</th>
                <th style={{ width: 92 }}>واحد</th>
                <th style={{ width: 112 }}>مبلغ واحد ({currencyLabel}) *</th>
                <th style={{ width: 110 }}>مبلغ کل</th>
                <th style={{ width: 96 }}>مبلغ تخفیف</th>
                <th style={{ width: 110 }}>پس از تخفیف</th>
                <th style={{ width: 96 }}>مالیات و عوارض</th>
                <th style={{ width: 118 }}>جمع کل با مالیات</th>
                <th style={{ width: 84 }}>ترتیب / حذف</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const line = totals.lines[index];
                return (
                  <tr key={row.key}>
                    <td className="numeric text-center">{formatNumber(index + 1, 0)}</td>
                    <td>
                      <AutocompleteInput
                        className="input !py-1.5 text-xs"
                        value={row.productName}
                        onChange={(value) => updateRow(row.key, { productName: value })}
                        options={productOptions(row.productName)}
                        onPick={(memoryId) => applyMemory(row.key, memoryId)}
                        placeholder="مثلاً قوطی 40*40*2"
                        ariaLabel={`شرح کالای ردیف ${index + 1}`}
                        showOnEmpty
                        required
                      />
                    </td>
                    <td>
                      <NumberField
                        className="input numeric !py-1.5 text-xs"
                        value={row.branchCount}
                        onValueChange={(next) => updateRow(row.key, { branchCount: next })}
                        aria-label="تعداد شاخه"
                      />
                    </td>
                    <td>
                      <NumberField
                        className="input numeric !py-1.5 text-xs"
                        value={row.lengthMeters}
                        onValueChange={(next) => updateRow(row.key, { lengthMeters: next })}
                        aria-label="طول شاخه"
                      />
                    </td>
                    <td>
                      <NumberField
                        className="input numeric !py-1.5 text-xs"
                        value={row.quantity}
                        onValueChange={(next) => updateRow(row.key, { quantity: next })}
                        aria-label="تعداد یا مقدار"
                      />
                    </td>
                    <td>
                      <select
                        className="select !px-1.5 !py-1.5 text-xs"
                        value={row.unit}
                        onChange={(event) =>
                          updateRow(row.key, { unit: event.target.value as UnitType })
                        }
                        aria-label="واحد"
                      >
                        {UNITS.map((unit) => (
                          <option key={unit} value={unit}>
                            {UNIT_LABEL[unit]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <NumberField
                        className="input numeric !py-1.5 text-xs"
                        value={row.unitPrice}
                        placeholder="مبلغ واحد"
                        onValueChange={(next) => updateRow(row.key, { unitPrice: next })}
                        aria-label="مبلغ واحد"
                      />
                    </td>
                    <td className="numeric">{formatNumber(line?.lineTotal ?? 0, 0)}</td>
                    <td>
                      <NumberField
                        className="input numeric !py-1.5 text-xs"
                        value={row.lineDiscount}
                        placeholder="۰"
                        allowDecimal={false}
                        onValueChange={(next) => updateRow(row.key, { lineDiscount: next })}
                        aria-label="مبلغ تخفیف"
                      />
                    </td>
                    <td className="numeric">{formatNumber(line?.afterDiscount ?? 0, 0)}</td>
                    <td className="numeric">{formatNumber(line?.lineVat ?? 0, 0)}</td>
                    <td className="numeric font-semibold">
                      {formatNumber(line?.lineGrandTotal ?? 0, 0)}
                    </td>
                    <td className="!px-1">
                      <div className="flex flex-nowrap items-center justify-center gap-0">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm !px-1"
                          onClick={() => moveRow(index, -1)}
                          disabled={index === 0}
                          aria-label="انتقال ردیف به بالا"
                          title="بالا"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm !px-1"
                          onClick={() => moveRow(index, 1)}
                          disabled={index === rows.length - 1}
                          aria-label="انتقال ردیف به پایین"
                          title="پایین"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm !px-1 text-danger"
                          onClick={() =>
                            setRows((current) =>
                              current.length === 1
                                ? current
                                : current.filter((item) => item.key !== row.key),
                            )
                          }
                          disabled={rows.length === 1}
                          aria-label="حذف ردیف"
                          title="حذف"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td colSpan={7} className="text-left">
                  جمع کل
                </td>
                <td className="numeric">{formatNumber(totals.itemsSubtotal, 0)}</td>
                <td className="numeric">{formatNumber(totals.itemsDiscount, 0)}</td>
                <td className="numeric">{formatNumber(totals.netSubtotal, 0)}</td>
                <td className="numeric">{formatNumber(totals.vatAmount, 0)}</td>
                <td className="numeric">
                  {formatNumber(totals.itemsSubtotal - totals.itemsDiscount + totals.vatAmount, 0)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card card-pad space-y-3 lg:col-span-2">
          <h2 className="section-title">توضیحات و شرایط</h2>
          <div>
            <label className="label" htmlFor="notes">
              توضیحات (چاپ در پایین سند)
            </label>
            <textarea
              id="notes"
              className="textarea"
              rows={7}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
            {defaults.notes && notes !== defaults.notes ? (
              <button
                type="button"
                className="mt-1 text-[11px] text-accent-600 hover:underline"
                onClick={() => setNotes(defaults.notes ?? '')}
              >
                بازگرداندن متن پیش‌فرض تنظیمات
              </button>
            ) : null}
          </div>

          <details className="rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-xs font-semibold">
              موارد اختیاری (خارج از فرم رسمی)
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="validDays">
                  مدت اعتبار (روز)
                </label>
                <NumberField
                  id="validDays"
                  className="input numeric"
                  allowDecimal={false}
                  value={validDays}
                  onValueChange={setValidDays}
                />
                <p className="field-hint">اعتبار تا: {validUntilLabel}</p>
              </div>
              <div>
                <label className="label" htmlFor="currency">
                  واحد پول
                </label>
                <select
                  id="currency"
                  className="select"
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value as 'TOMAN' | 'RIAL')}
                >
                  <option value="RIAL">ریال</option>
                  <option value="TOMAN">تومان</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="transportCost">
                  هزینه حمل (به جمع کل افزوده می‌شود)
                </label>
                <NumberField
                  id="transportCost"
                  className="input numeric"
                  value={transportCost}
                  onValueChange={setTransportCost}
                />
              </div>
              <div>
                <label className="label" htmlFor="discountAmount">
                  تخفیف کلی سند (ترجیحاً از تخفیف ردیفی استفاده کنید)
                </label>
                <NumberField
                  id="discountAmount"
                  className="input numeric"
                  value={discountAmount}
                  onValueChange={setDiscountAmount}
                />
              </div>
              <div>
                <label className="label" htmlFor="paymentTerms">
                  شرایط پرداخت
                </label>
                <textarea
                  id="paymentTerms"
                  className="textarea"
                  rows={2}
                  value={paymentTerms}
                  onChange={(event) => setPaymentTerms(event.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="deliveryTerms">
                  شرایط تحویل
                </label>
                <textarea
                  id="deliveryTerms"
                  className="textarea"
                  rows={2}
                  value={deliveryTerms}
                  onChange={(event) => setDeliveryTerms(event.target.value)}
                />
              </div>
            </div>
          </details>
        </div>

        <div className="card card-pad space-y-3 lg:sticky lg:top-4 lg:self-start">
          <h2 className="section-title">خلاصه مالی</h2>
          <div className="flex items-center justify-between text-xs">
            <span className="muted">جمع مبلغ کل</span>
            <span className="numeric font-semibold">{formatCurrency(totals.itemsSubtotal, currency)}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="muted">جمع تخفیف</span>
            <span className="numeric font-semibold text-danger">
              {formatCurrency(totals.itemsDiscount, currency)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="muted">
              جمع مالیات و عوارض {includeVat ? `(${formatNumber(vatRate, 2)}٪)` : '— اعمال نشده'}
            </span>
            <span className="numeric font-semibold">{formatCurrency(totals.vatAmount, currency)}</span>
          </div>
          {totals.transport > 0 && (
            <div className="flex items-center justify-between text-xs">
              <span className="muted">هزینه حمل</span>
              <span className="numeric font-semibold">{formatCurrency(totals.transport, currency)}</span>
            </div>
          )}
          {totals.discount > 0 && (
            <div className="flex items-center justify-between text-xs">
              <span className="muted">تخفیف کلی</span>
              <span className="numeric font-semibold text-danger">
                {formatCurrency(totals.discount, currency)}
              </span>
            </div>
          )}

          <div className="rounded-lg bg-surface-2 p-3">
            <div className="flex items-center justify-between text-sm font-extrabold">
              <span>جمع کل</span>
              <span className="numeric">{formatCurrency(totals.grandTotal, currency)}</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-steel-600">
              {amountInWords(totals.grandTotal, currency)}
            </p>
          </div>

          <SubmitButton
            className="btn btn-primary w-full"
            pending={submitting}
            pendingLabel="در حال ذخیره..."
          >
            <Save className="h-4 w-4" />
            ذخیره {docLabel}
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
