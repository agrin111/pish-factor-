import { prisma } from '@/lib/db';
import type { Prisma } from '@prisma/client';
import {
  DEFAULT_NUMBER_PREFIX,
  DEFAULT_NUMBER_START,
  formatSerial,
  sequenceKey,
} from '@/lib/numbering-format';

/**
 * شمارهٔ سریال یکتای اسناد: پیشوند + شمارهٔ ترتیبی (مثل 00g166، 00g167، ...).
 * پیش‌فاکتور و فاکتور فروش یک شمارهٔ مشترک دارند؛ تبدیل به فاکتور شماره را حفظ می‌کند.
 * شمارنده با UPDATE ... RETURNING در تراکنش افزایش می‌یابد تا شمارهٔ تکراری ساخته نشود
 * (قید UNIQUE روی ستون number نیز محافظ دوم است).
 */
export { DEFAULT_NUMBER_PREFIX, DEFAULT_NUMBER_START, formatSerial, sequenceKey };

function cleanPrefix(prefix: string | null | undefined): string {
  const trimmed = String(prefix ?? '').trim();
  return trimmed || DEFAULT_NUMBER_PREFIX;
}

function cleanStart(start: number | null | undefined): number {
  return Number.isInteger(start) && (start as number) > 0 ? (start as number) : DEFAULT_NUMBER_START;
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

export async function nextQuotationNumber(
  tx: Prisma.TransactionClient,
  prefixInput: string,
  startInput?: number,
): Promise<string> {
  const prefix = cleanPrefix(prefixInput);
  const start = cleanStart(startInput);
  const key = sequenceKey(prefix);

  await tx.numberSequence.upsert({
    where: { key },
    create: { key, value: start - 1 },
    update: {},
  });

  // اگر شماره‌ای قبلاً (مثلاً دستی یا از نسخهٔ دیگر) استفاده شده باشد، از آن رد می‌شویم.
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const value = await incrementSequence(tx, key);
    const number = formatSerial(prefix, value);
    const taken = await tx.quotation.findFirst({ where: { number }, select: { id: true } });
    if (!taken) return number;
  }
  throw new Error('NUMBER_EXHAUSTED');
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

/** تنظیم «شمارهٔ بعدی» از صفحهٔ تنظیمات */
export async function setNextNumberValue(prefixInput: string, nextValue: number): Promise<void> {
  const prefix = cleanPrefix(prefixInput);
  const key = sequenceKey(prefix);
  const value = Math.max(0, Math.floor(nextValue) - 1);
  await prisma.numberSequence.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}
