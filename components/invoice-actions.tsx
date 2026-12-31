'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { Copy, Download, Eye, ListChecks, Pencil, Share2, Trash2 } from 'lucide-react';
import { MoreMenu } from '@/components/ui/more-menu';
import {
  changeQuotationStatusAction,
  deleteQuotationAction,
  duplicateQuotationAction,
} from '@/actions/quotations';
import { initialActionState } from '@/lib/forms';
import { Modal } from '@/components/modal';
import { SubmitButton } from '@/components/submit-button';
import { STATUS_LABEL, STATUSES } from '@/lib/labels';
import { downloadInvoicePdf } from '@/lib/print-and-pdf';
import { InvoiceShareModal } from '@/components/invoice-share-modal';
import type { QuotationStatus } from '@prisma/client';

interface Props {
  id: string;
  documentNumber?: string;
  customerName?: string;
  issueDate?: string;
  status: QuotationStatus;
  canEdit: boolean;
  canDelete: boolean;
  /** list: ردیف جدول (مشاهده، ویرایش و منوی بیشتر) · detail: فقط منوی بیشتر کنار دکمه‌های اصلی صفحه */
  variant?: 'list' | 'detail';
}

export function InvoiceActions({
  id,
  documentNumber,
  customerName,
  issueDate,
  status,
  canEdit,
  canDelete,
  variant = 'list',
}: Props) {
  const router = useRouter();
  const [statusOpen, setStatusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [statusState, statusAction] = useActionState(changeQuotationStatusAction, initialActionState);
  const [duplicateState, duplicateAction] = useActionState(
    duplicateQuotationAction,
    initialActionState,
  );
  const [deleteState, deleteAction] = useActionState(deleteQuotationAction, initialActionState);
  const [dismissedStatus, setDismissedStatus] = useState(initialActionState);
  const [dismissedDelete, setDismissedDelete] = useState(initialActionState);

  const visibleStatusState = statusState !== dismissedStatus ? statusState : initialActionState;
  const visibleDeleteState = deleteState !== dismissedDelete ? deleteState : initialActionState;

  useEffect(() => {
    if (statusState.ok) {
      setStatusOpen(false);
      router.refresh();
    }
  }, [statusState, router]);

  useEffect(() => {
    if (deleteState.ok) {
      setDeleteOpen(false);
      router.refresh();
    }
  }, [deleteState, router]);

  useEffect(() => {
    if (duplicateState.ok) router.refresh();
  }, [duplicateState, router]);

  const downloadPdf = async () => {
    setPdfError('');
    setDownloadingPdf(true);
    try {
      const res = await downloadInvoicePdf(id, documentNumber ?? id, 'A4', {
        customerName,
        issueDate,
      });
      if (!res.ok && !res.canceled && res.error) {
        setPdfError(res.error);
      }
    } finally {
      setDownloadingPdf(false);
    }
  };

  const compact = variant === 'detail';

  return (
    <div className="row-actions">
      {!compact && (
        <Link href={`/invoices/${id}`} className="btn btn-ghost btn-sm btn-icon" title="مشاهده سند" aria-label="مشاهده سند">
          <Eye className="h-4 w-4" />
        </Link>
      )}

      {!compact && canEdit && (
        <Link href={`/invoices/${id}/edit`} className="btn btn-ghost btn-sm btn-icon" title="ویرایش" aria-label="ویرایش">
          <Pencil className="h-4 w-4" />
        </Link>
      )}

      <MoreMenu label={compact ? 'گزینه‌های بیشتر' : 'بیشتر'} showLabel={compact}>
        {!compact && (
          <>
            <button type="button" role="menuitem" className="menu-item" onClick={() => void downloadPdf()} disabled={downloadingPdf}>
              <Download />
              ذخیره PDF
            </button>
            <button type="button" role="menuitem" className="menu-item" onClick={() => setShareOpen(true)}>
              <Share2 />
              ارسال / اشتراک‌گذاری
            </button>
          </>
        )}
        <form action={duplicateAction}>
          <input type="hidden" name="id" value={id} />
          <button type="submit" role="menuitem" className="menu-item">
            <Copy />
            کپی به سند جدید
          </button>
        </form>
        <button
          type="button"
          role="menuitem"
          className="menu-item"
          onClick={() => {
            setDismissedStatus(statusState);
            setStatusOpen(true);
          }}
        >
          <ListChecks />
          تغییر وضعیت
        </button>
        {canDelete && (
          <>
            <div className="menu-sep" />
            <button
              type="button"
              role="menuitem"
              className="menu-item menu-item-danger"
              onClick={() => {
                setDismissedDelete(deleteState);
                setDeleteOpen(true);
              }}
            >
              <Trash2 />
              حذف
            </button>
          </>
        )}
      </MoreMenu>

      {duplicateState.message && !duplicateState.ok && (
        <span className="text-[10px] text-danger">{duplicateState.message}</span>
      )}
      {pdfError && <span className="text-[10px] text-danger">{pdfError}</span>}

      <Modal open={statusOpen} title="تغییر وضعیت پیش‌فاکتور" onClose={() => setStatusOpen(false)}>
        <form action={statusAction} className="space-y-3">
          <input type="hidden" name="id" value={id} />
          {visibleStatusState.message && (
            <div
              className={`rounded-lg border p-2.5 text-xs ${
                visibleStatusState.ok
                  ? 'alert-success'
                  : 'alert-danger'
              }`}
            >
              {visibleStatusState.message}
            </div>
          )}
          <div>
            <label className="label" htmlFor={`status-${id}`}>
              وضعیت جدید
            </label>
            <select
              id={`status-${id}`}
              name="status"
              className="select"
              defaultValue={status === 'EXPIRED' ? 'SENT' : status}
            >
              {STATUSES.map((item) => (
                <option key={item} value={item}>
                  {STATUS_LABEL[item]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`note-${id}`}>
              یادداشت (اختیاری)
            </label>
            <input id={`note-${id}`} name="note" className="input" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setStatusOpen(false)}>
              انصراف
            </button>
            <SubmitButton className="btn btn-primary">ثبت وضعیت</SubmitButton>
          </div>
        </form>
      </Modal>

      <Modal open={deleteOpen} title="حذف پیش‌فاکتور" onClose={() => setDeleteOpen(false)}>
        <form action={deleteAction} className="space-y-4">
          <input type="hidden" name="id" value={id} />
          {visibleDeleteState.message && (
            <div className="alert alert-danger">
              {visibleDeleteState.message}
            </div>
          )}
          <p className="text-sm leading-relaxed">
            حذف پیش‌فاکتور قابل بازگشت نیست و تاریخچه وضعیت آن نیز پاک می‌شود. برای حفظ سوابق بهتر است
            وضعیت سند را «لغوشده» ثبت کنید.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setDeleteOpen(false)}>
              انصراف
            </button>
            <SubmitButton className="btn btn-danger">حذف نهایی</SubmitButton>
          </div>
        </form>
      </Modal>

      <InvoiceShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        quotationId={id}
        documentNumber={documentNumber ?? id}
        customerName={customerName}
        issueDate={issueDate}
      />
    </div>
  );
}
