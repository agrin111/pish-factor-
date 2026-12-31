import type { Quotation, QuotationItem, QuotationPayment, QuotationRevision } from '@prisma/client';
import { prisma } from '@/lib/db';
import { restoreQuotationSnapshot } from '@/lib/revisions';
import type { SessionUser } from '@/lib/auth';

export type OutputQuotation = Quotation & { items: QuotationItem[]; payments?: QuotationPayment[] };

/**
 * سند (یا یکی از نسخه‌های قبلی آن) برای خروجی PDF / اکسل / نمایش فقط‌خواندنی.
 * revisionNo خالی یعنی نسخهٔ فعلی.
 */
export async function loadQuotationForOutput(
  id: string,
  user: SessionUser,
  revisionNo?: number | null,
): Promise<
  | { ok: true; quotation: OutputQuotation; revision: QuotationRevision | null }
  | { ok: false; status: number; message: string }
> {
  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: { items: { orderBy: { rowIndex: 'asc' } }, payments: { orderBy: { rowIndex: 'asc' } } },
  });
  if (!quotation) return { ok: false, status: 404, message: 'سند یافت نشد.' };
  if (user.role !== 'ADMIN' && quotation.createdById !== user.id) {
    return { ok: false, status: 403, message: 'دسترسی به این سند مجاز نیست.' };
  }
  if (!revisionNo) return { ok: true, quotation, revision: null };

  const revision = await prisma.quotationRevision.findFirst({
    where: { quotationId: id, revisionNo },
  });
  if (!revision) return { ok: false, status: 404, message: 'نسخهٔ قبلی یافت نشد.' };
  const restored = restoreQuotationSnapshot(revision.snapshot);
  if (!restored) return { ok: false, status: 500, message: 'نسخهٔ ذخیره‌شده قابل خواندن نیست.' };
  return { ok: true, quotation: restored, revision };
}

export function parseRevisionParam(value: string | null | undefined): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}
