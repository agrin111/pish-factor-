'use client';

import { MoreHorizontal } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * منوی «بیشتر» برای پنهان کردن گزینه‌های کم‌کاربرد.
 * فهرست در portal و با موقعیت ثابت رسم می‌شود تا داخل جدول‌های اسکرول‌دار بریده نشود.
 * فرزندان می‌توانند دکمه، لینک یا فرم با کلاس `menu-item` باشند؛ کلیک روی هر آیتم منو را می‌بندد.
 */
export function MoreMenu({
  children,
  label = 'بیشتر',
  showLabel = false,
  className,
  buttonClassName,
  align = 'end',
}: {
  children: ReactNode;
  label?: string;
  showLabel?: boolean;
  className?: string;
  buttonClassName?: string;
  /** end = لبهٔ چپ منو با لبهٔ چپ دکمه (در RTL، منو به سمت داخل صفحه باز می‌شود) */
  align?: 'start' | 'end';
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => setMounted(true), []);

  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const button = buttonRef.current;
      const panel = panelRef.current;
      if (!button) return;
      const r = button.getBoundingClientRect();
      const width = panel?.offsetWidth ?? 220;
      const height = panel?.offsetHeight ?? 200;
      let left = align === 'end' ? r.left : r.right - width;
      left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
      let top = r.bottom + 6;
      if (top + height > window.innerHeight - 8 && r.top - height - 6 > 8) top = r.top - height - 6;
      setPos({ top, left });
    };
    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = Array.from(
          panelRef.current?.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)') ?? [],
        );
        if (items.length === 0) return;
        event.preventDefault();
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === 'ArrowDown'
            ? items[(index + 1) % items.length]
            : items[(index - 1 + items.length) % items.length];
        next.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={['relative inline-flex', className].filter(Boolean).join(' ')}>
      <button
        ref={buttonRef}
        type="button"
        className={
          buttonClassName ??
          (showLabel ? 'btn btn-secondary' : 'btn btn-ghost btn-sm btn-icon')
        }
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((current) => !current)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        {showLabel ? <span>{label}</span> : null}
      </button>
      {mounted && open
        ? createPortal(
            <div
              ref={panelRef}
              role="menu"
              dir="rtl"
              className="menu-panel fixed z-[60]"
              style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
              onClick={(event) => {
                const target = event.target as HTMLElement;
                // بستن منو بعد از انتخاب؛ دکمه‌های submit فرم را هم پس از ارسال می‌بندد
                if (target.closest('.menu-item') && !target.closest('[data-keep-open]')) {
                  window.setTimeout(close, 0);
                }
              }}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
