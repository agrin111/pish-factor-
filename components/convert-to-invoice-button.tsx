'use client';

import { useActionState, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileCheck2 } from 'lucide-react';
import { convertToInvoiceAction } from '@/actions/quotations';
import { initialActionState } from '@/lib/forms';
import { Modal } from '@/components/modal';
import { SubmitButton } from '@/components/submit-button';

/** «تبدیل به فاکتور فروش» — همان شماره حفظ می‌شود و نسخهٔ پیش‌فاکتور در تاریخچه می‌ماند. */
export function ConvertToInvoiceButton({ id, number }: { id: string; number: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(convertToInvoiceAction, initialActionState);

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state, router]);

  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
        <FileCheck2 className="h-4 w-4" />
        تبدیل به فاکتور فروش
      </button>
      <Modal open={open} title="تبدیل به فاکتور فروش" onClose={() => setOpen(false)}>
        <form action={action} className="space-y-3 text-sm">
          <input type="hidden" name="id" value={id} />
          <p>
            پیش فاکتور <span dir="ltr">{number}</span> با همین شماره به «فاکتور فروش» تبدیل می‌شود. نسخهٔ
            فعلی پیش فاکتور در «نسخه‌های قبلی» نگه داشته می‌شود.
          </p>
          {state.message && !state.ok && <div className="alert alert-danger">{state.message}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
              انصراف
            </button>
            <SubmitButton className="btn btn-primary">تبدیل کن</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
