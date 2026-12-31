import { prisma } from '@/lib/db';
import type { CompanySettings, Prisma } from '@prisma/client';
import {
  DEFAULT_NUMBER_PREFIX,
  DEFAULT_NUMBER_START,
  formatSerial,
  sequenceKey,
  type SerialSetting,
} from '@/lib/numbering-format';
import { DOC_TYPE_KEYS, docSpec, type DocTypeKey } from '@/lib/doc-types';

/**
 * شمارهٔ سریال یکتای اسناد: پیشوند + شمارهٔ ترتیبی (مثل 00g166) یا تمام‌عددی (مثل 5567).
 * هر نوع سند تنظیم جداگانه دارد (تنظیمات ← شمارهٔ سریال). انواعی که پیشوند یکسان دارند
 * شمارندهٔ مشترک دارند (پیش فاکتور رسمی و فاکتور فروش: 00g؛ تبدیل، شماره را حفظ می‌کند).
 * شمارنده با UPDATE ... RETURNING در تراکنش افزایش می‌یابد؛ قید UNIQUE روی number محافظ دوم است.
 */
export { DEFAULT_NUMBER_PREFIX, DEFAULT_NUMBER_START, formatSerial, sequenceKey };

function cleanPrefix(prefix: string | null | undefined): string {
  const trimmed = String(prefix ?? '').trim();
  return trimmed || DEFAULT_NUMBER_PREFIX;
}

function cleanStart(start: number | null | undefined, fallback = DEFAULT_NUMBER_START): number {
  return Number.isInteger(start) && (start as number) > 0 ? (start as number) : fallback;
}

type SerialConfigMap = Partial<Record<DocTypeKey, Partial<SerialSetting>>>;

export function readSerialConfig(company: Pick<CompanySettings, 'serialConfig'> | null | undefined): SerialConfigMap {
  const raw = company?.serialConfig;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as SerialConfigMap;
}

/** تنظیم شمارهٔ سریال یک نوع سند (پیشوند، شمارهٔ شروع، طول با صفر پیشرو) */
export function resolveSerialSetting(
  company: Pick<CompanySettings, 'numberPrefix' | 'numberStart' | 'serialConfig'>,
  docType: string,
): SerialSetting {
  const spec = docSpec(docType);
  const custom = readSerialConfig(company)[spec.key];
  const base: SerialSetting =
    spec.serial === 'company'
      ? { prefix: cleanPrefix(company.numberPrefix), start: cleanStart(company.numberStart), pad: 0 }
      : { ...spec.serial };
  // پیش فاکتور رسمی و فاکتور فروش همیشه از تنظیم اصلی (پیشوند و شمارهٔ شروع شرکت) پیروی می‌کنند.
  if (!custom || spec.key === 'PROFORMA' || spec.key === 'INVOICE') return base;
  const prefix = typeof custom.prefix === 'string' ? custom.prefix.trim() : base.prefix;
  return {
    prefix,
    start: cleanStart(custom.start ?? null, base.start),
    pad: Number.isInteger(custom.pad) && (custom.pad as number) >= 0 && (custom.pad as number) <= 12 ? (custom.pad as number) : base.pad,
  };
}

async function incrementSequence(tx: Prisma.TransactionClient, key: string): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    UPDATE "NumberSequence"
       SET value = value + 1, "updatedAt" = NOW()
     WHERE key = ${key}
    RETURNING value
  `;
  return Number(rows[0]?.value ?? 1);
}

async function nextFromSetting(
  tx: Prisma.TransactionClient,
  setting: SerialSetting,
  docType?: string,
): Promise<string> {
  const key = sequenceKey(setting.prefix, docType);
  await tx.numberSequence.upsert({
    where: { key },
    create: { key, value: setting.start - 1 },
    update: {},
  });
  // اگر شماره‌ای قبلاً (مثلاً دستی، از ورود اکسل یا سری دیگر) استفاده شده باشد، از آن رد می‌شویم.
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const value = await incrementSequence(tx, key);
    const number = formatSerial(setting.prefix, value, setting.pad);
    const taken = await tx.quotation.findFirst({ where: { number }, select: { id: true } });
    if (!taken) return number;
  }
  throw new Error('NUMBER_EXHAUSTED');
}

/** شمارهٔ بعدی سند از نوع داده‌شده (مصرف شمارنده، داخل تراکنش) */
export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  company: Pick<CompanySettings, 'numberPrefix' | 'numberStart' | 'serialConfig'>,
  docType: string,
): Promise<string> {
  const setting = resolveSerialSetting(company, docType);
  return nextFromSetting(tx, setting, docSpec(docType).key);
}

/** سازگاری با نسخهٔ قبل: سری مشترک پیشوند شرکت */
export async function nextQuotationNumber(
  tx: Prisma.TransactionClient,
  prefixInput: string,
  startInput?: number,
): Promise<string> {
  return nextFromSetting(tx, { prefix: cleanPrefix(prefixInput), start: cleanStart(startInput), pad: 0 });
}

/** شمارهٔ بعدی که صادر خواهد شد (بدون مصرف شمارنده) */
export async function getNextNumberValue(prefixInput: string, startInput?: number): Promise<number> {
  const prefix = cleanPrefix(prefixInput);
  const row = await prisma.numberSequence.findUnique({ where: { key: sequenceKey(prefix) } });
  return row ? Number(row.value) + 1 : cleanStart(startInput);
}

export async function getNextNumberPreview(prefixInput: string, startInput?: number): Promise<string> {
  const prefix = cleanPrefix(prefixInput);
  return formatSerial(prefix, await getNextNumberValue(prefix, startInput));
}

async function nextValueForSetting(setting: SerialSetting, docType: string): Promise<number> {
  const row = await prisma.numberSequence.findUnique({ where: { key: sequenceKey(setting.prefix, docType) } });
  return row ? Number(row.value) + 1 : setting.start;
}

/** پیش‌نمایش شمارهٔ بعدی برای هر نوع سند */
export async function getDocumentNumberPreviews(
  company: Pick<CompanySettings, 'numberPrefix' | 'numberStart' | 'serialConfig'>,
): Promise<Record<DocTypeKey, { setting: SerialSetting; next: number; preview: string }>> {
  const out = {} as Record<DocTypeKey, { setting: SerialSetting; next: number; preview: string }>;
  for (const key of DOC_TYPE_KEYS) {
    const setting = resolveSerialSetting(company, key);
    const next = await nextValueForSetting(setting, key);
    out[key] = { setting, next, preview: formatSerial(setting.prefix, next, setting.pad) };
  }
  return out;
}

/** تنظیم «شمارهٔ بعدی» از صفحهٔ تنظیمات */
export async function setNextNumberValue(prefixInput: string, nextValue: number, docType?: string): Promise<void> {
  const prefix = docType ? String(prefixInput ?? '').trim() : cleanPrefix(prefixInput);
  const key = sequenceKey(prefix, docType ? docSpec(docType).key : undefined);
  const value = Math.max(0, Math.floor(nextValue) - 1);
  await prisma.numberSequence.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}
