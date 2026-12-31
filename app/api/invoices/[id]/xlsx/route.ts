import { getClientIp, getSessionUser } from '@/lib/auth';
import { getCompanySettings } from '@/lib/settings';
import { buildOfficialDocument } from '@/lib/official-document';
import { officialWorkbookBuffer } from '@/lib/excel-export';
import { loadQuotationForOutput, parseRevisionParam } from '@/lib/quotation-output';
import { buildInvoicePdfFileName } from '@/lib/pdf-filename';
import { DOC_TYPE_LABEL } from '@/lib/labels';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** خروجی اکسل سند در قالب برگهٔ «پیش فاکتور رسمی» */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  const { id } = await params;
  const url = new URL(request.url);
  const revisionNo = parseRevisionParam(url.searchParams.get('revision'));

  const loaded = await loadQuotationForOutput(id, user, revisionNo);
  if (!loaded.ok) return new Response(loaded.message, { status: loaded.status });
  const { quotation } = loaded;

  try {
    const company = await getCompanySettings();
    const buffer = await officialWorkbookBuffer(buildOfficialDocument(quotation, company));
    const asciiNumber = quotation.number.replace(/[^A-Za-z0-9._-]/g, '_') || quotation.id;
    const asciiFallback = `invoice-${asciiNumber}${revisionNo ? `-r${revisionNo}` : ''}.xlsx`;
    const utf8FileName = buildInvoicePdfFileName({
      customerName: quotation.customerName,
      issueDate: quotation.issueDate,
      documentNumber: quotation.number,
    }).replace(/\.pdf$/, revisionNo ? ` - نسخه ${revisionNo}.xlsx` : '.xlsx');

    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'QUOTATION_XLSX',
      entityType: 'quotation',
      entityId: quotation.id,
      summary: `خروجی اکسل ${DOC_TYPE_LABEL[quotation.docType]} ${quotation.number}${revisionNo ? ` (نسخهٔ قبلی ${revisionNo})` : ''}`,
      ipAddress: await getClientIp(),
    });

    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8FileName)}`,
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('xlsx export failed', error);
    return new Response('تهیهٔ فایل اکسل با خطا مواجه شد.', { status: 500 });
  }
}
