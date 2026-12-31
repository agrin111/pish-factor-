'use client';

import { useActionState, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Landmark, Plus, Star, Stamp, Trash2, Hash } from 'lucide-react';
import {
  deleteBankAccountAction,
  saveBankAccountAction,
  saveSerialSettingsAction,
  saveStampAction,
  setDefaultBankAccountAction,
} from '@/actions/document-settings';
import { initialActionState, type ActionState } from '@/lib/forms';
import { SubmitButton } from '@/components/submit-button';
import { formatIban, IBAN_ERROR_MESSAGE, validateIban } from '@/lib/iban';
import { DOC_TYPE_SPECS, type DocTypeKey } from '@/lib/doc-types';
import { formatSerial } from '@/lib/numbering-format';

export interface SettingsBankAccount {
  id: string;
  bankName: string;
  holderName: string;
  iban: string;
  cardNumber: string | null;
  accountNumber: string | null;
  isDefault: boolean;
}

export interface SerialRow {
  key: DocTypeKey;
  prefix: string;
  next: number;
  pad: number;
}

function StateMessage({ state }: { state: ActionState }) {
  if (!state.message) return null;
  const details = state.errors ? Object.values(state.errors).flat().filter(Boolean) : [];
  return (
    <div className={`alert ${state.ok ? 'alert-success' : 'alert-danger'}`} role="status">
      {state.message}
      {details.length > 0 && <span> {details.join(' — ')}</span>}
    </div>
  );
}

function useRefreshOnOk(state: ActionState, after?: () => void) {
  const router = useRouter();
  useEffect(() => {
    if (state.ok) {
      after?.();
      router.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}

// --------------------------------------------------------------- bank accounts

function BankAccountForm({ account, onDone }: { account?: SettingsBankAccount; onDone: () => void }) {
  const [state, action] = useActionState(saveBankAccountAction, initialActionState);
  const [iban, setIban] = useState(account?.iban ?? '');
  useRefreshOnOk(state, onDone);
  const check = iban.trim() ? validateIban(iban) : null;
  return (
    <form action={action} className="space-y-3 rounded-xl border border-line p-4">
      <input type="hidden" name="id" value={account?.id ?? ''} />
      <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="ba-bank">
            نام بانک
          </label>
          <input id="ba-bank" name="bankName" className="input" defaultValue={account?.bankName ?? ''} placeholder="مثلاً ملی" />
        </div>
        <div>
          <label className="label" htmlFor="ba-holder">
            نام صاحب حساب <span className="text-danger">*</span>
          </label>
          <input id="ba-holder" name="holderName" className="input" defaultValue={account?.holderName ?? ''} required />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ba-iban">
            شمارهٔ شبا <span className="text-danger">*</span>
          </label>
          <input
            id="ba-iban"
            name="iban"
            className="input numeric"
            dir="ltr"
            value={iban}
            onChange={(event) => setIban(event.target.value)}
            placeholder="IR.. .... .... .... .... .... .."
            required
          />
          {check && !check.ok && <p className="field-error">{IBAN_ERROR_MESSAGE[check.error]}</p>}
          {check?.ok && <p className="field-hint">شبا معتبر است: {formatIban(check.iban)}</p>}
        </div>
        <div>
          <label className="label" htmlFor="ba-card">
            شمارهٔ کارت (اختیاری)
          </label>
          <input id="ba-card" name="cardNumber" className="input numeric" dir="ltr" defaultValue={account?.cardNumber ?? ''} />
        </div>
        <div>
          <label className="label" htmlFor="ba-acc">
            شمارهٔ حساب (اختیاری)
          </label>
          <input id="ba-acc" name="accountNumber" className="input numeric" dir="ltr" defaultValue={account?.accountNumber ?? ''} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-[0.85rem]">
        <input type="checkbox" name="isDefault" value="true" defaultChecked={account?.isDefault ?? false} className="h-4 w-4" />
        حساب پیش‌فرض اسناد
      </label>
      <StateMessage state={state} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onDone}>
          انصراف
        </button>
        <SubmitButton className="btn btn-primary">ذخیرهٔ حساب</SubmitButton>
      </div>
    </form>
  );
}

function RowAction({
  action,
  id,
  label,
  icon,
  danger,
}: {
  action: (prev: ActionState, data: FormData) => Promise<ActionState>;
  id: string;
  label: string;
  icon: React.ReactNode;
  danger?: boolean;
}) {
  const [state, run] = useActionState(action, initialActionState);
  useRefreshOnOk(state);
  return (
    <form action={run} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={`btn btn-ghost btn-sm${danger ? ' hover:!text-danger' : ''}`} title={label}>
        {icon}
        {label}
      </button>
      {state.message && !state.ok && <span className="text-danger text-xs">{state.message}</span>}
    </form>
  );
}

export function BankAccountsCard({ accounts }: { accounts: SettingsBankAccount[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="section-title flex items-center gap-2">
            <Landmark className="h-4 w-4" /> حساب‌های بانکی
          </h2>
          <p className="card-desc">
            شبای حساب پیش‌فرض روی فاکتور فروش رسمی چاپ می‌شود (در هر سند قابل تغییر)؛ در صورتحساب چندمرحله‌ای و صورت وضعیت اختیاری است.
          </p>
        </div>
        {editing === null && (
          <button type="button" className="btn btn-secondary" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" /> افزودن حساب
          </button>
        )}
      </div>
      <div className="card-pad space-y-3">
        {accounts.length === 0 && editing === null && (
          <p className="text-[0.85rem] text-steel-500">هنوز حسابی ثبت نشده است.</p>
        )}
        {accounts.map((account) =>
          editing === account.id ? (
            <BankAccountForm key={account.id} account={account} onDone={() => setEditing(null)} />
          ) : (
            <div key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
              <div className="min-w-0">
                <div className="font-semibold">
                  {[account.bankName, account.holderName].filter(Boolean).join(' — ')}{' '}
                  {account.isDefault && <span className="badge badge-green">پیش‌فرض</span>}
                </div>
                <div className="numeric text-[0.82rem] text-steel-600" dir="ltr">
                  {formatIban(account.iban)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {!account.isDefault && (
                  <RowAction action={setDefaultBankAccountAction} id={account.id} label="پیش‌فرض" icon={<Star className="h-3.5 w-3.5" />} />
                )}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(account.id)}>
                  ویرایش
                </button>
                <RowAction action={deleteBankAccountAction} id={account.id} label="حذف" icon={<Trash2 className="h-3.5 w-3.5" />} danger />
              </div>
            </div>
          ),
        )}
        {editing === 'new' && <BankAccountForm onDone={() => setEditing(null)} />}
      </div>
    </section>
  );
}

// --------------------------------------------------------------- serial numbers

export function SerialSettingsCard({ rows }: { rows: SerialRow[] }) {
  const [state, action] = useActionState(saveSerialSettingsAction, initialActionState);
  const [values, setValues] = useState(() =>
    Object.fromEntries(rows.map((row) => [row.key, { prefix: row.prefix, next: String(row.next), pad: row.pad }])),
  );
  useRefreshOnOk(state);
  const editable = rows.filter((row) => row.key !== 'PROFORMA' && row.key !== 'INVOICE');
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="section-title flex items-center gap-2">
            <Hash className="h-4 w-4" /> شمارهٔ سریال هر نوع سند
          </h2>
          <p className="card-desc">
            دو الگو: پیشوند + شماره (مثل 00g166 → 00g167) یا تمام‌عددی با پیشوند خالی (مثل 5567). انواعی که پیشوند یکسان
            دارند یک شمارندهٔ مشترک دارند. پیش فاکتور رسمی و فاکتور فروش از تنظیم اصلی بالا پیروی می‌کنند.
          </p>
        </div>
      </div>
      <form action={action} className="card-pad space-y-3">
        <input type="hidden" name="payload" value={JSON.stringify(Object.fromEntries(editable.map((row) => [row.key, values[row.key]])))} />
        <div className="overflow-x-auto">
          <table className="data data-compact" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th>نوع سند</th>
                <th style={{ width: 120 }}>پیشوند</th>
                <th style={{ width: 120 }}>شمارهٔ بعدی</th>
                <th style={{ width: 110 }}>طول (صفر پیشرو)</th>
                <th style={{ width: 130 }}>پیش‌نمایش</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const value = values[row.key];
                const locked = row.key === 'PROFORMA' || row.key === 'INVOICE';
                const preview = formatSerial(value.prefix, Number(value.next) || 0, Number(value.pad) || 0);
                return (
                  <tr key={row.key}>
                    <td>{DOC_TYPE_SPECS[row.key].label}</td>
                    <td>
                      <input
                        className="input-cell numeric"
                        dir="ltr"
                        value={value.prefix}
                        disabled={locked}
                        placeholder="(خالی = عددی)"
                        onChange={(event) => setValues({ ...values, [row.key]: { ...value, prefix: event.target.value.trim() } })}
                        aria-label="پیشوند"
                      />
                    </td>
                    <td>
                      <input
                        className="input-cell numeric"
                        dir="ltr"
                        value={value.next}
                        disabled={locked}
                        onChange={(event) =>
                          setValues({ ...values, [row.key]: { ...value, next: event.target.value.replace(/[^\d۰-۹]/g, '') } })
                        }
                        aria-label="شمارهٔ بعدی"
                      />
                    </td>
                    <td>
                      <input
                        className="input-cell numeric"
                        dir="ltr"
                        value={String(value.pad || '')}
                        disabled={locked}
                        placeholder="—"
                        onChange={(event) =>
                          setValues({ ...values, [row.key]: { ...value, pad: Number(event.target.value.replace(/\D/g, '')) || 0 } })
                        }
                        aria-label="طول شماره"
                      />
                    </td>
                    <td className="numeric" dir="ltr">
                      {preview}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <StateMessage state={state} />
        <div className="flex justify-end">
          <SubmitButton className="btn btn-primary">ذخیرهٔ شمارهٔ سریال‌ها</SubmitButton>
        </div>
      </form>
    </section>
  );
}

// --------------------------------------------------------------- stamp

export function StampCard({ stampDataUrl }: { stampDataUrl: string | null }) {
  const [state, action] = useActionState(saveStampAction, initialActionState);
  const [preview, setPreview] = useState<string>('');
  useRefreshOnOk(state, () => setPreview(''));
  const onFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  };
  const shown = preview || stampDataUrl;
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="section-title flex items-center gap-2">
            <Stamp className="h-4 w-4" /> تصویر مهر شرکت (اختیاری)
          </h2>
          <p className="card-desc">در کادر «مهر و امضاء فروشنده» اسناد چاپ می‌شود. ترجیحاً PNG با زمینهٔ شفاف.</p>
        </div>
      </div>
      <form action={action} className="card-pad flex flex-wrap items-center gap-4">
        <input type="hidden" name="stampDataUrl" value={preview} />
        <div className="flex h-20 w-32 items-center justify-center rounded-xl border border-dashed border-line-strong bg-white">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="مهر شرکت" className="max-h-16 max-w-28 object-contain" />
          ) : (
            <span className="text-xs text-steel-400">بدون مهر</span>
          )}
        </div>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => onFile(event.target.files?.[0])} />
        {preview && <SubmitButton className="btn btn-primary">ذخیرهٔ مهر</SubmitButton>}
        {!preview && stampDataUrl && (
          <button type="submit" name="remove" value="true" className="btn btn-ghost hover:!text-danger">
            حذف مهر
          </button>
        )}
        <StateMessage state={state} />
      </form>
    </section>
  );
}
