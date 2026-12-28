'use server';

import { revalidatePath } from 'next/cache';
import {
  Prisma,
  type Quotation,
  type QuotationItem,
  type QuotationStatus,
  type UnitType,
} from '@prisma/client';
import { DATABASE_UNAVAILABLE_MESSAGE, isDatabaseUnavailableError, prisma } from '@/lib/db';
import { getClientIp, requireUser } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { quotationSchema, statusChangeSchema } from '@/lib/validation';
import { fail, success, zodToState, type ActionState } from '@/lib/forms';
import { computeTotals, dec, roundQty } from '@/lib/money';
import { addDays, parseJalaliInput } from '@/lib/jalali';
import { getCompanySettings } from '@/lib/settings';
import { nextQuotationNumber } from '@/lib/numbering';
import { DOC_TYPE_LABEL, STATUS_LABEL } from '@/lib/labels';
import { rememberCustomer, rememberProducts } from '@/lib/memory';
import { buildQuotationSnapshot } from '@/lib/revisions';

/** وزن ردیف بر اساس واحد اندازه‌گیری */
function itemWeightKg(quantity: Prisma.Decimal, unit: UnitType, weightPerUnitKg: number) {
  if (unit === 'KILOGRAM') return quantity;
  if (unit === 'TON') return quantity.mul(1000);
  return quantity.mul(dec(weightPerUnitKg));
}

const LOCKED_STATUSES: QuotationStatus[] = ['APPROVED', 'CANCELLED'];

/** ساخت یک نسخهٔ قبلی (تصویر کامل سند پیش از تغییر) در جدول QuotationRevision */
async function createRevision(
  tx: Prisma.TransactionClient,
  existing: Quotation & { items: QuotationItem[] },
  savedBy: string,
): Promise<number> {
  const last = await tx.quotationRevision.findFirst({
    where: { quotationId: existing.id },
    orderBy: { revisionNo: 'desc' },
    select: { revisionNo: true },
  });
  const revisionNo = (last?.revisionNo ?? 0) + 1;
  await tx.quotationRevision.create({
    data: {
      quotationId: existing.id,
      revisionNo,
      snapshot: buildQuotationSnapshot(existing) as unknown as Prisma.InputJsonValue,
      customerName: existing.customerName,
      issueDate: existing.issueDate,
      grandTotal: existing.grandTotal,
      savedBy,
    },
  });
  return revisionNo;
}

export async function saveQuotationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get('payload') ?? '{}'));
  } catch {
    return fail('اطلاعات فرم معتبر نیست.');
  }

  const parsed = quotationSchema.safeParse(raw);
  if (!parsed.success) return zodToState(parsed.error);

  const data = parsed.data;
  const issueDate = parseJalaliInput(data.issueDate);
  if (!issueDate) return fail('تاریخ صدور معتبر نیست.');

  const company = await getCompanySettings();
  const buyer = data.buyer;

  // محاسبه مجدد همه مبالغ در سمت سرور — مقادیر ارسالی کلاینت معتبر نیستند
  const totals = computeTotals({
    items: data.items.map((item) => ({
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineDiscount: item.lineDiscount,
    })),
    includeVat: data.includeVat,
    vatRate: data.vatRate,
    transportCost: data.transportCost,
    discountAmount: data.discountAmount,
  });

  const validUntil = addDays(issueDate, data.validDays);

  let totalWeight = new Prisma.Decimal(0);
  const items = data.items.map((item, index) => {
    const quantity = roundQty(dec(item.quantity));
    const unitPrice = dec(item.unitPrice);
    const line = totals.lines[index];
    const weight = roundQty(itemWeightKg(quantity, item.unit, item.weightKg));
    totalWeight = totalWeight.add(weight);
    return {
      rowIndex: index + 1,
      productId: item.productId ?? null,
      sku: item.sku ?? null,
      productName: item.productName.trim(),
      specs: item.specs ?? null,
      size: item.size ?? null,
      unit: item.unit,
      quantity,
      unitPrice,
      lineTotal: line.lineTotal,
      lineDiscount: line.lineDiscount,
      lineVat: line.lineVat,
      lineGrandTotal: line.lineGrandTotal,
      branchCount: item.branchCount ? dec(item.branchCount) : null,
      lengthMeters: item.lengthMeters ? dec(item.lengthMeters) : null,
      weightKg: weight,
    };
  });

  const docLabel = DOC_TYPE_LABEL[data.docType];

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        // مشتری مستقیم از فرم: ساخت یا به‌روزرسانی خودکار بر اساس نام
        const customer = await rememberCustomer(tx, buyer, user.id);

        const header = {
          issueDate,
          validUntil,
          validDays: data.validDays,
          status: data.status,
          docType: data.docType,
          saleType: data.saleType,
          customerId: customer.id,
          customerName: buyer.name.trim(),
          customerMobile: buyer.mobile ?? '',
          customerPhone: buyer.phone ?? null,
          customerCompany: customer.companyOrProject ?? null,
          customerNationalId: buyer.nationalId ?? null,
          customerEconomicCode: buyer.economicCode ?? null,
          customerProvince: buyer.province ?? null,
          customerCounty: buyer.county ?? null,
          customerCity: buyer.city ?? null,
          customerPostalCode: buyer.postalCode ?? null,
          customerAddress: buyer.address ?? null,
          currency: data.currency,
          includeVat: data.includeVat,
          vatRate: totals.vatRate,
          itemsSubtotal: totals.itemsSubtotal,
          itemsDiscount: totals.itemsDiscount,
          transportCost: totals.transportCost,
          discountAmount: totals.discountAmount,
          vatAmount: totals.vatAmount,
          grandTotal: totals.grandTotal,
          totalWeightKg: totalWeight,
          itemCount: totals.itemCount,
          paymentTerms: data.paymentTerms ?? null,
          deliveryTerms: data.deliveryTerms ?? null,
          notes: data.notes ?? null,
          letterheadType: data.letterheadType,
        };

        let outcome: { id: string; number: string; created: boolean; revisionNo?: number };

        if (data.id) {
          const existing = await tx.quotation.findUnique({
            where: { id: data.id },
            include: { items: { orderBy: { rowIndex: 'asc' } } },
          });
          if (!existing) throw new Error('NOT_FOUND');

          const isOwner = existing.createdById === user.id;
          const isAdmin = user.role === 'ADMIN';

          if (!isAdmin && !isOwner) throw new Error('FORBIDDEN');
          if (!isAdmin && LOCKED_STATUSES.includes(existing.status)) throw new Error('LOCKED');

          // نسخهٔ قبلی پیش از هر تغییر ذخیره می‌شود و هرگز حذف نمی‌شود.
          const revisionNo = await createRevision(tx, existing, user.fullName);

          await tx.quotationItem.deleteMany({ where: { quotationId: existing.id } });
          await tx.quotation.update({
            where: { id: existing.id },
            data: {
              ...header,
              items: { create: items },
            },
          });

          if (existing.status !== data.status) {
            await tx.quotationStatusHistory.create({
              data: {
                quotationId: existing.id,
                fromStatus: existing.status,
                toStatus: data.status,
                note: 'تغییر وضعیت همراه با ویرایش سند',
                changedById: user.id,
              },
            });
          }

          outcome = { id: existing.id, number: existing.number, created: false, revisionNo };
        } else {
          const number = await nextQuotationNumber(tx, company.numberPrefix, company.numberStart);
          const created = await tx.quotation.create({
            data: {
              ...header,
              number,
              createdById: user.id,
              items: { create: items },
              statusHistory: {
                create: {
                  fromStatus: null,
                  toStatus: data.status,
                  note: `صدور ${docLabel}`,
                  changedById: user.id,
                },
              },
            },
          });
          outcome = { id: created.id, number: created.number, created: true };
        }

        // حافظهٔ کالا: شرح، آخرین واحد و آخرین قیمت هر ردیف
        await rememberProducts(tx, items);
        return outcome;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: result.created ? 'QUOTATION_CREATE' : 'QUOTATION_UPDATE',
      entityType: 'quotation',
      entityId: result.id,
      summary: `${result.created ? 'صدور' : 'ویرایش'} ${docLabel} ${result.number} برای «${buyer.name}» — مبلغ ${totals.grandTotal.toString()}`,
      ipAddress: await getClientIp(),
    });

    revalidatePath('/invoices');
    revalidatePath('/dashboard');
    revalidatePath('/customers');
    revalidatePath(`/invoices/${result.id}`);

    return {
      ok: true,
      message: result.created
        ? `${docLabel} ${result.number} صادر شد.`
        : `تغییرات ذخیره شد؛ نسخهٔ قبلی (شمارهٔ ${result.revisionNo}) در «نسخه‌های قبلی» نگه داشته شد.`,
      data: result,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'NOT_FOUND') return fail('سند مورد نظر یافت نشد.');
    if (message === 'FORBIDDEN') return fail('شما مجاز به ویرایش این سند نیستید.');
    if (message === 'LOCKED')
      return fail('سند تأییدشده یا لغوشده قابل ویرایش نیست. با مدیر سیستم تماس بگیرید.');
    if (isDatabaseUnavailableError(error)) return fail(DATABASE_UNAVAILABLE_MESSAGE);
    console.error('saveQuotation failed', error);
    return fail('ذخیره سند با خطا مواجه شد.');
  }
}

/** تبدیل پیش‌فاکتور به فاکتور فروش با همان شماره (پیش از تغییر، یک نسخهٔ قبلی ذخیره می‌شود) */
export async function convertToInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get('id') ?? '');
  if (!id) return fail('شناسه سند نامعتبر است.');

  try {
    const outcome = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.quotation.findUnique({
          where: { id },
          include: { items: { orderBy: { rowIndex: 'asc' } } },
        });
        if (!existing) throw new Error('NOT_FOUND');
        if (user.role !== 'ADMIN' && existing.createdById !== user.id) throw new Error('FORBIDDEN');
        if (existing.docType === 'INVOICE') throw new Error('ALREADY');
        await createRevision(tx, existing, user.fullName);
        await tx.quotation.update({ where: { id }, data: { docType: 'INVOICE' } });
        return existing;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'QUOTATION_CONVERT',
      entityType: 'quotation',
      entityId: id,
      summary: `تبدیل پیش فاکتور ${outcome.number} («${outcome.customerName}») به فاکتور فروش`,
      ipAddress: await getClientIp(),
    });

    revalidatePath('/invoices');
    revalidatePath(`/invoices/${id}`);
    return success(`سند ${outcome.number} به فاکتور فروش تبدیل شد.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'NOT_FOUND') return fail('سند یافت نشد.');
    if (message === 'FORBIDDEN') return fail('شما مجاز به تغییر این سند نیستید.');
    if (message === 'ALREADY') return fail('این سند از قبل فاکتور فروش است.');
    if (isDatabaseUnavailableError(error)) return fail(DATABASE_UNAVAILABLE_MESSAGE);
    console.error('convertToInvoice failed', error);
    return fail('تبدیل به فاکتور فروش با خطا مواجه شد.');
  }
}

export async function changeQuotationStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();

  const parsed = statusChangeSchema.safeParse({
    id: formData.get('id'),
    status: formData.get('status'),
    note: formData.get('note'),
  });
  if (!parsed.success) return zodToState(parsed.error);

  try {
    const quotation = await prisma.quotation.findUnique({ where: { id: parsed.data.id } });
    if (!quotation) return fail('پیش‌فاکتور یافت نشد.');

    const isAdmin = user.role === 'ADMIN';
    if (!isAdmin && quotation.createdById !== user.id) {
      return fail('شما مجاز به تغییر وضعیت این پیش‌فاکتور نیستید.');
    }

    if (quotation.status === parsed.data.status) {
      return fail('وضعیت انتخاب‌شده با وضعیت فعلی یکسان است.');
    }

    await prisma.$transaction([
      prisma.quotation.update({
        where: { id: quotation.id },
        data: { status: parsed.data.status },
      }),
      prisma.quotationStatusHistory.create({
        data: {
          quotationId: quotation.id,
          fromStatus: quotation.status,
          toStatus: parsed.data.status,
          note: parsed.data.note ?? null,
          changedById: user.id,
        },
      }),
    ]);

    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'QUOTATION_STATUS',
      entityType: 'quotation',
      entityId: quotation.id,
      summary: `تغییر وضعیت پیش‌فاکتور ${quotation.number} از «${STATUS_LABEL[quotation.status]}» به «${STATUS_LABEL[parsed.data.status]}»`,
      ipAddress: await getClientIp(),
    });

    revalidatePath('/invoices');
    revalidatePath(`/invoices/${quotation.id}`);
    revalidatePath('/dashboard');
    return success('وضعیت پیش‌فاکتور به‌روزرسانی شد.');
  } catch (error) {
    console.error('changeQuotationStatus failed', error);
    return fail('تغییر وضعیت با خطا مواجه شد.');
  }
}

export async function deleteQuotationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== 'ADMIN') return fail('حذف پیش‌فاکتور فقط توسط مدیر سیستم امکان‌پذیر است.');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('شناسه پیش‌فاکتور نامعتبر است.');

  try {
    const quotation = await prisma.quotation.findUnique({ where: { id } });
    if (!quotation) return fail('پیش‌فاکتور یافت نشد.');

    await prisma.quotation.delete({ where: { id } });

    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'QUOTATION_DELETE',
      entityType: 'quotation',
      entityId: id,
      summary: `حذف پیش‌فاکتور ${quotation.number} (${quotation.customerName})`,
      ipAddress: await getClientIp(),
    });

    revalidatePath('/invoices');
    revalidatePath('/dashboard');
    return success('پیش‌فاکتور حذف شد.');
  } catch (error) {
    console.error('deleteQuotation failed', error);
    return fail('حذف پیش‌فاکتور با خطا مواجه شد.');
  }
}

export async function duplicateQuotationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get('id') ?? '');
  if (!id) return fail('شناسه پیش‌فاکتور نامعتبر است.');

  try {
    const source = await prisma.quotation.findUnique({
      where: { id },
      include: { items: { orderBy: { rowIndex: 'asc' } } },
    });
    if (!source) return fail('پیش‌فاکتور یافت نشد.');
    if (user.role !== 'ADMIN' && source.createdById !== user.id) {
      return fail('شما مجاز به کپی این پیش‌فاکتور نیستید.');
    }

    const company = await getCompanySettings();
    const today = new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));

    const created = await prisma.$transaction(async (tx) => {
      const number = await nextQuotationNumber(tx, company.numberPrefix, company.numberStart);
      return tx.quotation.create({
        data: {
          number,
          issueDate: today,
          validUntil: addDays(today, company.defaultValidDays),
          validDays: company.defaultValidDays,
          status: 'DRAFT',
          docType: 'PROFORMA',
          saleType: source.saleType,
          customerId: source.customerId,
          customerName: source.customerName,
          customerMobile: source.customerMobile,
          customerPhone: source.customerPhone,
          customerCompany: source.customerCompany,
          customerNationalId: source.customerNationalId,
          customerEconomicCode: source.customerEconomicCode,
          customerProvince: source.customerProvince,
          customerCounty: source.customerCounty,
          customerCity: source.customerCity,
          customerPostalCode: source.customerPostalCode,
          customerAddress: source.customerAddress,
          currency: source.currency,
          includeVat: source.includeVat,
          vatRate: source.vatRate,
          itemsSubtotal: source.itemsSubtotal,
          itemsDiscount: source.itemsDiscount,
          transportCost: source.transportCost,
          discountAmount: source.discountAmount,
          vatAmount: source.vatAmount,
          grandTotal: source.grandTotal,
          totalWeightKg: source.totalWeightKg,
          itemCount: source.itemCount,
          paymentTerms: source.paymentTerms,
          deliveryTerms: source.deliveryTerms,
          notes: source.notes,
          letterheadType: source.letterheadType,
          createdById: user.id,
          items: {
            create: source.items.map((item) => ({
              rowIndex: item.rowIndex,
              productId: item.productId,
              sku: item.sku,
              productName: item.productName,
              specs: item.specs,
              size: item.size,
              unit: item.unit,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              lineTotal: item.lineTotal,
              lineDiscount: item.lineDiscount,
              lineVat: item.lineVat,
              lineGrandTotal: item.lineGrandTotal,
              branchCount: item.branchCount,
              lengthMeters: item.lengthMeters,
              weightKg: item.weightKg,
            })),
          },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: 'DRAFT',
              note: `کپی از پیش‌فاکتور ${source.number}`,
              changedById: user.id,
            },
          },
        },
      });
    });

    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'QUOTATION_DUPLICATE',
      entityType: 'quotation',
      entityId: created.id,
      summary: `کپی پیش‌فاکتور ${source.number} به شماره ${created.number}`,
      ipAddress: await getClientIp(),
    });

    revalidatePath('/invoices');
    revalidatePath('/dashboard');
    return { ok: true, message: `پیش‌فاکتور ${created.number} از سند قبلی ساخته شد.`, data: { id: created.id } };
  } catch (error) {
    console.error('duplicateQuotation failed', error);
    return fail('کپی پیش‌فاکتور با خطا مواجه شد.');
  }
}
