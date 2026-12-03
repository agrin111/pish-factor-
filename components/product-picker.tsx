'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import { formatNumber, formatPersianText, toPersianDigits } from '@/lib/format';

export interface ProductPickerOption {
  id: string;
  name: string;
  sku: string;
  categoryName?: string | null;
  categorySortOrder?: number | null;
  /** تعداد دفعات استفادهٔ کالا در پیش‌فاکتورها (برای فهرست پرتقاضا) */
  usageCount?: number | null;
}

interface ProductPickerProps {
  products: ProductPickerOption[];
  value: string;
  onChange: (productId: string) => void;
  ariaLabel?: string;
}

const ALL_CATEGORIES = '__all__';
const POPULAR_KEY = '__popular__';
const POPULAR_LABEL = 'پرتقاضا';
const UNCATEGORIZED = 'بدون دسته';
const GROUP_LIMIT = 20;
const CATEGORY_LIMIT = 150;
const SEARCH_LIMIT = 60;
const POPULAR_LIMIT = 12;
const RECENT_LIMIT = 8;
const RECENT_STORAGE_KEY = 'agrin:recent-products';

const categoryOf = (product: ProductPickerOption) => product.categoryName?.trim() || UNCATEGORIZED;

export function ProductPicker({ products, value, onChange, ariaLabel }: ProductPickerProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  // آخرین انتخاب‌های همین دستگاه تا حتی بدون سابقهٔ پیش‌فاکتور هم کالای
  // پرکاربرد بالای فهرست باشد و کاربر مجبور به جستجو/گردش نشود.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      setRecentIds(
        parsed.filter((id): id is string => typeof id === 'string').slice(0, RECENT_LIMIT),
      );
    } catch {
      /* ذخیره‌سازی محلی در دسترس نیست */
    }
  }, []);

  const selected = value ? products.find((product) => product.id === value) : undefined;

  // دسته‌های پرکالا اول می‌آیند تا کاربر برای رسیدن به کالاهای پرکاربرد
  // مجبور به گردش در انتهای فهرست نباشد.
  const categories = useMemo(() => {
    const count = new Map<string, number>();
    const order = new Map<string, number>();
    for (const product of products) {
      const name = categoryOf(product);
      count.set(name, (count.get(name) ?? 0) + 1);
      if (!order.has(name)) order.set(name, product.categorySortOrder ?? 0);
    }
    return [...count.keys()].sort(
      (a, b) =>
        (count.get(b) ?? 0) - (count.get(a) ?? 0) ||
        (order.get(a) ?? 0) - (order.get(b) ?? 0) ||
        a.localeCompare(b, 'fa'),
    );
  }, [products]);

  /** کالاهای پرتقاضا: بیشترین استفاده در پیش‌فاکتورها + آخرین انتخاب‌های کاربر */
  const popular = useMemo(() => {
    const byId = new Map(products.map((product) => [product.id, product]));
    const picked: ProductPickerOption[] = [];
    const seen = new Set<string>();
    const add = (product: ProductPickerOption | undefined) => {
      if (!product || seen.has(product.id) || picked.length >= POPULAR_LIMIT) return;
      seen.add(product.id);
      picked.push(product);
    };

    for (const id of recentIds) add(byId.get(id));
    const rated = products
      .filter((product) => (product.usageCount ?? 0) > 0)
      .sort(
        (a, b) =>
          (b.usageCount ?? 0) - (a.usageCount ?? 0) || a.name.localeCompare(b.name, 'fa'),
      );
    for (const product of rated) add(product);

    if (picked.length === 0) {
      // نصب تازه و بدون سابقه: از پرجمعیت‌ترین دسته‌ها چند کالا پیشنهاد می‌شود.
      const sizeByCategory = new Map<string, number>();
      for (const product of products) {
        const name = categoryOf(product);
        sizeByCategory.set(name, (sizeByCategory.get(name) ?? 0) + 1);
      }
      for (const [name] of [...sizeByCategory.entries()].sort((a, b) => b[1] - a[1])) {
        for (const product of products.filter((item) => categoryOf(item) === name).slice(0, 2)) {
          add(product);
        }
        if (picked.length >= POPULAR_LIMIT) break;
      }
    }
    return picked;
  }, [products, recentIds]);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return products.filter((product) => {
      if (
        category !== ALL_CATEGORIES &&
        category !== POPULAR_KEY &&
        categoryOf(product) !== category
      )
        return false;
      if (!term) return true;
      return (
        product.name.toLowerCase().includes(term) || product.sku.toLowerCase().includes(term)
      );
    });
  }, [products, query, category]);

  const groups = useMemo(() => {
    const searching = query.trim().length > 0;
    const showPopular =
      popular.length > 0 &&
      (category === POPULAR_KEY || (category === ALL_CATEGORIES && !searching));
    const popularGroup = showPopular
      ? [{ key: POPULAR_KEY, name: POPULAR_LABEL, total: popular.length, items: popular }]
      : [];

    if (category === POPULAR_KEY) {
      const term = query.trim().toLowerCase();
      const items = term
        ? popular.filter(
            (product) =>
              product.name.toLowerCase().includes(term) ||
              product.sku.toLowerCase().includes(term),
          )
        : popular;
      return items.length > 0
        ? [{ key: POPULAR_KEY, name: POPULAR_LABEL, total: items.length, items }]
        : [];
    }
    if (category !== ALL_CATEGORIES) {
      return [
        {
          key: category,
          name: category,
          total: matches.length,
          items: matches.slice(0, searching ? SEARCH_LIMIT : CATEGORY_LIMIT),
        },
      ];
    }
    const limit = searching ? SEARCH_LIMIT : GROUP_LIMIT;
    const categoryGroups = categories
      .map((name) => {
        const items = matches.filter((product) => categoryOf(product) === name);
        return { key: name, name, total: items.length, items: items.slice(0, limit) };
      })
      .filter((group) => group.total > 0);
    return [...popularGroup, ...categoryGroups];
  }, [matches, category, categories, query, popular]);

  const openPicker = () => {
    setQuery('');
    setCategory(ALL_CATEGORIES);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    searchRef.current?.focus();

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', handleKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const pick = (productId: string) => {
    const next = [productId, ...recentIds.filter((id) => id !== productId)].slice(
      0,
      RECENT_LIMIT,
    );
    setRecentIds(next);
    try {
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ذخیره‌سازی محلی در دسترس نیست */
    }
    onChange(productId);
    setOpen(false);
  };

  const chipClass = (active: boolean) =>
    `whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
      active
        ? 'border-accent-600 bg-accent-600 font-semibold text-white'
        : 'border-line bg-surface text-steel-700 hover:border-accent-600 hover:text-accent-600'
    }`;

  return (
    <>
      <div className="relative">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => (open ? setOpen(false) : openPicker())}
          className="input flex w-full items-center justify-between gap-1 !py-1.5 text-xs"
          aria-haspopup="dialog"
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
            dir="rtl"
            className="fixed inset-0 z-[999] flex items-start justify-center bg-black/40 p-3 sm:p-4"
            style={{ paddingTop: '6vh' }}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={ariaLabel ?? 'انتخاب کالا از کاتالوگ'}
              className="flex max-h-[78vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
                <span className="text-xs font-semibold">انتخاب کالا از کاتالوگ</span>
                <button
                  type="button"
                  className="rounded p-1 text-steel-400 hover:text-danger-600"
                  onClick={() => setOpen(false)}
                  aria-label="بستن انتخاب کالا"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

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

              <div className="flex gap-1 overflow-x-auto border-b border-line px-2 py-1.5">
                <button
                  type="button"
                  className={chipClass(category === ALL_CATEGORIES)}
                  onClick={() => setCategory(ALL_CATEGORIES)}
                >
                  همه
                </button>
                {popular.length > 0 && (
                  <button
                    type="button"
                    className={chipClass(category === POPULAR_KEY)}
                    onClick={() => setCategory(POPULAR_KEY)}
                  >
                    {POPULAR_LABEL}
                  </button>
                )}
                {categories.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={chipClass(category === name)}
                    onClick={() => setCategory(name)}
                  >
                    {formatPersianText(name)}
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto" role="listbox">
                {groups.length === 0 ? (
                  <p className="muted px-3 py-4 text-center text-xs">کالایی با این عبارت پیدا نشد.</p>
                ) : (
                  groups.map((group) => (
                    <div key={group.key}>
                      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y border-line bg-surface-2 px-3 py-1 text-[10px] font-semibold text-steel-600 first:border-t-0">
                        <span>
                          {formatPersianText(group.name)} ·{' '}
                          <span className="numeric">{formatNumber(group.total, 0)}</span> کالا
                        </span>
                        {group.total > group.items.length && (
                          <button
                            type="button"
                            className="shrink-0 text-accent-600 hover:underline"
                            onClick={() => setCategory(group.name)}
                          >
                            نمایش همه
                          </button>
                        )}
                      </div>
                      {group.items.map((product) => (
                        <button
                          key={product.id}
                          type="button"
                          role="option"
                          aria-selected={product.id === value}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => pick(product.id)}
                          className={`block w-full border-b border-line/60 px-3 py-2 text-right text-xs last:border-0 hover:bg-surface-2 ${
                            product.id === value ? 'bg-surface-2 font-semibold' : ''
                          }`}
                        >
                          <span className="block truncate">{formatPersianText(product.name)}</span>
                          <span className="muted numeric mt-0.5 block text-[10px]" dir="ltr">
                            {toPersianDigits(product.sku)}
                            {group.key === POPULAR_KEY && (
                              <span className="mr-2 font-sans" dir="rtl">
                                {formatPersianText(categoryOf(product))}
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </div>

              <div className="muted numeric border-t border-line px-3 py-1.5 text-[10px]">
                {formatNumber(matches.length, 0)} نتیجه در{' '}
                {formatNumber(groups.length, 0)} دسته — برای دیدن بقیهٔ کالاهای هر دسته، روی نام
                دسته بزنید.
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
