'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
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
import { nameKey } from '@/lib/normalize';
import { calcDocument, goodsWeightKg, type ContractingInput } from '@/lib/doc-calc';
import { DOC_TYPE_KEYS, DOC_TYPE_SPECS, docSpec, type DocTypeKey, type LineKindKey } from '@/lib/doc-types';
import {
  BankAccountSelect,
  ContractingEditor,
  EMPTY_SIDE_ROWS,
  PaymentsCard,
  SideRowsCard,
  contractingFromInput,
  contractingToInput,
  newPaymentRow,
  type ContractingState,
  type EditorBankAccount,
  type PaymentRowState,
  type SideRowsState,
} from '@/components/editor/doc-extras';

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
  bankAccountId: string | null;
  payments: { paidAt: string; amount: string; note: string }[];
  contracting: ContractingInput | null;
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
    lineKind: LineKindKey;
    productCode: string;
    shipDate: string;
    remark: string;
  }[];
}

interface Props {
  customers: EditorCustomer[];
  productMemory: EditorProductMemory[];
  nextNumberPreview?: string;
  /** پیش‌نمایش شمارهٔ بعدی هر نوع سند */
  numberPreviews?: Partial<Record<DocTypeKey, string>>;
  /** نوع سند پیش‌فرض برای سند جدید (از ?type=) */
  initialDocType?: DocTypeKey;
  bankAccounts?: EditorBankAccount[];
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
  productCode: string;
  shipDate: string;
  remark: string;
}

const SIDE_LABEL: Record<Exclude<LineKindKey, 'GOODS'>, string> = {
  FREIGHT: 'کرایه بار',
  WEIGHBRIDGE: 'باسکول',
  LOADING: 'بارگیری',
};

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
    productCode: '',
    shipDate: '',
    remark: '',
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

export function InvoiceEditor({
  customers,
  productMemory,
  nextNumberPreview,
  numberPreviews,
  initialDocType,
  bankAccounts = [],
  defaults,
  existing,
}: Props) {
  const router = useRouter();

  const [buyer, setBuyer] = useState<EditorBuyer>(existing?.buyer ?? EMPTY_BUYER);
  const [docType, setDocTypeState] = useState<DocType>(existing?.docType ?? initialDocType ?? 'PROFORMA');
  const spec = docSpec(docType);
  const [saleType, setSaleType] = useState<SaleType>(existing?.saleType ?? 'CASH');
  const [issueDate, setIssueDate] = useState(
    existing?.issueDateLabel ?? formatJalali(new Date()),
  );
  const [validDays, setValidDays] = useState(String(existing?.validDays ?? defaults.validDays));
  const [status, setStatus] = useState<QuotationStatus>(existing?.status ?? 'DRAFT');
  const [currency, setCurrency] = useState<'TOMAN' | 'RIAL'>(
    existing?.currency ?? defaults.currency,
  );
  const [includeVat, setIncludeVat] = useState(
    existing?.includeVat ?? (initialDocType ? DOC_TYPE_SPECS[initialDocType].defaultIncludeVat : defaults.includeVat),
  );
  // ردیف‌های جانبی، واریزی‌ها، حساب بانکی و جدول پیمانکاری
  const [sideRows, setSideRows] = useState<SideRowsState>(() => {
    const out = { ...EMPTY_SIDE_ROWS };
    for (const item of existing?.items ?? []) {
      if (item.lineKind === 'FREIGHT') out.freight = String(toNumber(item.quantity) * toNumber(item.unitPrice));
      if (item.lineKind === 'WEIGHBRIDGE') out.weighbridge = String(toNumber(item.quantity) * toNumber(item.unitPrice));
      if (item.lineKind === 'LOADING') {
        out.loadingRate = item.unitPrice;
        out.loadingKg = item.quantity;
      }
    }
    return out;
  });
  const [payments, setPayments] = useState<PaymentRowState[]>(
    () => existing?.payments.map((p) => newPaymentRow(p)) ?? [],
  );
  const defaultBankId = bankAccounts.find((a) => a.isDefault)?.id ?? bankAccounts[0]?.id ?? '';
  const [bankAccountId, setBankAccountId] = useState<string>(
    existing ? (existing.bankAccountId ?? '') : spec.bankDefault ? defaultBankId : '',
  );
  const [contracting, setContracting] = useState<ContractingState>(() => contractingFromInput(existing?.contracting));
  const setDocType = (next: DocType) => {
    setDocTypeState(next);
    // مالیات پیش‌فرض هر قالب: رسمی و خدمات ۱۰٪، صورت حساب غیررسمی و فرم‌ها بدون مالیات
    const nextSpec = docSpec(next);
    if (nextSpec.bankDefault && !bankAccountId) setBankAccountId(defaultBankId);
    if (nextSpec.vatMode === 'none') setIncludeVat(false);
    else if (!existing) setIncludeVat(nextSpec.defaultIncludeVat);
  };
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
      ? existing.items.filter((item) => (item.lineKind ?? 'GOODS') === 'GOODS').map((item) => ({
          key: newKey(),
          productName: item.productName,
          unit: item.unit,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineDiscount: item.lineDiscount === '0' ? '' : item.lineDiscount,
          branchCount: item.branchCount,
          lengthMeters: item.lengthMeters,
          weightKg: item.weightKg,
          productCode: item.productCode ?? '',
          shipDate: item.shipDate ?? '',
          remark: item.remark ?? '',
        }))
      : [emptyRow()],
  );

  const [state, setState] = useState(initialActionState);
  const [submitting, setSubmitting] = useState(false);
  const [clientError, setClientError] = useState('');

  const currencyLabel = currency === 'RIAL' ? 'ریال' : 'تومان';

  const autoLoadingKg = useMemo(
    () => goodsWeightKg(rows.map((row) => ({ quantity: toNumber(row.quantity), unit: row.unit }))),
    [rows],
  );

  /** ردیف‌های جانبی صورت حساب غیررسمی به شکل ردیف‌های سند (فقط آن‌هایی که مبلغ دارند) */
  const sideItems = useMemo(() => {
    if (!spec.sideRows) return [] as { kind: Exclude<LineKindKey, 'GOODS'>; quantity: number; unitPrice: number; unit: UnitType }[];
    const out: { kind: Exclude<LineKindKey, 'GOODS'>; quantity: number; unitPrice: number; unit: UnitType }[] = [];
    if (toNumber(sideRows.freight) > 0) out.push({ kind: 'FREIGHT', quantity: 1, unitPrice: toNumber(sideRows.freight), unit: 'SERVICE' });
    if (toNumber(sideRows.weighbridge) > 0)
      out.push({ kind: 'WEIGHBRIDGE', quantity: 1, unitPrice: toNumber(sideRows.weighbridge), unit: 'SERVICE' });
    const kg = sideRows.loadingKg.trim() ? toNumber(sideRows.loadingKg) : autoLoadingKg;
    if (toNumber(sideRows.loadingRate) > 0 && kg > 0)
      out.push({ kind: 'LOADING', quantity: kg, unitPrice: toNumber(sideRows.loadingRate), unit: 'KILOGRAM' });
    return out;
  }, [spec.sideRows, sideRows, autoLoadingKg]);

  const totals = useMemo(() => {
    const calc = calcDocument({
      items: [
        ...rows.map((row) => ({
          quantity: toNumber(row.quantity),
          unitPrice: spec.priced ? toNumber(row.unitPrice) : 0,
          lineDiscount: spec.hasDiscount ? toNumber(row.lineDiscount) : 0,
        })),
        ...sideItems.map((item) => ({ quantity: item.quantity, unitPrice: item.unitPrice })),
      ],
      vat: { mode: spec.vatMode, include: spec.vatMode !== 'none' && includeVat, rate: toNumber(vatRate) },
      transportCost: toNumber(transportCost),
      discountAmount: toNumber(discountAmount),
      payments: spec.payments ? payments.map((p) => ({ amount: toNumber(p.amount) })) : [],
    });
    return { ...calc, transport: calc.transportCost, discount: calc.discountAmount };
  }, [rows, sideItems, spec, includeVat, vatRate, transportCost, discountAmount, payments]);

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

  // ---------------------------------------------------- نمایش و صفحه‌کلید
  const [showMoreDoc, setShowMoreDoc] = useState(false);
  const [showMoreBuyer, setShowMoreBuyer] = useState(
    () =>
      Boolean(existing?.buyer) &&
      Boolean(
        existing?.buyer.county || existing?.buyer.postalCode || existing?.buyer.mobile ||
          (existing?.buyer.province && existing.buyer.province !== EMPTY_BUYER.province),
      ),
  );
  const [showExtraCols, setShowExtraCols] = useState(
    () =>
      Boolean(existing) &&
      rows.some((row) => toNumber(row.branchCount) > 0 || toNumber(row.lengthMeters) > 0),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const pendingFocus = useRef<{ row: number; col: string } | null>(null);

  const focusCell = (row: number, col: string) => {
    const body = tbodyRef.current;
    if (!body) return false;
    const el =
      body.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`) ??
      body.querySelector<HTMLElement>(`[data-row="${row}"][data-col="product"]`);
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
    return true;
  };

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    focusCell(target.row, target.col);
  }, [rows]);

  const addRowAfter = (index: number) => {
    setRows((current) => {
      const next = [...current];
      next.splice(index + 1, 0, emptyRow());
      return next;
    });
    pendingFocus.current = { row: index + 1, col: 'product' };
  };

  const removeRow = (index: number) => {
    if (rows.length <= 1) return;
    setRows((current) => (current.length <= 1 ? current : current.filter((_, i) => i !== index)));
    pendingFocus.current = { row: Math.max(0, Math.min(index, rows.length - 2)), col: 'product' };
  };

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, index: number) => {
    // کلیدی که فهرست پیشنهاد مصرف کرده، اینجا دوباره اجرا نمی‌شود.
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    const col = target.dataset.col ?? 'product';
    const mod = event.ctrlKey || event.metaKey;

    if (event.key === 'Enter' && !mod && !event.altKey && target.tagName !== 'BUTTON') {
      event.preventDefault();
      if (event.shiftKey) {
        if (index > 0) focusCell(index - 1, col);
        return;
      }
      if (index >= rows.length - 1) addRowAfter(index);
      else focusCell(index + 1, col);
      return;
    }
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const delta = event.key === 'ArrowUp' ? -1 : 1;
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= rows.length) return;
      moveRow(index, delta);
      pendingFocus.current = { row: targetIndex, col };
      return;
    }
    if (mod && event.shiftKey && event.key === 'Backspace') {
      event.preventDefault();
      removeRow(index);
    }
  };

  const handleFormKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && (event.key === 's' || event.key === 'S' || event.key === 'س' || event.code === 'KeyS')) {
      event.preventDefault();
      if (!submitting) formRef.current?.requestSubmit();
      return;
    }
    if (mod && event.key === 'Enter') {
      event.preventDefault();
      if (!submitting) formRef.current?.requestSubmit();
      return;
    }
    // Enter در کادرهای بیرون از جدول نباید فرم نیمه‌کاره را ذخیره کند.
    if (event.key === 'Enter' && !event.defaultPrevented) {
      const target = event.target as HTMLElement;
      if (target.tagName === 'INPUT' && !tbodyRef.current?.contains(target)) event.preventDefault();
    }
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
    bankAccountId: spec.showsBank ? bankAccountId || undefined : undefined,
    payments: spec.payments
      ? payments
          .filter((p) => toNumber(p.amount) > 0)
          .map((p) => ({ paidAt: p.paidAt, amount: toNumber(p.amount), note: p.note }))
      : [],
    contracting: spec.contracting ? contractingToInput(contracting) : undefined,
    items: spec.contracting
      ? []
      : [
          ...rows.map((row, index) => ({
            rowIndex: index + 1,
            productName: row.productName,
            unit: row.unit,
            quantity: toNumber(row.quantity),
            unitPrice: spec.priced ? toNumber(row.unitPrice) : 0,
            lineDiscount: spec.hasDiscount ? toNumber(row.lineDiscount) : 0,
            branchCount: toNumber(row.branchCount) || undefined,
            lengthMeters: toNumber(row.lengthMeters) || undefined,
            weightKg: toNumber(row.weightKg),
            lineKind: 'GOODS',
            productCode: row.productCode,
            shipDate: row.shipDate,
            remark: row.remark,
          })),
          ...sideItems.map((item, i) => ({
            rowIndex: rows.length + i + 1,
            productName: SIDE_LABEL[item.kind],
            unit: item.unit,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineDiscount: 0,
            weightKg: 0,
            lineKind: item.kind,
          })),
        ],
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
    if (spec.contracting) {
      const input = contractingToInput(contracting);
      if (!input.sections.some((section) => section.rows.length > 0)) {
        setClientError('حداقل یک ردیف با شرح در جدول صورت وضعیت وارد کنید.');
        return;
      }
    } else {
      if (rows.length === 0 || rows.some((row) => !row.productName.trim())) {
        setClientError('هر ردیف باید شرح کالا یا خدمات داشته باشد.');
        return;
      }
      if (rows.some((row) => toNumber(row.quantity) <= 0)) {
        setClientError('تعداد/مقدار هر ردیف باید بزرگ‌تر از صفر باشد.');
        return;
      }
      if (spec.priced && rows.some((row) => row.unitPrice.trim() === '')) {
        setClientError('مبلغ واحد هر ردیف را وارد کنید.');
        return;
      }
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

  const moreDocCount = [
    status !== 'DRAFT',
    letterheadType !== 'MAIN',
    toNumber(transportCost) > 0,
    toNumber(discountAmount) > 0,
    currency !== defaults.currency,
  ].filter(Boolean).length;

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

  const cellClass = 'input-cell numeric text-left';
  const hasCode = spec.columns.includes('productCode');
  const hasShipDate = spec.columns.includes('shipDate');
  const hasRemark = spec.columns.includes('remark');
  const lineVat = spec.vatMode === 'line';
  const colCount =
    5 +
    (hasCode ? 1 : 0) +
    (hasShipDate ? 1 : 0) +
    (hasRemark ? 1 : 0) +
    (spec.priced ? 2 : 0) +
    (spec.hasDiscount ? 1 : 0) +
    (lineVat ? 1 : 0) +
    (showExtraCols ? 2 + (spec.hasDiscount ? 1 : 0) + (lineVat ? 1 : 0) : 0);

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      onKeyDown={handleFormKeyDown}
      className="space-y-6 pb-2"
    >
      {/* ------------------------------------------------------------ سرصفحه */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="eyebrow mb-1.5">
            {existing ? 'ویرایش سند' : 'سند جدید'}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[1.45rem] font-bold leading-tight">
              {existing ? (
                <>
                  {docLabel}{' '}
                  <span className="numeric">{formatDocumentNumber(existing.number)}</span>
                </>
              ) : (
                `صدور ${docLabel}`
              )}
            </h1>
            {!existing && (numberPreviews?.[docType as DocTypeKey] ?? nextNumberPreview) ? (
              <span className="badge badge-gray numeric">
                شمارهٔ بعدی {formatDocumentNumber(numberPreviews?.[docType as DocTypeKey] ?? nextNumberPreview ?? '')}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-[0.82rem] text-steel-500">
            {existing
              ? 'با ذخیره، نسخهٔ فعلی در «نسخه‌های قبلی» نگه داشته می‌شود.'
              : 'شمارهٔ سریال خودکار صادر می‌شود؛ مشتری و شرح کالاها در حافظه می‌مانند.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={existing ? `/invoices/${existing.id}` : '/invoices'}
            className="btn btn-ghost"
          >
            انصراف
          </Link>
          <SubmitButton className="btn btn-primary" pending={submitting} pendingLabel="در حال ذخیره...">
            <Save className="h-4 w-4" />
            ذخیره
            <kbd className="!border-white/20 !bg-white/10 !text-white/70">Ctrl S</kbd>
          </SubmitButton>
        </div>
      </header>

      {(clientError || state.message) && (
        <div className={`alert ${state.ok && !clientError ? 'alert-success' : 'alert-danger'}`} role="alert">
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

      {/* ------------------------------------------------------------ مشخصات سند */}
      <section className="card">
        <div className="card-pad grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto]">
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
              {DOC_TYPE_KEYS.map((item) => (
                <option key={item} value={item}>
                  {DOC_TYPE_SPECS[item].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="issueDate">
              تاریخ صدور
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

          <div className={spec.saleTypeRow ? undefined : 'hidden'}>
            <span className="label">شرایط و نحوه فروش</span>
            <div className="segmented" role="radiogroup" aria-label="شرایط و نحوه فروش">
              {(['CASH', 'CREDIT'] as SaleType[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={saleType === item}
                  aria-pressed={saleType === item}
                  onClick={() => setSaleType(item)}
                >
                  {SALE_TYPE_LABEL[item]}
                </button>
              ))}
            </div>
          </div>

          <div className={spec.vatMode === 'none' ? 'hidden' : undefined}>
            <label className="label" htmlFor="vatRate">
              {spec.vatMode === 'document' ? 'ارزش افزوده (یک‌جا روی جمع کل)' : 'مالیات و عوارض'}
            </label>
            <div className="flex items-center gap-3">
              <div className="relative flex-1">
                <NumberField
                  id="vatRate"
                  className="input numeric !pl-8"
                  value={vatRate}
                  onValueChange={setVatRate}
                  disabled={!includeVat}
                />
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs text-steel-400">
                  ٪
                </span>
              </div>
              <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-[0.8rem] text-steel-600">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={includeVat}
                  onChange={(event) => setIncludeVat(event.target.checked)}
                />
                اعمال شود
              </label>
            </div>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              className="btn btn-ghost"
              aria-expanded={showMoreDoc}
              aria-controls="doc-more"
              onClick={() => setShowMoreDoc((current) => !current)}
            >
              <SlidersHorizontal className="h-4 w-4" />
              بیشتر
              {moreDocCount > 0 && (
                <span className="numeric flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-100 px-1 text-[10px] text-accent-700">
                  {formatNumber(moreDocCount, 0)}
                </span>
              )}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showMoreDoc ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {showMoreDoc && (
          <div id="doc-more" className="border-t border-line bg-surface/60 px-7 py-6">
            <p className="eyebrow mb-4">گزینه‌های کم‌کاربرد — بیشتر آن‌ها در برگهٔ رسمی چاپ نمی‌شوند</p>
            <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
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
                <p className="field-hint">اعتبار تا: <span className="numeric">{validUntilLabel}</span></p>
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
                  هزینه حمل ({currencyLabel})
                </label>
                <NumberField
                  id="transportCost"
                  className="input numeric"
                  grouped
                  value={transportCost}
                  onValueChange={setTransportCost}
                />
                <p className="field-hint">به جمع کل افزوده می‌شود.</p>
              </div>
              <div>
                <label className="label" htmlFor="discountAmount">
                  تخفیف کلی سند ({currencyLabel})
                </label>
                <NumberField
                  id="discountAmount"
                  className="input numeric"
                  grouped
                  value={discountAmount}
                  onValueChange={setDiscountAmount}
                />
                <p className="field-hint">ترجیحاً از تخفیف ردیفی استفاده کنید.</p>
              </div>
              <div className="sm:col-span-2 lg:col-span-1">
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
              <div className="sm:col-span-2 lg:col-span-1">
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
          </div>
        )}
      </section>

      {/* ------------------------------------------------------------ خریدار */}
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="section-title">خریدار</h2>
            <p className="card-desc">
              {buyer.customerId
                ? 'مشتری ثبت‌شده — تغییرات هنگام ذخیره در پروندهٔ مشتری هم اعمال می‌شود.'
                : buyer.name.trim()
                  ? 'مشتری جدید — هنگام ذخیرهٔ سند خودکار ثبت می‌شود.'
                  : 'نام را تایپ کنید؛ مشتریان قبلی پیشنهاد می‌شوند.'}
            </p>
          </div>
          {buyer.customerId ? <span className="badge badge-green">مشتری ثبت‌شده</span> : null}
        </div>
        <div className="card-pad grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="buyer-name">
              نام شخص حقیقی / حقوقی <span className="text-danger">*</span>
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
              placeholder="مثلاً شرکت نمونه"
              required
            />
          </div>
          {buyerField('economicCode', 'کد اقتصادی', { ltr: true })}
          {buyerField('nationalId', 'شماره ثبت / شماره ملی', { ltr: true })}
          {buyerField('phone', 'تلفن / نمابر', { ltr: true })}
          {buyerField('city', 'شهر')}
          {buyerField('address', 'نشانی', { span: 'sm:col-span-2' })}

          <div className="sm:col-span-2 lg:col-span-4">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-[0.8rem] font-semibold text-steel-600 hover:text-ink-900"
              aria-expanded={showMoreBuyer}
              onClick={() => setShowMoreBuyer((current) => !current)}
            >
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showMoreBuyer ? 'rotate-180' : ''}`} />
              {showMoreBuyer ? 'بستن جزئیات نشانی' : 'استان، شهرستان، کد پستی و موبایل'}
            </button>
          </div>
          {showMoreBuyer && (
            <>
              {buyerField('province', 'استان')}
              {buyerField('county', 'شهرستان')}
              {buyerField('postalCode', 'کد پستی', { ltr: true })}
              {buyerField('mobile', 'موبایل (اختیاری)', { ltr: true })}
            </>
          )}
        </div>
      </section>

      {/* ------------------------------------------------------------ اقلام */}
      {spec.contracting && (
        <ContractingEditor value={contracting} onChange={setContracting} currencyLabel={currencyLabel} />
      )}
      {!spec.contracting && (
      <section className="card overflow-hidden">
        <div className="card-head flex-wrap">
          <div>
            <h2 className="section-title">کالا یا خدمات</h2>
            <p className="card-desc hidden md:block">
              <kbd>Enter</kbd> ردیف بعد / ردیف جدید · <kbd>Shift Enter</kbd> ردیف قبل ·{' '}
              <kbd>Alt ↑↓</kbd> جابه‌جایی · <kbd>Ctrl Shift ⌫</kbd> حذف ردیف
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-[0.78rem] text-steel-600">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={showExtraCols}
                onChange={(event) => setShowExtraCols(event.target.checked)}
              />
              ستون‌های بیشتر
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="data data-compact" style={{ minWidth: showExtraCols ? 1240 : 940 }}>
            <thead>
              <tr>
                <th style={{ width: 44 }} className="!text-center">#</th>
                {hasCode && <th style={{ width: 100 }}>کد کالا</th>}
                {hasShipDate && <th style={{ width: 120 }}>تاریخ ارسال</th>}
                <th>{spec.priced ? 'شرح کالا یا خدمات' : 'شرح درخواست'}</th>
                {showExtraCols && <th style={{ width: 80 }}>تعداد شاخه</th>}
                {showExtraCols && <th style={{ width: 80 }}>طول (متر)</th>}
                <th style={{ width: 110 }}>مقدار</th>
                <th style={{ width: 104 }}>واحد</th>
                {hasRemark && <th style={{ width: 220 }}>توضیحات</th>}
                {spec.priced && <th style={{ width: 140 }}>مبلغ واحد</th>}
                {spec.hasDiscount && <th style={{ width: 120 }}>تخفیف</th>}
                {spec.priced && <th style={{ width: 130 }} className="!text-left">مبلغ کل</th>}
                {showExtraCols && spec.hasDiscount && <th style={{ width: 130 }} className="!text-left">پس از تخفیف</th>}
                {showExtraCols && lineVat && <th style={{ width: 110 }} className="!text-left">مالیات</th>}
                {lineVat && <th style={{ width: 140 }} className="!text-left">جمع با مالیات</th>}
                <th style={{ width: 92 }} aria-label="عملیات ردیف" />
              </tr>
            </thead>
            <tbody ref={tbodyRef}>
              {rows.map((row, index) => {
                const line = totals.lines[index];
                return (
                  <tr key={row.key} className="group" onKeyDown={(event) => handleRowKeyDown(event, index)}>
                    <td className="numeric text-center text-xs text-steel-400">{formatNumber(index + 1, 0)}</td>
                    {hasCode && (
                      <td>
                        <input
                          className="input-cell numeric"
                          dir="ltr"
                          value={row.productCode}
                          onChange={(event) => updateRow(row.key, { productCode: event.target.value })}
                          aria-label="کد کالا"
                          data-row={index}
                          data-col="code"
                        />
                      </td>
                    )}
                    {hasShipDate && (
                      <td>
                        <input
                          className="input-cell numeric"
                          dir="ltr"
                          value={toPersianDigits(row.shipDate)}
                          placeholder="۱۴۰۵/۱۰/۰۹"
                          onChange={(event) => updateRow(row.key, { shipDate: toEnglishDigits(event.target.value) })}
                          aria-label="تاریخ ارسال"
                          data-row={index}
                          data-col="shipDate"
                        />
                      </td>
                    )}
                    <td className="min-w-[220px]">
                      <AutocompleteInput
                        className="input-cell font-medium"
                        value={row.productName}
                        onChange={(value) => updateRow(row.key, { productName: value })}
                        options={productOptions(row.productName)}
                        onPick={(memoryId) => applyMemory(row.key, memoryId)}
                        placeholder="مثلاً قوطی 40*40*2"
                        ariaLabel={`شرح کالای ردیف ${index + 1}`}
                        dataRow={index}
                        dataCol="product"
                        showOnEmpty
                        required
                      />
                    </td>
                    {showExtraCols && (
                      <td>
                        <NumberField
                          className={cellClass}
                          value={row.branchCount}
                          onValueChange={(next) => updateRow(row.key, { branchCount: next })}
                          aria-label="تعداد شاخه"
                          data-row={index}
                          data-col="branch"
                        />
                      </td>
                    )}
                    {showExtraCols && (
                      <td>
                        <NumberField
                          className={cellClass}
                          value={row.lengthMeters}
                          onValueChange={(next) => updateRow(row.key, { lengthMeters: next })}
                          aria-label="طول شاخه"
                          data-row={index}
                          data-col="length"
                        />
                      </td>
                    )}
                    <td>
                      <NumberField
                        className={cellClass}
                        grouped
                        value={row.quantity}
                        placeholder="۰"
                        onValueChange={(next) => updateRow(row.key, { quantity: next })}
                        aria-label="تعداد یا مقدار"
                        data-row={index}
                        data-col="quantity"
                      />
                    </td>
                    <td>
                      <select
                        className="input-cell !px-2"
                        value={row.unit}
                        onChange={(event) =>
                          updateRow(row.key, { unit: event.target.value as UnitType })
                        }
                        aria-label="واحد"
                        data-row={index}
                        data-col="unit"
                      >
                        {UNITS.map((unit) => (
                          <option key={unit} value={unit}>
                            {UNIT_LABEL[unit]}
                          </option>
                        ))}
                      </select>
                    </td>
                    {hasRemark && (
                      <td>
                        <input
                          className="input-cell"
                          value={row.remark}
                          onChange={(event) => updateRow(row.key, { remark: event.target.value })}
                          aria-label="توضیحات ردیف"
                          data-row={index}
                          data-col="remark"
                        />
                      </td>
                    )}
                    {spec.priced && (
                      <td>
                        <NumberField
                          className={cellClass}
                          grouped
                          value={row.unitPrice}
                          placeholder="۰"
                          onValueChange={(next) => updateRow(row.key, { unitPrice: next })}
                          aria-label="مبلغ واحد"
                          data-row={index}
                          data-col="unitPrice"
                        />
                      </td>
                    )}
                    {spec.hasDiscount && (
                      <td>
                        <NumberField
                          className={cellClass}
                          grouped
                          value={row.lineDiscount}
                          placeholder="—"
                          allowDecimal={false}
                          onValueChange={(next) => updateRow(row.key, { lineDiscount: next })}
                          aria-label="مبلغ تخفیف"
                          data-row={index}
                          data-col="discount"
                        />
                      </td>
                    )}
                    {spec.priced && (
                      <td className="numeric !pl-4 text-left text-steel-600">
                        {formatNumber(line?.lineTotal ?? 0, 0)}
                      </td>
                    )}
                    {showExtraCols && spec.hasDiscount && (
                      <td className="numeric !pl-4 text-left text-steel-600">
                        {formatNumber(line?.afterDiscount ?? 0, 0)}
                      </td>
                    )}
                    {showExtraCols && lineVat && (
                      <td className="numeric !pl-4 text-left text-steel-600">
                        {formatNumber(line?.lineVat ?? 0, 0)}
                      </td>
                    )}
                    {lineVat && (
                      <td className="numeric !pl-4 text-left font-semibold">
                        {formatNumber(line?.lineGrandTotal ?? 0, 0)}
                      </td>
                    )}
                    <td className="!px-1">
                      <div className="flex flex-nowrap items-center justify-center gap-0.5 opacity-40 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => moveRow(index, -1)}
                          disabled={index === 0}
                          aria-label="انتقال ردیف به بالا"
                          title="بالا (Alt ↑)"
                          tabIndex={-1}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => moveRow(index, 1)}
                          disabled={index === rows.length - 1}
                          aria-label="انتقال ردیف به پایین"
                          title="پایین (Alt ↓)"
                          tabIndex={-1}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon hover:!text-danger"
                          onClick={() => removeRow(index)}
                          disabled={rows.length === 1}
                          aria-label="حذف ردیف"
                          title="حذف (Ctrl Shift ⌫)"
                          tabIndex={-1}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              <tr className="hover:!bg-transparent">
                <td colSpan={colCount} className="!p-2">
                  <button
                    type="button"
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong py-2.5 text-[0.8rem] font-semibold text-steel-600 transition-colors hover:border-ink-700 hover:bg-surface hover:text-ink-900"
                    onClick={() => addRowAfter(rows.length - 1)}
                  >
                    <Plus className="h-4 w-4" />
                    افزودن ردیف
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      )}

      {spec.sideRows && (
        <SideRowsCard value={sideRows} onChange={setSideRows} autoKg={autoLoadingKg} currencyLabel={currencyLabel} />
      )}
      {spec.payments && (
        <PaymentsCard rows={payments} onChange={setPayments} total={totals.grandTotal} currencyLabel={currencyLabel} />
      )}
      {spec.showsBank && (
        <section className="card card-pad">
          <BankAccountSelect
            accounts={bankAccounts}
            value={bankAccountId}
            onChange={setBankAccountId}
            allowNone={!spec.bankDefault}
          />
        </section>
      )}

      {/* ------------------------------------------------------------ توضیحات */}
      <section className={`card card-pad${spec.showsTerms ? '' : ' hidden'}`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <label className="section-title" htmlFor="notes">
            توضیحات
          </label>
          {defaults.notes && notes !== defaults.notes ? (
            <button
              type="button"
              className="text-[0.76rem] font-semibold text-accent-600 hover:underline"
              onClick={() => setNotes(defaults.notes ?? '')}
            >
              بازگرداندن متن پیش‌فرض
            </button>
          ) : (
            <span className="eyebrow">در پایین برگهٔ رسمی چاپ می‌شود</span>
          )}
        </div>
        <textarea
          id="notes"
          className="textarea"
          rows={5}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </section>

      {/* ------------------------------------------------------------ نوار جمع چسبان */}
      <div className="totals-bar no-print">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4 sm:px-6">
          <dl className="hidden flex-wrap items-center gap-x-7 gap-y-1 text-[0.78rem] md:flex">
            <div>
              <dt className="text-white/50">ردیف‌ها</dt>
              <dd className="numeric font-semibold">{formatNumber(rows.length, 0)}</dd>
            </div>
            <div>
              <dt className="text-white/50">جمع مبلغ</dt>
              <dd className="numeric font-semibold">{formatNumber(totals.itemsSubtotal, 0)}</dd>
            </div>
            {totals.itemsDiscount + totals.discount > 0 && (
              <div>
                <dt className="text-white/50">تخفیف</dt>
                <dd className="numeric font-semibold text-[#f3b4ad]">
                  {formatNumber(totals.itemsDiscount + totals.discount, 0)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-white/50">
                مالیات {includeVat ? `(${formatNumber(vatRate, 2)}٪)` : '(اعمال نشده)'}
              </dt>
              <dd className="numeric font-semibold">{formatNumber(totals.vatAmount, 0)}</dd>
            </div>
            {totals.transport > 0 && (
              <div>
                <dt className="text-white/50">حمل</dt>
                <dd className="numeric font-semibold">{formatNumber(totals.transport, 0)}</dd>
              </div>
            )}
          </dl>

          <div className="mr-auto flex min-w-0 items-center gap-5">
            <div className="min-w-0 text-left">
              <div className="text-[0.72rem] text-white/55">جمع کل ({currencyLabel})</div>
              <div className="amount-lg numeric text-[1.35rem] leading-tight text-accent-300">
                {formatNumber(totals.grandTotal, 0)}
              </div>
              <div
                className="max-w-[22rem] truncate text-[0.7rem] text-white/45"
                title={amountInWords(totals.grandTotal, currency)}
              >
                {amountInWords(totals.grandTotal, currency)}
              </div>
            </div>
            <SubmitButton
              className="btn btn-gold !min-h-[2.75rem] !px-5"
              pending={submitting}
              pendingLabel="در حال ذخیره..."
            >
              <Save className="h-4 w-4" />
              ذخیره {docLabel}
            </SubmitButton>
          </div>
        </div>
      </div>
    </form>
  );
}
