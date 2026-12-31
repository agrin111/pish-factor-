'use server';

import { revalidatePath } from 'next/cache';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { assertAdmin, getClientIp } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bankAccountSchema } from '@/lib/validation';
import { fail, success, zodToState, type ActionState } from '@/lib/forms';
import { normalizeIban } from '@/lib/iban';
import { DOC_TYPE_KEYS, DOC_TYPE_SPECS, type DocTypeKey } from '@/lib/doc-types';
import { readSerialConfig, resolveSerialSetting, setNextNumberValue } from '@/lib/numbering';
import { getCompanySettings } from '@/lib/settings';

/**
 * تنظیمات اسناد: حساب‌های بانکی (یکی پیش‌فرض)، شمارهٔ سریال هر نوع سند و تصویر مهر.
 * هیچ شمارهٔ حسابی در کد ثابت نیست؛ همه از همین فرم وارد می‌شود.
 */

function revalidate() {
  revalidatePath('/settings');
  revalidatePath('/invoices');
  revalidatePath('/invoices/new');
}

async function admin() {
  return assertAdmin().catch(() => null);
}

export async function saveBankAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await admin();
  if (!user) return fail('دسترسی غیرمجاز.');
  const parsed = bankAccountSchema.safeParse({
    id: formData.get('id') ?? '',
    bankName: formData.get('bankName') ?? '',
    holderName: formData.get('holderName') ?? '',
    iban: formData.get('iban') ?? '',
    cardNumber: formData.get('cardNumber') ?? '',
    accountNumber: formData.get('accountNumber') ?? '',
    isDefault: formData.get('isDefault') === 'true',
  });
  if (!parsed.success) return zodToState(parsed.error);
  const data = parsed.data;
  const iban = normalizeIban(data.iban);
  try {
    const saved = await prisma.$transaction(async (tx) => {
      const count = await tx.bankAccount.count({ where: { isActive: true } });
      // اولین حساب خودکار پیش‌فرض می‌شود
      const makeDefault = data.isDefault || count === 0 || (count === 1 && Boolean(data.id));
      if (makeDefault) await tx.bankAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      const payload = {
        bankName: data.bankName ?? '',
        holderName: data.holderName,
        iban,
        cardNumber: data.cardNumber || null,
        accountNumber: data.accountNumber ?? null,
        isActive: true,
        ...(makeDefault ? { isDefault: true } : {}),
      };
      if (data.id) return tx.bankAccount.update({ where: { id: data.id }, data: payload });
      return tx.bankAccount.create({ data: { ...payload, isDefault: makeDefault } });
    });
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: data.id ? 'BANK_ACCOUNT_UPDATE' : 'BANK_ACCOUNT_CREATE',
      entityType: 'settings',
      entityId: saved.id,
      // شمارهٔ کامل شبا در گزارش فعالیت ثبت نمی‌شود
      summary: `${data.id ? 'ویرایش' : 'افزودن'} حساب بانکی ${data.bankName ?? ''} (شبا …${iban.slice(-4)})`,
      ipAddress: await getClientIp(),
    });
    revalidate();
    return success('حساب بانکی ذخیره شد.');
  } catch (error) {
    console.error('saveBankAccount failed', error);
    return fail('ذخیرهٔ حساب بانکی با خطا مواجه شد.');
  }
}

export async function setDefaultBankAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await admin();
  if (!user) return fail('دسترسی غیرمجاز.');
  const id = String(formData.get('id') ?? '');
  if (!id) return fail('حساب نامعتبر است.');
  try {
    await prisma.$transaction(async (tx) => {
      await tx.bankAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      await tx.bankAccount.update({ where: { id }, data: { isDefault: true } });
    });
    revalidate();
    return success('حساب پیش‌فرض تغییر کرد. اسناد جدید با این حساب صادر می‌شوند.');
  } catch (error) {
    console.error('setDefaultBankAccount failed', error);
    return fail('تغییر حساب پیش‌فرض با خطا مواجه شد.');
  }
}

export async function deleteBankAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await admin();
  if (!user) return fail('دسترسی غیرمجاز.');
  const id = String(formData.get('id') ?? '');
  if (!id) return fail('حساب نامعتبر است.');
  try {
    const account = await prisma.bankAccount.findUnique({ where: { id } });
    if (!account) return fail('حساب یافت نشد.');
    // اسناد قبلی تصویر حساب را نگه می‌دارند؛ حذف حساب چاپ آن‌ها را تغییر نمی‌دهد.
    await prisma.bankAccount.delete({ where: { id } });
    if (account.isDefault) {
      const next = await prisma.bankAccount.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
      if (next) await prisma.bankAccount.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'BANK_ACCOUNT_DELETE',
      entityType: 'settings',
      entityId: id,
      summary: `حذف حساب بانکی ${account.bankName} (شبا …${account.iban.slice(-4)})`,
      ipAddress: await getClientIp(),
    });
    revalidate();
    return success('حساب بانکی حذف شد.');
  } catch (error) {
    console.error('deleteBankAccount failed', error);
    return fail('حذف حساب بانکی با خطا مواجه شد.');
  }
}

/** شمارهٔ سریال هر نوع سند: payload = JSON { [docType]: { prefix, next, pad } } */
export async function saveSerialSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await admin();
  if (!user) return fail('دسترسی غیرمجاز.');
  let raw: Record<string, { prefix?: string; next?: number | string; pad?: number | string }>;
  try {
    raw = JSON.parse(String(formData.get('payload') ?? '{}'));
  } catch {
    return fail('اطلاعات فرم معتبر نیست.');
  }
  const company = await getCompanySettings();
  const config = { ...readSerialConfig(company) } as Record<string, { prefix: string; start: number; pad: number }>;
  const errors: string[] = [];
  const nextValues: { key: DocTypeKey; prefix: string; next: number }[] = [];
  for (const key of DOC_TYPE_KEYS) {
    const entry = raw[key];
    if (!entry) continue;
    const prefix = String(entry.prefix ?? '').trim();
    const next = Number(String(entry.next ?? '').replace(/[^\d]/g, ''));
    const pad = Number(entry.pad ?? 0) || 0;
    if (prefix.length > 12 || /\s/.test(prefix)) {
      errors.push(`پیشوند «${DOC_TYPE_SPECS[key].label}» معتبر نیست (حداکثر ۱۲ نویسه، بدون فاصله).`);
      continue;
    }
    if (/\d$/.test(prefix)) {
      errors.push(`پیشوند «${DOC_TYPE_SPECS[key].label}» نباید به رقم ختم شود (مثل 00g).`);
      continue;
    }
    if (!Number.isInteger(next) || next < 1 || next > 99_999_999) {
      errors.push(`شمارهٔ بعدی «${DOC_TYPE_SPECS[key].label}» معتبر نیست.`);
      continue;
    }
    if (key === 'PROFORMA' || key === 'INVOICE') {
      // پیش فاکتور رسمی و فاکتور فروش: همان تنظیم اصلی شرکت (پیشوند مشترک)
      if (!prefix) {
        errors.push('پیشوند پیش فاکتور رسمی / فاکتور فروش نمی‌تواند خالی باشد.');
        continue;
      }
      await prisma.companySettings.update({ where: { id: 1 }, data: { numberPrefix: prefix } });
    } else {
      config[key] = { prefix, start: next, pad: Math.max(0, Math.min(12, pad)) };
    }
    nextValues.push({ key, prefix, next });
  }
  if (errors.length) return fail(errors.join(' '));
  try {
    await prisma.companySettings.update({
      where: { id: 1 },
      data: { serialConfig: config as unknown as Prisma.InputJsonValue },
    });
    const refreshed = await getFreshCompany();
    for (const item of nextValues) {
      const setting = resolveSerialSetting(refreshed, item.key);
      await setNextNumberValue(setting.prefix, item.next, item.key);
    }
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'SETTINGS_SERIALS',
      entityType: 'settings',
      entityId: '1',
      summary: 'به‌روزرسانی شمارهٔ سریال انواع سند',
      ipAddress: await getClientIp(),
    });
    revalidate();
    return success('شمارهٔ سریال‌ها ذخیره شد. انواعی که پیشوند یکسان دارند یک شمارندهٔ مشترک دارند.');
  } catch (error) {
    console.error('saveSerialSettings failed', error);
    return fail('ذخیرهٔ شمارهٔ سریال‌ها با خطا مواجه شد.');
  }
}

async function getFreshCompany() {
  const row = await prisma.companySettings.findUnique({ where: { id: 1 } });
  if (!row) throw new Error('NO_SETTINGS');
  return row;
}

const MAX_STAMP_BYTES = 900_000;

export async function saveStampAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await admin();
  if (!user) return fail('دسترسی غیرمجاز.');
  const remove = formData.get('remove') === 'true';
  const dataUrl = String(formData.get('stampDataUrl') ?? '');
  if (!remove) {
    if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(dataUrl)) return fail('فرمت تصویر مهر باید PNG یا JPG باشد.');
    const size = Math.ceil(((dataUrl.split(',')[1] ?? '').length * 3) / 4);
    if (size > MAX_STAMP_BYTES) return fail('حجم تصویر مهر نباید بیش از حدود ۹۰۰ کیلوبایت باشد.');
  }
  try {
    await prisma.companySettings.update({ where: { id: 1 }, data: { stampDataUrl: remove ? null : dataUrl } });
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'SETTINGS_STAMP',
      entityType: 'settings',
      entityId: '1',
      summary: remove ? 'حذف تصویر مهر' : 'به‌روزرسانی تصویر مهر',
      ipAddress: await getClientIp(),
    });
    revalidate();
    return success(remove ? 'تصویر مهر حذف شد.' : 'تصویر مهر ذخیره شد.');
  } catch (error) {
    console.error('saveStamp failed', error);
    return fail('ذخیرهٔ تصویر مهر با خطا مواجه شد.');
  }
}
