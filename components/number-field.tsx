'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toEnglishDigits, toPersianDigits } from '@/lib/format';

interface NumberFieldProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'type' | 'defaultValue' | 'dir'
  > {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  allowDecimal?: boolean;
  /** نمایش جداکنندهٔ هزارگان (٬) هنگام تایپ؛ مقدار واقعی بدون جداکننده می‌ماند. */
  grouped?: boolean;
}

const GROUP_SEPARATOR = '٬';

/** رشتهٔ عددی لاتین را برای نمایش فارسی (و در صورت نیاز با جداکنندهٔ هزارگان) آماده می‌کند. */
function toDisplay(latin: string, grouped: boolean): string {
  if (!grouped) return toPersianDigits(latin);
  const [whole, ...rest] = latin.split('.');
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR);
  const text = rest.length > 0 ? `${groupedWhole}.${rest.join('')}` : groupedWhole;
  return toPersianDigits(text);
}

/** تعداد نویسه‌های معنادار (رقم و ممیز) پیش از مکان‌نما */
function countSignificant(text: string): number {
  return toEnglishDigits(text).replace(/[^\d.]/g, '').length;
}

/** مکان‌نما را بعد از همان تعداد نویسهٔ معنادار در متن قالب‌بندی‌شده قرار می‌دهد. */
function caretFor(display: string, significant: number): number {
  if (significant <= 0) return 0;
  let seen = 0;
  const latin = toEnglishDigits(display);
  for (let index = 0; index < latin.length; index += 1) {
    if (/[\d.]/.test(latin[index])) seen += 1;
    if (seen === significant) return index + 1;
  }
  return display.length;
}

/**
 * ورودی عددی با نمایش ارقام فارسی.
 * مقدار واقعی (state یا مقدار فرم) همیشه لاتین است تا محاسبه و ارسال به سرور
 * دقیق بماند؛ تنها چیزی که کاربر می‌بیند ارقام فارسی (و جداکنندهٔ هزارگان) است.
 */
export function NumberField({
  value,
  defaultValue,
  onValueChange,
  allowDecimal = true,
  grouped = false,
  className,
  ...rest
}: NumberFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const [text, setText] = useState(() => toDisplay(value ?? defaultValue ?? '', grouped));

  useEffect(() => {
    if (value !== undefined) setText(toDisplay(value, grouped));
  }, [value, grouped]);

  useLayoutEffect(() => {
    if (pendingCaret.current === null) return;
    const input = inputRef.current;
    if (input && document.activeElement === input) {
      input.setSelectionRange(pendingCaret.current, pendingCaret.current);
    }
    pendingCaret.current = null;
  }, [text]);

  const handleChange = (raw: string, caret: number | null) => {
    let latin = toEnglishDigits(raw).replace(/\s/g, '').replace(/٫/g, '.');
    latin = allowDecimal ? latin.replace(/[^\d.]/g, '') : latin.replace(/\D/g, '');
    if (allowDecimal) {
      const [whole, ...decimals] = latin.split('.');
      latin = decimals.length > 0 ? `${whole}.${decimals.join('')}` : whole;
    }
    const display = toDisplay(latin, grouped);
    if (grouped && caret !== null) {
      pendingCaret.current = caretFor(display, countSignificant(raw.slice(0, caret)));
    }
    setText(display);
    onValueChange?.(latin);
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      dir="ltr"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      className={className}
      value={text}
      onChange={(event) => handleChange(event.target.value, event.target.selectionStart)}
    />
  );
}
