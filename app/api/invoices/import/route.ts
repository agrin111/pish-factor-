import ExcelJS from 'exceljs';
import { getSessionUser } from '@/lib/auth';
import { ExcelImportError, parseOfficialWorkbook } from '@/lib/excel-import';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * پیش‌نمایش ورود از اکسل: فایل خوانده و تجزیه می‌شود؛ چیزی ذخیره نمی‌شود.
 * ساخت سند پس از تأیید کاربر با همان اکشن ذخیرهٔ سند انجام می‌شود.
 */
export async function POST(request: Request) {
  await getSessionUser();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ ok: false, error: 'فایل دریافت نشد.' }, { status: 400 });
  }
  const file = form.get('file');
  const sheet = String(form.get('sheet') ?? '') || undefined;
  if (!(file instanceof Blob) || file.size === 0) {
    return Response.json({ ok: false, error: 'یک فایل اکسل (.xlsx) انتخاب کنید.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ ok: false, error: 'حجم فایل بیش از حد مجاز است.' }, { status: 400 });
  }

  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const result = parseOfficialWorkbook(wb, sheet);
    return Response.json({ ok: true, result });
  } catch (error) {
    if (error instanceof ExcelImportError) {
      // فهرست برگه‌ها را برمی‌گردانیم تا کاربر برگهٔ دیگری را انتخاب کند.
      let sheetNames: string[] = [];
      try {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await file.arrayBuffer());
        sheetNames = wb.worksheets.map((ws) => ws.name);
      } catch {
        /* ignore */
      }
      return Response.json({ ok: false, error: error.message, sheetNames }, { status: 422 });
    }
    console.error('excel import failed', error);
    return Response.json(
      { ok: false, error: 'فایل اکسل خوانده نشد. فقط فایل‌های .xlsx پشتیبانی می‌شوند.' },
      { status: 400 },
    );
  }
}
