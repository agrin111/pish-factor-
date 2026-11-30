import { ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { PageHeader } from '@/components/ui/page-header';
import { formatNumber } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function ActivityPage() {
  await requireUser();

  const logs = await prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 300 });
  const timeFormat = new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="تاریخچه فعالیت"
        description="همه عملیات مهم سامانه (صدور سند، تغییر وضعیت، حذف، تغییر قیمت و پشتیبان) به‌صورت خودکار ثبت می‌شود."
      />

      <div className="card">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent-600" />
            <h2 className="section-title">آخرین رویدادها</h2>
          </div>
          <span className="muted numeric text-[11px]">
            {formatNumber(logs.length, 0)} رکورد
          </span>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>زمان</th>
                <th>کاربر</th>
                <th>نوع رویداد</th>
                <th>شرح</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted py-8 text-center text-xs">
                    هنوز رویدادی ثبت نشده است.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td className="numeric whitespace-nowrap text-xs">
                      {timeFormat.format(log.createdAt)}
                    </td>
                    <td className="text-xs">{log.actorName}</td>
                    <td>
                      <span className="badge badge-gray !text-[10px]" dir="ltr">
                        {log.action}
                      </span>
                    </td>
                    <td className="text-xs">{log.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
