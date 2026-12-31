import { getClientIp, getSessionUser } from '@/lib/auth';
import { loadQuotationForOutput, parseRevisionParam } from '@/lib/quotation-output';
import { DOC_TYPE_LABEL } from '@/lib/labels';
import { getCompanySettings } from '@/lib/settings';
import { renderQuotationPdf } from '@/lib/pdf';
import { buildInvoicePdfFileName } from '@/lib/pdf-filename';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) return new Response('برای دریافت فایل باید وارد سامانه شوید.', { status: 401 });

  const { id } = await params;
  const url = new URL(request.url);
  const paperSize = url.searchParams.get('paper') === 'A5' ? 'A5' : 'A4';

  const revisionNo = parseRevisionParam(url.searchParams.get('revision'));
  const loaded = await loadQuotationForOutput(id, user, revisionNo);
  if (!loaded.ok) return new Response(loaded.message, { status: loaded.status });
  const { quotation } = loaded;

  const company = await getCompanySettings();

  try {
    const pdf = await renderQuotationPdf(quotation, company, { paperSize });
    const asciiNumber = quotation.number.replace(/[^A-Za-z0-9._-]/g, '_') || quotation.id;
    const asciiFallback = `invoice-${asciiNumber}${revisionNo ? `-r${revisionNo}` : ''}-${paperSize}.pdf`;
    const utf8FileName = buildInvoicePdfFileName({
      customerName: quotation.customerName,
      issueDate: quotation.issueDate,
      documentNumber: quotation.number,
      paperSize,
    }).replace(/\.pdf$/, revisionNo ? ` - نسخه ${revisionNo}.pdf` : '.pdf');

    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'QUOTATION_PDF',
      entityType: 'quotation',
      entityId: quotation.id,
      summary: `دریافت PDF ${DOC_TYPE_LABEL[quotation.docType]} ${quotation.number}${revisionNo ? ` (نسخهٔ قبلی ${revisionNo})` : ''} (${paperSize})`,
      ipAddress: await getClientIp(),
    });

    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8FileName)}`,
        'Content-Length': String(pdf.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('pdf generation failed', error);
    return new Response('تولید فایل PDF با خطا مواجه شد.', { status: 500 });
  }
}
