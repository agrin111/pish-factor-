'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  ChevronDown,
  Download,
  FilePenLine,
  FileText,
  History,
  LayoutDashboard,
  Menu,
  Monitor,
  Moon,
  Package,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { UpdateToast } from '@/components/update-toast';
import type { Role } from '@prisma/client';
import { formatJalaliLong } from '@/lib/jalali';
import { formatNumber, formatPersianText, toPersianDigits } from '@/lib/format';
import type { DesktopUpdateState } from '@/types/desktop';

export interface ShellUser {
  id: string;
  fullName: string;
  username: string;
  role: Role;
}

interface AppShellProps {
  user: ShellUser;
  companyName: string;
  logoDataUrl?: string | null;
  counts: { invoices: number; customers: number; products: number };
  children: React.ReactNode;
}

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  count?: 'invoices' | 'customers' | 'products';
  adminOnly?: boolean;
};

/** منوی اصلی: فقط کارهای روزمره */
const NAV: NavItem[] = [
  { href: '/dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { href: '/invoices', label: 'پیش‌فاکتورها', icon: FileText, count: 'invoices' },
  { href: '/customers', label: 'مشتریان', icon: Users, count: 'customers' },
  { href: '/products', label: 'کالا و قیمت', icon: Package, count: 'products' },
  { href: '/reports', label: 'گزارش‌ها', icon: BarChart3 },
];

/** گزینه‌های کم‌کاربرد زیر «بیشتر» */
const MORE_NAV: NavItem[] = [
  { href: '/letterhead', label: 'سربرگ', icon: FilePenLine },
  { href: '/activity', label: 'تاریخچه فعالیت', icon: History },
  { href: '/settings', label: 'تنظیمات شرکت', icon: Building2, adminOnly: true },
];

const TITLES: Record<string, string> = {
  '/dashboard': 'داشبورد',
  '/invoices/new': 'صدور سند جدید',
  '/invoices/import': 'ورود از اکسل',
  '/invoices': 'پیش‌فاکتورها',
  '/letterhead': 'سربرگ',
  '/customers': 'مشتریان',
  '/products': 'کالا و قیمت',
  '/reports': 'گزارش‌ها',
  '/activity': 'تاریخچه فعالیت',
  '/settings': 'تنظیمات شرکت',
};

const UPDATE_BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded-lg bg-accent-400 px-2.5 py-1 text-[11px] font-semibold text-ink-950 transition-colors hover:bg-accent-300 disabled:opacity-60';

type ThemePref = 'light' | 'dark' | 'system';
const THEME_KEY = 'pishfactor-theme';
const THEME_LABEL: Record<ThemePref, string> = {
  light: 'حالت روشن',
  dark: 'حالت تیره',
  system: 'هماهنگ با ویندوز',
};

function readThemePref(): ThemePref {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    /* ذخیره‌سازی در دسترس نیست */
  }
  return 'system';
}

function applyTheme(pref: ThemePref) {
  const dark =
    pref === 'dark' ||
    (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ user, companyName, logoDataUrl, counts, children }: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopState, setDesktopState] = useState<DesktopUpdateState | null>(null);
  const isAdmin = user.role === 'ADMIN';
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const [theme, setTheme] = useState<ThemePref>('system');
  const [themeReady, setThemeReady] = useState(false);

  // پوسته: مقدار ذخیره‌شده پیش از رسم با اسکریپت layout اعمال شده؛ اینجا فقط همگام می‌شود.
  useEffect(() => {
    setTheme(readThemePref());
    setThemeReady(true);
  }, []);

  useEffect(() => {
    if (!themeReady) return;
    applyTheme(theme);
    if (theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme, themeReady]);

  const cycleTheme = useCallback(() => {
    setTheme((current) => {
      const next: ThemePref = current === 'light' ? 'dark' : current === 'dark' ? 'system' : 'light';
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        /* ذخیره‌سازی در دسترس نیست */
      }
      return next;
    });
  }, []);

  // میان‌برهای سراسری: Ctrl+K یا / جستجو، Alt+N سند جدید، Ctrl+Shift+L پوسته
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const code = event.code;
      if (mod && !event.shiftKey && (code === 'KeyK' || event.key.toLowerCase() === 'k')) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (mod && event.shiftKey && code === 'KeyL') {
        event.preventDefault();
        cycleTheme();
        return;
      }
      if (event.altKey && !mod && code === 'KeyN') {
        event.preventDefault();
        router.push('/invoices/new');
        return;
      }
      if (event.key === '/' && !mod && !event.altKey && !isTypingTarget(event.target)) {
        if (document.querySelector('[role="dialog"]')) return;
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cycleTheme, router]);

  const submitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const q = searchRef.current?.value.trim() ?? '';
    router.push(q ? `/invoices?q=${encodeURIComponent(q)}` : '/invoices');
    searchRef.current?.blur();
  };

  useEffect(() => {
    const bridge = window.pishfactorDesktop;
    if (!bridge?.isDesktop) return;
    let active = true;
    bridge
      .getUpdateState()
      .then((state) => {
        if (active) setDesktopState(state);
      })
      .catch(() => {});
    const unsubscribe = bridge.onUpdateState((state) => {
      if (active) setDesktopState(state);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleCheckUpdates = async () => {
    const bridge = window.pishfactorDesktop;
    if (!bridge) return;
    const next = await bridge.checkForUpdates();
    setDesktopState(next);
  };

  const title =
    Object.entries(TITLES).find(([path]) => pathname.startsWith(path))?.[1] ?? 'Aghrin PishFactor';

  const visibleMore = MORE_NAV.filter((item) => !item.adminOnly || isAdmin);
  const moreActive = visibleMore.some((item) => isActivePath(pathname, item.href));
  const [moreOpen, setMoreOpen] = useState(moreActive);
  useEffect(() => {
    if (moreActive) setMoreOpen(true);
  }, [moreActive]);

  const renderNavItem = (item: NavItem) => {
    const active = isActivePath(pathname, item.href);
    const Icon = item.icon;
    const count = item.count ? counts[item.count] : undefined;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setMobileOpen(false)}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] font-medium transition-colors ${
          active ? 'bg-white/[0.08] text-white' : 'text-steel-300 hover:bg-white/[0.04] hover:text-white'
        }`}
      >
        {active && (
          <span
            aria-hidden="true"
            className="absolute inset-y-2.5 right-0 w-[2px] rounded-full bg-accent-400"
          />
        )}
        <span className="flex items-center gap-3 whitespace-nowrap">
          <Icon
            className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-accent-300' : 'text-steel-400 group-hover:text-steel-200'}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{item.label}</span>
        </span>
        {count !== undefined && count > 0 && (
          <span className="numeric text-[11px] text-steel-400">{formatNumber(count, 0)}</span>
        )}
      </Link>
    );
  };

  return (
    <div className="flex min-h-screen bg-surface print:block print:min-h-0">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-ink-950/50 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`no-print sidebar-panel fixed inset-y-0 right-0 z-50 flex w-[264px] shrink-0 flex-col bg-ink-950 text-white lg:sticky lg:top-0 lg:h-screen ${
          mobileOpen ? 'open' : ''
        }`}
        style={{
          backgroundImage:
            'radial-gradient(120% 60% at 100% 0%, rgba(201,169,96,0.10) 0%, rgba(201,169,96,0) 55%), linear-gradient(180deg, #111a2e 0%, #0a1020 100%)',
        }}
      >
        <div className="flex items-center justify-between gap-2 px-5 pb-5 pt-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo logoDataUrl={logoDataUrl} size="sm" variant="light" />
            <div className="min-w-0">
              <div className="truncate text-[14px] font-bold tracking-tight">آهن آگرین</div>
              <div className="mt-0.5 truncate text-[11px] text-steel-400">
                {formatPersianText(companyName) || 'سامانه پیش‌فاکتور'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-md p-1.5 text-steel-300 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="بستن منو"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 pb-4">
          <Link
            href="/invoices/new"
            onClick={() => setMobileOpen(false)}
            className="btn btn-gold w-full !min-h-[2.75rem]"
          >
            <Plus className="h-4 w-4" />
            <span>پیش‌فاکتور جدید</span>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="منوی اصلی">
          <div className="px-3.5 pb-2 pt-3 text-[10.5px] font-semibold tracking-wide text-steel-500">
            کارهای روزانه
          </div>
          <div className="space-y-0.5">{NAV.filter((item) => !item.adminOnly || isAdmin).map(renderNavItem)}</div>

          {visibleMore.length > 0 && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setMoreOpen((current) => !current)}
                aria-expanded={moreOpen}
                className="flex w-full items-center justify-between rounded-lg px-3.5 pb-2 pt-3 text-[10.5px] font-semibold tracking-wide text-steel-500 hover:text-steel-300"
              >
                <span>بیشتر</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${moreOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {moreOpen && <div className="space-y-0.5">{visibleMore.map(renderNavItem)}</div>}
            </div>
          )}
        </nav>

        <div className="space-y-3 border-t border-white/[0.07] p-4">
          {desktopState && (
            <div className="rounded-lg border border-white/10 bg-white/5 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="numeric text-[11px] text-steel-300">
                  نسخه {toPersianDigits(desktopState.currentVersion)}
                </span>
                {desktopState.status === 'downloaded' ? (
                  <button
                    type="button"
                    onClick={() => window.pishfactorDesktop?.installUpdate()}
                    className={UPDATE_BUTTON_CLASS}
                  >
                    <Download className="h-3 w-3" />
                    <span>
                      {desktopState.isPortable
                        ? 'جایگزینی و راه‌اندازی مجدد'
                        : 'نصب و راه‌اندازی مجدد'}
                    </span>
                  </button>
                ) : desktopState.status === 'available' ? (
                  <button
                    type="button"
                    onClick={() => window.pishfactorDesktop?.downloadUpdate?.()}
                    className={UPDATE_BUTTON_CLASS}
                  >
                    <Download className="h-3 w-3" />
                    <span>{desktopState.isPortable ? 'دریافت و جایگزینی' : 'دریافت و نصب'}</span>
                  </button>
                ) : desktopState.status === 'portable-available' ? (
                  <button
                    type="button"
                    onClick={() => window.pishfactorDesktop?.openReleasesPage()}
                    className={UPDATE_BUTTON_CLASS}
                  >
                    <Download className="h-3 w-3" />
                    <span>دریافت از گیت‌هاب</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      desktopState.status === 'checking' || desktopState.status === 'downloading'
                    }
                    onClick={handleCheckUpdates}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] text-steel-200 transition-colors hover:bg-white/15 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${desktopState.status === 'checking' ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {desktopState.status === 'checking'
                        ? 'در حال بررسی...'
                        : 'بررسی به‌روزرسانی'}
                    </span>
                  </button>
                )}
              </div>

              {desktopState.status === 'downloading' && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-accent-500 transition-all"
                    style={{ width: `${desktopState.percent ?? 0}%` }}
                  />
                </div>
              )}

              {desktopState.message && (
                <p
                  className={`mt-2 text-[11px] leading-relaxed ${
                    desktopState.status === 'error'
                      ? 'text-accent-300'
                      : desktopState.status === 'downloaded' ||
                          desktopState.status === 'portable-available'
                        ? 'text-accent-300'
                        : 'text-steel-300'
                  }`}
                >
                  {desktopState.message}
                </p>
              )}
            </div>
          )}

          <div className="flex min-w-0 items-center gap-3 px-1">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[12px] font-bold text-accent-300">
              {formatPersianText(user.fullName).trim().charAt(0) || 'م'}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium">
                {formatPersianText(user.fullName)}
              </div>
              <div className="truncate text-[11px] text-steel-400">
                {isAdmin ? 'مدیر سیستم' : 'کارمند فروش'}
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-line/80 bg-surface/85 px-4 backdrop-blur-md sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-steel-600 hover:bg-surface-2 lg:hidden"
              aria-label="باز کردن منو"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="مسیر صفحه" className="flex min-w-0 items-center gap-2 text-[13px]">
              <span className="shrink-0 text-steel-400">آهن آگرین</span>
              <span aria-hidden="true" className="text-steel-300">
                /
              </span>
              <span className="truncate font-semibold text-ink-900">{title}</span>
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <form role="search" onSubmit={submitSearch} className="quick-search hidden md:flex">
              <Search className="h-4 w-4 text-steel-400" aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                name="q"
                placeholder="جستجوی سریع پیش‌فاکتور، مشتری یا موبایل"
                aria-label="جستجوی سریع"
                aria-keyshortcuts="Control+K"
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.currentTarget.value = '';
                    event.currentTarget.blur();
                  }
                }}
              />
              <kbd className="kbd" dir="ltr">
                Ctrl K
              </kbd>
            </form>
            <button
              type="button"
              onClick={cycleTheme}
              className="btn btn-ghost btn-icon"
              title={`${THEME_LABEL[theme]} — تغییر با Ctrl+Shift+L`}
              aria-label={`پوسته: ${THEME_LABEL[theme]}`}
            >
              {theme === 'dark' ? (
                <Moon className="h-4 w-4" />
              ) : theme === 'light' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Monitor className="h-4 w-4" />
              )}
            </button>
            <div className="numeric hidden whitespace-nowrap text-[12px] text-steel-500 lg:block">
              {formatJalaliLong(new Date())}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-9 print:m-0 print:max-w-none print:p-0">
          {children}
        </main>
      </div>

      <UpdateToast
        state={desktopState}
        onUpdate={() => void window.pishfactorDesktop?.downloadUpdate?.()}
        onInstall={() => void window.pishfactorDesktop?.installUpdate()}
        onOpenReleases={() => void window.pishfactorDesktop?.openReleasesPage()}
        onRetryCheck={() => void handleCheckUpdates()}
      />
    </div>
  );
}
