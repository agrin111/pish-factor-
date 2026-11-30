'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import { formatNumber, formatPersianText, toPersianDigits } from '@/lib/format';

export interface ProductPickerOption {
  id: string;
  name: string;
  sku: string;
}

interface ProductPickerProps {
  products: ProductPickerOption[];
  value: string;
  onChange: (productId: string) => void;
  ariaLabel?: string;
}

const MAX_RESULTS = 80;

export function ProductPicker({ products, value, onChange, ariaLabel }: ProductPickerProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState({ top: 0, left: 0, width: 320 });

  const selected = value ? products.find((product) => product.id === value) : undefined;

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    const base = term
      ? products.filter(
          (product) =>
            product.name.toLowerCase().includes(term) || product.sku.toLowerCase().includes(term),
        )
      : products;
    return base.slice(0, MAX_RESULTS);
  }, [products, query]);

  const openPicker = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.max(300, Math.min(380, window.innerWidth - 24));
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const spaceBelow = window.innerHeight - rect.bottom;
      const estimatedHeight = 300;
      const top = spaceBelow < estimatedHeight ? Math.max(12, rect.top - estimatedHeight - 6) : rect.bottom + 6;
      setPosition({ top, left, width });
    }
    setQuery('');
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const close = () => setOpen(false);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  const pick = (productId: string) => {
    onChange(productId);
    setOpen(false);
  };

  return (
    <>
      <div className="relative">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => (open ? setOpen(false) : openPicker())}
          className="input flex w-full items-center justify-between gap-1 !py-1.5 text-xs"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel ?? 'انتخاب کالا از کاتالوگ'}
        >
          <span className={`truncate ${selected ? '' : 'text-steel-400'}`}>
            {selected ? formatPersianText(selected.name) : '— انتخاب از کاتالوگ —'}
          </span>
          <span className="flex shrink-0 items-center gap-0.5">
            {selected && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="حذف انتخاب کالا"
                className="rounded p-0.5 text-steel-400 hover:text-danger-600"
                onClick={(event) => {
                  event.stopPropagation();
                  onChange('');
                }}
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronDown className="h-3 w-3 text-steel-400" />
          </span>
        </button>
      </div>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="fixed z-[999] overflow-hidden rounded-lg border border-line bg-surface shadow-xl"
            style={{ top: position.top, left: position.left, width: position.width }}
          >
            <div className="relative border-b border-line p-2">
              <Search className="pointer-events-none absolute right-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-steel-400" />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="input !py-1.5 pr-8 text-xs"
                placeholder="جستجوی نام کالا یا کد..."
                aria-label="جستجوی کالا در کاتالوگ"
              />
            </div>

            <div className="max-h-[280px] overflow-y-auto" role="listbox">
              {matches.length === 0 ? (
                <p className="muted px-3 py-4 text-center text-xs">کالایی با این عبارت پیدا نشد.</p>
              ) : (
                matches.map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    role="option"
                    aria-selected={product.id === value}
                    onClick={() => pick(product.id)}
                    className={`block w-full border-b border-line/60 px-3 py-2 text-right text-xs last:border-0 hover:bg-surface-2 ${
                      product.id === value ? 'bg-surface-2 font-semibold' : ''
                    }`}
                  >
                    <span className="block truncate">{formatPersianText(product.name)}</span>
                    <span className="muted numeric mt-0.5 block text-[10px]" dir="ltr">
                      {toPersianDigits(product.sku)}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="muted numeric border-t border-line px-3 py-1.5 text-[10px]">
              {formatNumber(matches.length, 0)}
              {matches.length === MAX_RESULTS ? ` از ${formatNumber(products.length, 0)}` : ''} نتیجه —
              برای دیدن بقیه، جستجو را دقیق‌تر کنید.
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
