import type {
  Currency,
  CustomerType,
  DocType,
  SaleType,
  QuotationStatus,
  Role,
  UnitType,
} from '@prisma/client';

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'مدیر سیستم',
  SALES: 'کارمند فروش',
};

export const STATUS_LABEL: Record<QuotationStatus, string> = {
  DRAFT: 'پیش‌نویس',
  SENT: 'ارسال‌شده / در انتظار پاسخ',
  APPROVED: 'تأییدشده',
  CANCELLED: 'لغوشده',
  EXPIRED: 'منقضی‌شده',
};

export const STATUS_BADGE: Record<QuotationStatus, string> = {
  DRAFT: 'badge badge-gray',
  SENT: 'badge badge-blue',
  APPROVED: 'badge badge-green',
  CANCELLED: 'badge badge-red',
  EXPIRED: 'badge badge-amber',
};

/** ترتیب کلیدها همان ترتیب فهرست کشویی واحد است. */
export const UNIT_LABEL: Record<UnitType, string> = {
  KILOGRAM: 'کیلوگرم',
  PIECE: 'عدد',
  SHEET: 'برگ',
  BRANCH: 'شاخه',
  METER: 'متر',
  LINEAR_METER: 'متر طول',
  TON: 'تن',
  FLOOR: 'طبقه',
  SQUARE_METER: 'مترمربع',
  SERVICE: 'سرویس',
};

/** نام کوتاه هر نوع سند (فهرست‌ها، عنوان فرم)؛ عنوان چاپی و جزئیات در lib/doc-types.ts */
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  PROFORMA: 'پیش فاکتور',
  INVOICE: 'فاکتور فروش',
  PROFORMA_SIMPLE: 'پیش فاکتور ساده',
  SERVICES: 'پیش فاکتور خدمات',
  INFORMAL_INVOICE: 'صورت حساب فروش',
  MULTI_STAGE: 'صورتحساب چندمرحله‌ای',
  STATEMENT: 'صورت وضعیت',
  CONTRACTING: 'صورت وضعیت پیمانکاری',
  GOODS_REQUEST: 'درخواست استعلام کالا',
  DELIVERY: 'فرم تحویل کالا',
};

export const SALE_TYPE_LABEL: Record<SaleType, string> = {
  CASH: 'نقدی',
  CREDIT: 'غیر نقدی',
};

export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = {
  INDIVIDUAL: 'حقیقی',
  COMPANY: 'حقوقی',
};

export const CURRENCY_LABEL: Record<Currency, string> = {
  TOMAN: 'تومان',
  RIAL: 'ریال',
};

export const UNITS = Object.keys(UNIT_LABEL) as UnitType[];
export const STATUSES = Object.keys(STATUS_LABEL) as QuotationStatus[];

export const PAYMENT_TERMS_SUGGESTIONS = [
  'نقدی — تسویه ۱۰۰٪ پیش‌پرداخت',
  'نقدی هنگام تحویل',
  'غیر نقدی — طبق توافق طرفین',
  '۵۰٪ پیش‌پرداخت و مابقی هنگام تحویل',
  '۳۰٪ پیش‌پرداخت، ۷۰٪ هنگام بارگیری',
];

export const DELIVERY_TERMS_SUGGESTIONS = [
  'تحویل در محل کارخانه فروشنده',
  'ارسال به آدرس خریدار (هزینه حمل به عهده خریدار)',
  'تحویل در محل پروژه',
];
