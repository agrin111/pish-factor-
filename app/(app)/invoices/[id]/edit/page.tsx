import { notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { InvoiceEditor } from '@/components/invoice-editor';
import { formatJalali } from '@/lib/jalali';
import { editorDefaults, loadEditorLists } from '@/lib/editor-data';
import { readContracting } from '@/lib/official-document';

export const dynamic = 'force-dynamic';

const str = (value: { toString(): string } | null | undefined) =>
  value === null || value === undefined ? '' : value.toString();

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const company = await getCompanySettings();

  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: { items: { orderBy: { rowIndex: 'asc' } }, payments: { orderBy: { rowIndex: 'asc' } } },
  });

  if (!quotation) notFound();

  const canEdit =
    user.role === 'ADMIN' ||
    (quotation.createdById === user.id && !['APPROVED', 'CANCELLED'].includes(quotation.status));

  if (!canEdit) redirect(`/invoices/${id}`);

  const { customers, productMemory, bankAccounts } = await loadEditorLists();

  return (
    <InvoiceEditor
      customers={customers}
      productMemory={productMemory}
      bankAccounts={bankAccounts}
      defaults={editorDefaults(company)}
      existing={{
        id: quotation.id,
        number: quotation.number,
        buyer: {
          customerId: quotation.customerId,
          name: quotation.customerName,
          economicCode: quotation.customerEconomicCode ?? '',
          nationalId: quotation.customerNationalId ?? '',
          province: quotation.customerProvince ?? '',
          county: quotation.customerCounty ?? '',
          city: quotation.customerCity ?? '',
          postalCode: quotation.customerPostalCode ?? '',
          address: quotation.customerAddress ?? '',
          phone: quotation.customerPhone ?? '',
          mobile: quotation.customerMobile ?? '',
        },
        docType: quotation.docType,
        saleType: quotation.saleType,
        issueDateLabel: formatJalali(quotation.issueDate),
        validDays: quotation.validDays,
        status: quotation.status,
        currency: quotation.currency,
        includeVat: quotation.includeVat,
        vatRate: quotation.vatRate.toString(),
        transportCost: quotation.transportCost.toString(),
        discountAmount: quotation.discountAmount.toString(),
        paymentTerms: quotation.paymentTerms,
        deliveryTerms: quotation.deliveryTerms,
        notes: quotation.notes,
        letterheadType: quotation.letterheadType,
        bankAccountId: quotation.bankAccountId,
        payments: quotation.payments.map((p) => ({
          paidAt: p.paidAt ?? '',
          amount: p.amount.toString(),
          note: p.note ?? '',
        })),
        contracting: readContracting(quotation.contracting),
        items: quotation.items.map((item) => {
          const qtyNum = Number(item.quantity.toString());
          const rowWeightNum = Number(item.weightKg.toString());
          const unitWeight =
            item.unit === 'KILOGRAM'
              ? '1'
              : item.unit === 'TON'
                ? '1000'
                : qtyNum > 0
                  ? String(Math.round((rowWeightNum / qtyNum) * 1000) / 1000)
                  : '0';
          // شرح‌های قدیمی که مشخصات/سایز جدا داشتند در یک شرح ادغام می‌شوند.
          const productName = [item.productName, item.specs, item.size]
            .filter((part) => part && String(part).trim())
            .join(' ');
          return {
            id: item.id,
            productName,
            unit: item.unit,
            quantity: item.quantity.toString(),
            unitPrice: item.unitPrice.toString(),
            lineDiscount: item.lineDiscount.toString(),
            branchCount: str(item.branchCount),
            lengthMeters: str(item.lengthMeters),
            weightKg: unitWeight,
            lineKind: item.lineKind,
            productCode: item.productCode ?? '',
            shipDate: item.shipDate ?? '',
            remark: item.remark ?? '',
          };
        }),
      }}
    />
  );
}
