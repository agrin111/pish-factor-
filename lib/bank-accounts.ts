import type { BankAccount, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { normalizeIban } from '@/lib/iban';

/** تصویر حساب بانکی در زمان ذخیرهٔ سند (چاپ اسناد قدیمی با ویرایش حساب تغییر نمی‌کند) */
export interface BankSnapshot {
  bankName: string;
  holderName: string;
  iban: string;
  cardNumber: string;
  accountNumber: string;
}

export function toBankSnapshot(account: Pick<BankAccount, 'bankName' | 'holderName' | 'iban' | 'cardNumber' | 'accountNumber'>): BankSnapshot {
  return {
    bankName: account.bankName ?? '',
    holderName: account.holderName,
    iban: account.iban,
    cardNumber: account.cardNumber ?? '',
    accountNumber: account.accountNumber ?? '',
  };
}

export function readBankSnapshot(value: unknown): BankSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.iban !== 'string' || !v.iban) return null;
  return {
    bankName: String(v.bankName ?? ''),
    holderName: String(v.holderName ?? ''),
    iban: v.iban,
    cardNumber: String(v.cardNumber ?? ''),
    accountNumber: String(v.accountNumber ?? ''),
  };
}

/** متن چاپی شبا، مثل قالب: «لطفا مبلغ را به شماره شبا ... بانک ... بنام ... واریز فرمایید.» */
export function bankLine(bank: BankSnapshot, amountLabel = 'مبلغ فاکتور'): string {
  // شبا بدون فاصله چاپ می‌شود تا در متن راست‌به‌چپ (HTML، PDF، اکسل) ترتیب گروه‌ها برعکس نشود.
  const parts = [`لطفاً ${amountLabel} به شماره شبا ${normalizeIban(bank.iban)}`];
  if (bank.bankName) parts.push(`بانک ${bank.bankName}`);
  if (bank.holderName) parts.push(`بنام ${bank.holderName}`);
  let text = `${parts.join(' ')} واریز گردد.`;
  const extra: string[] = [];
  if (bank.cardNumber) extra.push(`شماره کارت: ${bank.cardNumber.replace(/(\d{4})(?=\d)/g, '$1-')}`);
  if (bank.accountNumber) extra.push(`شماره حساب: ${bank.accountNumber}`);
  if (extra.length) text += ` (${extra.join(' — ')})`;
  return text;
}

export async function listBankAccounts(): Promise<BankAccount[]> {
  return prisma.bankAccount.findMany({
    where: { isActive: true },
    orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
}

/**
 * حساب سند: حساب انتخاب‌شده در فرم، وگرنه حساب پیش‌فرض تنظیمات. اگر هیچ حسابی ثبت نشده باشد null.
 */
export async function resolveDocumentBank(
  tx: Prisma.TransactionClient,
  requestedId: string | null | undefined,
): Promise<{ id: string; snapshot: BankSnapshot } | null> {
  let account: BankAccount | null = null;
  if (requestedId) account = await tx.bankAccount.findUnique({ where: { id: requestedId } });
  if (!account) account = await tx.bankAccount.findFirst({ where: { isDefault: true, isActive: true } });
  if (!account) return null;
  return { id: account.id, snapshot: toBankSnapshot(account) };
}
