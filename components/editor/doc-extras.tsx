'use client';

import { Plus, Trash2 } from 'lucide-react';
import { NumberField } from '@/components/number-field';
import { formatNumber, toEnglishDigits, toNumber, toPersianDigits } from '@/lib/format';
import { computeContracting, type ContractingInput } from '@/lib/doc-calc';
import { formatIban } from '@/lib/iban';

// ------------------------------------------------------------ side rows

/** ردیف‌های جانبی صورت حساب غیررسمی: کرایه بار، باسکول، بارگیری (وزن × نرخ هر کیلو) */
export interface SideRowsState {
  freight: string;
  weighbridge: string;
  loadingRate: string;
  /** وزن بارگیری؛ خالی یعنی خودکار = وزن کالاهای کیلوگرمی */
  loadingKg: string;
}

export const EMPTY_SIDE_ROWS: SideRowsState = { freight: '', weighbridge: '', loadingRate: '', loadingKg: '' };

export function SideRowsCard({
  value,
  onChange,
  autoKg,
  currencyLabel,
}: {
  value: SideRowsState;
  onChange: (next: SideRowsState) => void;
  autoKg: number;
  currencyLabel: string;
}) {
  const kg = value.loadingKg.trim() ? toNumber(value.loadingKg) : autoKg;
  const loadingAmount = Math.round(kg * toNumber(value.loadingRate));
  const set = (field: keyof SideRowsState) => (next: string) => onChange({ ...value, [field]: next });
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="section-title">کرایه بار، باسکول و بارگیری</h2>
          <p className="card-desc">مثل برگهٔ صورت حساب: هر کدام یک ردیف جدا با مالیات صفر؛ خالی بماند چاپ نمی‌شود.</p>
        </div>
      </div>
      <div className="card-pad grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label" htmlFor="side-freight">
            کرایه بار ({currencyLabel})
          </label>
          <NumberField id="side-freight" className="input numeric" grouped value={value.freight} onValueChange={set('freight')} />
        </div>
        <div>
          <label className="label" htmlFor="side-weighbridge">
            باسکول ({currencyLabel})
          </label>
          <NumberField
            id="side-weighbridge"
            className="input numeric"
            grouped
            value={value.weighbridge}
            onValueChange={set('weighbridge')}
          />
        </div>
        <div>
          <label className="label" htmlFor="side-loading-rate">
            بارگیری — نرخ هر کیلو ({currencyLabel})
          </label>
          <NumberField
            id="side-loading-rate"
            className="input numeric"
            grouped
            value={value.loadingRate}
            onValueChange={set('loadingRate')}
          />
        </div>
        <div>
          <label className="label" htmlFor="side-loading-kg">
            وزن بارگیری (کیلوگرم)
          </label>
          <NumberField
            id="side-loading-kg"
            className="input numeric"
            value={value.loadingKg}
            placeholder={`خودکار: ${toPersianDigits(formatNumber(autoKg, 3))}`}
            onValueChange={set('loadingKg')}
          />
          <p className="field-hint">
            مبلغ بارگیری: <span className="numeric">{formatNumber(loadingAmount, 0)}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ payments

export interface PaymentRowState {
  key: string;
  paidAt: string;
  amount: string;
  note: string;
}

let paymentCounter = 0;
export const newPaymentRow = (partial: Partial<PaymentRowState> = {}): PaymentRowState => ({
  key: `pay-${Date.now()}-${(paymentCounter += 1)}`,
  paidAt: '',
  amount: '',
  note: '',
  ...partial,
});

export function PaymentsCard({
  rows,
  onChange,
  total,
  currencyLabel,
}: {
  rows: PaymentRowState[];
  onChange: (rows: PaymentRowState[]) => void;
  total: number;
  currencyLabel: string;
}) {
  const paid = rows.reduce((acc, row) => acc + Math.max(0, Math.round(toNumber(row.amount))), 0);
  const update = (key: string, patch: Partial<PaymentRowState>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  return (
    <section className="card overflow-hidden">
      <div className="card-head flex-wrap">
        <div>
          <h2 className="section-title">واریزی‌ها</h2>
          <p className="card-desc">مانده = جمع کل − جمع واریزی‌ها</p>
        </div>
        <div className="flex flex-wrap gap-4 text-[0.82rem]">
          <span>
            جمع واریزی: <strong className="numeric">{formatNumber(paid, 0)}</strong>
          </span>
          <span>
            مانده: <strong className="numeric">{formatNumber(total - paid, 0)}</strong> {currencyLabel}
          </span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="data data-compact" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th style={{ width: 44 }} className="!text-center">
                #
              </th>
              <th style={{ width: 150 }}>تاریخ واریز</th>
              <th style={{ width: 200 }}>مبلغ ({currencyLabel})</th>
              <th>توضیحات</th>
              <th style={{ width: 52 }} aria-label="حذف" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.key}>
                <td className="numeric text-center text-xs text-steel-400">{formatNumber(index + 1, 0)}</td>
                <td>
                  <input
                    className="input-cell numeric"
                    dir="ltr"
                    value={toPersianDigits(row.paidAt)}
                    placeholder="۱۴۰۵/۱۰/۰۹"
                    onChange={(event) => update(row.key, { paidAt: toEnglishDigits(event.target.value) })}
                    aria-label="تاریخ واریز"
                  />
                </td>
                <td>
                  <NumberField
                    className="input-cell numeric text-left"
                    grouped
                    allowDecimal={false}
                    value={row.amount}
                    onValueChange={(next) => update(row.key, { amount: next })}
                    aria-label="مبلغ واریزی"
                  />
                </td>
                <td>
                  <input
                    className="input-cell"
                    value={row.note}
                    onChange={(event) => update(row.key, { note: event.target.value })}
                    aria-label="توضیحات واریزی"
                  />
                </td>
                <td className="!px-1 text-center">
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon hover:!text-danger"
                    onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
                    aria-label="حذف واریزی"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            <tr className="hover:!bg-transparent">
              <td colSpan={5} className="!p-2">
                <button
                  type="button"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong py-2.5 text-[0.8rem] font-semibold text-steel-600 hover:border-ink-700 hover:bg-surface hover:text-ink-900"
                  onClick={() => onChange([...rows, newPaymentRow()])}
                >
                  <Plus className="h-4 w-4" />
                  افزودن واریزی
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ------------------------------------------------------------ bank account

export interface EditorBankAccount {
  id: string;
  bankName: string;
  holderName: string;
  iban: string;
  isDefault: boolean;
}

export function BankAccountSelect({
  accounts,
  value,
  onChange,
  allowNone = false,
}: {
  accounts: EditorBankAccount[];
  value: string;
  onChange: (id: string) => void;
  /** «بدون شبا» به‌عنوان گزینه (صورتحساب‌ها) */
  allowNone?: boolean;
}) {
  if (accounts.length === 0) {
    if (allowNone) return null;
    return (
      <div className="alert alert-warning">
        این نوع سند شمارهٔ شبا چاپ می‌کند؛ ابتدا در «تنظیمات ← حساب‌های بانکی» یک حساب ثبت کنید.
      </div>
    );
  }
  return (
    <div>
      <label className="label" htmlFor="bankAccountId">
        حساب بانکی (شبای چاپی)
      </label>
      <select id="bankAccountId" className="select" value={value} onChange={(event) => onChange(event.target.value)}>
        {allowNone && <option value="">بدون شبا</option>}
        {accounts.map((account) => (
          <option key={account.id} value={account.id}>
            {[account.bankName, account.holderName].filter(Boolean).join(' — ')} · {formatIban(account.iban)}
            {account.isDefault ? ' (پیش‌فرض)' : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

// ------------------------------------------------------------ contracting

export interface ContractingRowState {
  description: string;
  material: string;
  double: boolean;
  height: string;
  count: string;
  weightPerMeter: string;
  branchLength: string;
  lengthOverride: string;
  weightOverride: string;
}

export interface ContractingState {
  sections: { key: string; title: string; rows: (ContractingRowState & { key: string })[] }[];
  servicePricePerKg: string;
  paintPricePerMeter: string;
}

let contractingCounter = 0;
const ckey = () => `c-${Date.now()}-${(contractingCounter += 1)}`;

export const emptyContractingRow = (): ContractingRowState & { key: string } => ({
  key: ckey(),
  description: '',
  material: '',
  double: false,
  height: '',
  count: '',
  weightPerMeter: '',
  branchLength: '6',
  lengthOverride: '',
  weightOverride: '',
});

export const emptyContracting = (): ContractingState => ({
  sections: [{ key: ckey(), title: '', rows: [emptyContractingRow()] }],
  servicePricePerKg: '',
  paintPricePerMeter: '',
});

export function contractingFromInput(input: ContractingInput | null | undefined): ContractingState {
  if (!input || !input.sections?.length) return emptyContracting();
  const s = (v: unknown) => (v === null || v === undefined || v === 0 ? '' : String(v));
  return {
    sections: input.sections.map((section) => ({
      key: ckey(),
      title: section.title ?? '',
      rows: section.rows.map((row) => ({
        key: ckey(),
        description: row.description ?? '',
        material: row.material ?? '',
        double: Boolean(row.double),
        height: s(row.height),
        count: s(row.count),
        weightPerMeter: s(row.weightPerMeter),
        branchLength: s(row.branchLength),
        lengthOverride: s(row.lengthOverride),
        weightOverride: s(row.weightOverride),
      })),
    })),
    servicePricePerKg: s(input.servicePricePerKg),
    paintPricePerMeter: s(input.paintPricePerMeter),
  };
}

export function contractingToInput(state: ContractingState): ContractingInput {
  const n = (v: string) => (v.trim() ? toNumber(v) : undefined);
  return {
    sections: state.sections.map((section) => ({
      title: section.title.trim(),
      rows: section.rows
        .filter((row) => row.description.trim())
        .map((row) => ({
          description: row.description.trim(),
          material: row.material.trim(),
          double: row.double,
          height: n(row.height),
          count: n(row.count),
          weightPerMeter: n(row.weightPerMeter),
          branchLength: n(row.branchLength),
          lengthOverride: n(row.lengthOverride),
          weightOverride: n(row.weightOverride),
        })),
    })),
    servicePricePerKg: toNumber(state.servicePricePerKg),
    paintPricePerMeter: toNumber(state.paintPricePerMeter),
  };
}

export function ContractingEditor({
  value,
  onChange,
  currencyLabel,
}: {
  value: ContractingState;
  onChange: (next: ContractingState) => void;
  currencyLabel: string;
}) {
  const result = computeContracting(contractingToInput(value));
  const setSection = (key: string, patch: Partial<ContractingState['sections'][number]>) =>
    onChange({ ...value, sections: value.sections.map((s) => (s.key === key ? { ...s, ...patch } : s)) });
  const setRow = (sectionKey: string, rowKey: string, patch: Partial<ContractingRowState>) =>
    onChange({
      ...value,
      sections: value.sections.map((s) =>
        s.key === sectionKey ? { ...s, rows: s.rows.map((r) => (r.key === rowKey ? { ...r, ...patch } : r)) } : s,
      ),
    });
  const num = (sectionKey: string, row: ContractingRowState & { key: string }, field: keyof ContractingRowState, label: string) => (
    <td>
      <NumberField
        className="input-cell numeric text-left"
        value={String(row[field] ?? '')}
        onValueChange={(next) => setRow(sectionKey, row.key, { [field]: next } as Partial<ContractingRowState>)}
        aria-label={label}
      />
    </td>
  );

  // نتایج هر ردیف (ردیف‌های بدون شرح در محاسبه نیستند)
  const rowResults = value.sections.map((section, si) => {
    let k = 0;
    return section.rows.map((row) => (row.description.trim() ? result.sections[si]?.rows[k++] : undefined));
  });

  return (
    <section className="card overflow-hidden">
      <div className="card-head">
        <div>
          <h2 className="section-title">جدول صورت وضعیت (وزنی)</h2>
          <p className="card-desc">
            طول = ارتفاع × تعداد · وزن واحد = ارتفاع × وزن یک متر (×۲ برای دوبل) · وزن کل = تعداد × وزن واحد
          </p>
        </div>
      </div>
      <div className="space-y-6 p-4">
        {value.sections.map((section, si) => (
          <div key={section.key} className="space-y-2 rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <input
                className="input flex-1"
                value={section.title}
                placeholder="عنوان بخش (مثلاً: جدول خدمات مونتاژ و نصب بخش غربی)"
                onChange={(event) => setSection(section.key, { title: event.target.value })}
                aria-label="عنوان بخش"
              />
              <span className="badge badge-gray numeric">وزن بخش: {formatNumber(result.sections[si]?.weight ?? 0, 3)}</span>
              <button
                type="button"
                className="btn btn-ghost btn-icon hover:!text-danger"
                disabled={value.sections.length === 1}
                onClick={() => onChange({ ...value, sections: value.sections.filter((s) => s.key !== section.key) })}
                aria-label="حذف بخش"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="data data-compact" style={{ minWidth: 1180 }}>
                <thead>
                  <tr>
                    <th>شرح</th>
                    <th style={{ width: 110 }}>نوع متریال</th>
                    <th style={{ width: 64 }}>دوبل</th>
                    <th style={{ width: 80 }}>ارتفاع/طول</th>
                    <th style={{ width: 80 }}>تعداد کل</th>
                    <th style={{ width: 80 }}>وزن یک متر</th>
                    <th style={{ width: 80 }}>متراژ شاخه</th>
                    <th style={{ width: 90 }}>طول (دستی)</th>
                    <th style={{ width: 90 }}>وزن کل (دستی)</th>
                    <th style={{ width: 90 }} className="!text-left">
                      طول
                    </th>
                    <th style={{ width: 100 }} className="!text-left">
                      وزن کل
                    </th>
                    <th style={{ width: 44 }} aria-label="حذف" />
                  </tr>
                </thead>
                <tbody>
                  {section.rows.map((row, ri) => {
                    const res = rowResults[si][ri];
                    return (
                      <tr key={row.key}>
                        <td className="min-w-[220px]">
                          <input
                            className="input-cell"
                            value={row.description}
                            onChange={(event) => setRow(section.key, row.key, { description: event.target.value })}
                            aria-label="شرح"
                          />
                        </td>
                        <td>
                          <input
                            className="input-cell"
                            value={row.material}
                            placeholder="ناودانی 12"
                            onChange={(event) => setRow(section.key, row.key, { material: event.target.value })}
                            aria-label="نوع متریال"
                          />
                        </td>
                        <td className="text-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4"
                            checked={row.double}
                            onChange={(event) => setRow(section.key, row.key, { double: event.target.checked })}
                            aria-label="دوبل"
                          />
                        </td>
                        {num(section.key, row, 'height', 'ارتفاع')}
                        {num(section.key, row, 'count', 'تعداد کل')}
                        {num(section.key, row, 'weightPerMeter', 'وزن یک متر')}
                        {num(section.key, row, 'branchLength', 'متراژ شاخه')}
                        {num(section.key, row, 'lengthOverride', 'طول دستی')}
                        {num(section.key, row, 'weightOverride', 'وزن کل دستی')}
                        <td className="numeric !pl-4 text-left text-steel-600">{formatNumber(res?.length ?? 0, 3)}</td>
                        <td className="numeric !pl-4 text-left font-semibold">{formatNumber(res?.totalWeight ?? 0, 3)}</td>
                        <td className="!px-1 text-center">
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon hover:!text-danger"
                            disabled={section.rows.length === 1}
                            onClick={() => setSection(section.key, { rows: section.rows.filter((r) => r.key !== row.key) })}
                            aria-label="حذف ردیف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setSection(section.key, { rows: [...section.rows, emptyContractingRow()] })}
            >
              <Plus className="h-4 w-4" /> افزودن ردیف
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() =>
            onChange({ ...value, sections: [...value.sections, { key: ckey(), title: '', rows: [emptyContractingRow()] }] })
          }
        >
          <Plus className="h-4 w-4" /> افزودن بخش
        </button>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label" htmlFor="servicePricePerKg">
              قیمت هر کیلو خدمات ({currencyLabel})
            </label>
            <NumberField
              id="servicePricePerKg"
              className="input numeric"
              grouped
              value={value.servicePricePerKg}
              onValueChange={(next) => onChange({ ...value, servicePricePerKg: next })}
            />
          </div>
          <div>
            <label className="label" htmlFor="paintPricePerMeter">
              قیمت هر متر رنگ آمیزی ({currencyLabel})
            </label>
            <NumberField
              id="paintPricePerMeter"
              className="input numeric"
              grouped
              value={value.paintPricePerMeter}
              onValueChange={(next) => onChange({ ...value, paintPricePerMeter: next })}
            />
          </div>
          <dl className="grid grid-cols-2 gap-2 text-[0.82rem] sm:col-span-2">
            <dt>جمع طول</dt>
            <dd className="numeric">{formatNumber(result.totalLength, 3)}</dd>
            <dt>وزن کل</dt>
            <dd className="numeric">{formatNumber(result.totalWeight, 3)}</dd>
            <dt>مبلغ خدمات</dt>
            <dd className="numeric">{formatNumber(result.serviceAmount, 0)}</dd>
            <dt>مبلغ رنگ</dt>
            <dd className="numeric">{formatNumber(result.paintAmount, 0)}</dd>
          </dl>
        </div>
      </div>
    </section>
  );
}
