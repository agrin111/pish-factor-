import { getSessionUser } from '@/lib/auth';
import { buildCategoryReport } from '@/lib/category-report';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * گزارش تشخیصی دسته‌بندی کالاها به صورت فایل متنی.
 * فقط مدیر سیستم می‌تواند آن را دریافت کند.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user || user.role !== 'ADMIN') {
    return new Response('دسترسی غیرمجاز', { status: 403 });
  }

  try {
    const report = await buildCategoryReport();
    return new Response(report.text, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${report.fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('category report failed', error);
    return new Response('تهیهٔ گزارش دسته‌بندی با خطا مواجه شد.', { status: 500 });
  }
}
