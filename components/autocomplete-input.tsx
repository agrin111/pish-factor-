'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AutocompleteOption {
  key: string;
  label: string;
  hint?: string;
}

interface AutocompleteInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** پیشنهادها برای متن فعلی (والد فیلتر و مرتب می‌کند) */
  options: AutocompleteOption[];
  onPick: (key: string) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  ariaLabel?: string;
  /** نمایش پیشنهادها حتی وقتی کادر خالی است (پرکاربردترین‌ها) */
  showOnEmpty?: boolean;
  /** برای پیمایش صفحه‌کلید در جدول اقلام */
  dataRow?: number;
  dataCol?: string;
}

/**
 * کادر متنی با فهرست پیشنهاد (مثل حافظهٔ کالا و مشتری).
 * متن آزاد همیشه پذیرفته می‌شود؛ انتخاب پیشنهاد فقط فیلدهای مرتبط را پر می‌کند.
 * فهرست در portal و با موقعیت ثابت رسم می‌شود تا داخل جدول‌های اسکرول‌دار بریده نشود.
 */
export function AutocompleteInput({
  id,
  value,
  onChange,
  options,
  onPick,
  placeholder,
  className = 'input',
  required,
  ariaLabel,
  showOnEmpty = false,
  dataRow,
  dataCol,
}: AutocompleteInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const visible = open && options.length > 0 && (showOnEmpty || value.trim().length > 0);

  useLayoutEffect(() => {
    if (!visible) return;
    const update = () => {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setRect({ top: r.bottom + 2, left: r.left, width: Math.max(r.width, 260) });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [visible, value]);

  useEffect(() => {
    setActive(0);
  }, [value]);

  const pick = (key: string) => {
    onPick(key);
    setOpen(false);
  };

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        className={className}
        value={value}
        placeholder={placeholder}
        required={required}
        aria-label={ariaLabel}
        data-row={dataRow}
        data-col={dataCol}
        aria-autocomplete="list"
        aria-expanded={visible}
        autoComplete="off"
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(event) => {
          if (!visible) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActive((current) => Math.min(options.length - 1, current + 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive((current) => Math.max(0, current - 1));
          } else if (event.key === 'Enter') {
            event.preventDefault();
            const option = options[active];
            if (option) pick(option.key);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {mounted && visible && rect
        ? createPortal(
            <ul
              role="listbox"
              className="fixed z-[999] max-h-72 overflow-auto rounded-lg border border-line bg-surface py-1 text-xs shadow-2xl"
              style={{ top: rect.top, left: rect.left, width: rect.width }}
            >
              {options.map((option, index) => (
                <li
                  key={option.key}
                  role="option"
                  aria-selected={index === active}
                  className={`cursor-pointer px-3 py-1.5 ${
                    index === active ? 'bg-surface-2 text-accent-600' : 'hover:bg-surface-2'
                  }`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pick(option.key);
                  }}
                  onMouseEnter={() => setActive(index)}
                >
                  <div className="font-semibold">{option.label}</div>
                  {option.hint ? <div className="muted mt-0.5 text-[10px]">{option.hint}</div> : null}
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </>
  );
}
