/**
 * مشخصات هر نوع سند، برگرفته از برگه‌های قالب اکسل شرکت (کتاب کار ۱۴۰۵/۱۰/۰۹).
 * بدون وابستگی به Prisma در زمان اجرا؛ در کلاینت (فرم) و سرور (چاپ، PDF، اکسل) مشترک است.
 */

export type DocTypeKey =
  | 'PROFORMA'
  | 'INVOICE'
  | 'PROFORMA_SIMPLE'
  | 'SERVICES'
  | 'INFORMAL_INVOICE'
  | 'MULTI_STAGE'
  | 'STATEMENT'
  | 'CONTRACTING'
  | 'GOODS_REQUEST'
  | 'DELIVERY';

export type LineKindKey = 'GOODS' | 'FREIGHT' | 'WEIGHBRIDGE' | 'LOADING';

export type ColumnKey =
  | 'index'
  | 'productCode'
  | 'shipDate'
  | 'description'
  | 'quantity'
  | 'unit'
  | 'unitPrice'
  | 'lineTotal'
  | 'lineDiscount'
  | 'afterDiscount'
  | 'lineVat'
  | 'lineGrandTotal'
  | 'remark';

/**
 * نحوهٔ محاسبهٔ مالیات و عوارض:
 *  line      — هر ردیف: گرد(پس از تخفیف × نرخ ÷ ۱۰۰)   (پیش فاکتور رسمی، فاکتور فروش رسمی، خدمات)
 *  document  — یک‌جا روی جمع کل سند (ردیف «ارزش افزوده» صورتحساب چندمرحله‌ای و صورت وضعیت)
 *  none      — بدون مالیات (صورت حساب غیررسمی، پیش فاکتور ساده، فرم‌ها)
 */
export type VatMode = 'line' | 'document' | 'none';

/** چیدمان سربرگ: رسمی (بلوک کامل فروشنده و خریدار)، ساده (نشانی شرکت + خریدار کوتاه)، فرم */
export type HeaderStyle = 'official' | 'simple' | 'form';

export interface DocTypeSpec {
  key: DocTypeKey;
  /** عنوان چاپی سند */
  title: string;
  /** نام نوع سند در فهرست‌ها و فرم */
  label: string;
  /** نام برگه در خروجی اکسل */
  sheetName: string;
  orientation: 'landscape' | 'portrait';
  header: HeaderStyle;
  /** عنوان بلوک طرف حساب */
  partyTitle: string;
  /** برچسب نام طرف حساب در فرم */
  partyNameLabel: string;
  /** برچسب نشانی طرف حساب */
  addressLabel: string;
  columns: ColumnKey[];
  vatMode: VatMode;
  defaultIncludeVat: boolean;
  /** ستون تخفیف ردیفی دارد */
  hasDiscount: boolean;
  /** ستون‌های مبلغ دارد (فرم‌ها ندارند) */
  priced: boolean;
  /** ردیف‌های جانبی کرایه بار / باسکول / بارگیری */
  sideRows: boolean;
  /** فهرست واریزی و مانده */
  payments: boolean;
  /** امکان چاپ شمارهٔ شبا */
  showsBank: boolean;
  /** حساب پیش‌فرض خودکار انتخاب می‌شود (فقط قالب‌هایی که در اکسل شبا دارند)؛ وگرنه اختیاری و پیش‌فرض «بدون شبا» */
  bankDefault: boolean;
  /** ردیف «شرایط و نحوه فروش» (نقدی / غیر نقدی) */
  saleTypeRow: boolean;
  /** متن توضیحات / شرایط چاپ می‌شود */
  showsTerms: boolean;
  /** کادرهای امضا در پایین سند */
  signatures: string[];
  /** پیش‌فرض شمارهٔ سریال: «company» یعنی همان پیشوند و شمارندهٔ مشترک تنظیمات (00g) */
  serial: 'company' | { prefix: string; start: number; pad: number };
  /** این نوع سند جدول وزنی پیمانکاری دارد (به‌جای ردیف‌های قیمت) */
  contracting?: boolean;
}

const SIGN_SELLER_BUYER = ['مهر و امضاء فروشنده', 'مهر و امضاء خریدار'];

export const DOC_TYPE_SPECS: Record<DocTypeKey, DocTypeSpec> = {
  PROFORMA: {
    key: 'PROFORMA',
    title: 'پیش فاکتور',
    label: 'پیش فاکتور رسمی',
    sheetName: 'پیش فاکتور رسمی',
    orientation: 'landscape',
    header: 'official',
    partyTitle: 'مشخصات خریدار',
    partyNameLabel: 'نام شخص حقیقی / حقوقی',
    addressLabel: 'نشانی',
    columns: [
      'index',
      'description',
      'quantity',
      'unit',
      'unitPrice',
      'lineTotal',
      'lineDiscount',
      'afterDiscount',
      'lineVat',
      'lineGrandTotal',
    ],
    vatMode: 'line',
    defaultIncludeVat: true,
    hasDiscount: true,
    priced: true,
    sideRows: false,
    payments: false,
    showsBank: false,
    bankDefault: false,
    saleTypeRow: true,
    showsTerms: true,
    signatures: SIGN_SELLER_BUYER,
    serial: 'company',
  },
  INVOICE: {
    key: 'INVOICE',
    title: 'فاکتور فروش',
    label: 'فاکتور فروش رسمی',
    sheetName: 'فاکتور فروش رسمی',
    orientation: 'landscape',
    header: 'official',
    partyTitle: 'مشخصات خریدار',
    partyNameLabel: 'نام شخص حقیقی / حقوقی',
    addressLabel: 'نشانی',
    columns: [
      'index',
      'productCode',
      'description',
      'quantity',
      'unit',
      'unitPrice',
      'lineTotal',
      'lineDiscount',
      'afterDiscount',
      'lineVat',
      'lineGrandTotal',
    ],
    vatMode: 'line',
    defaultIncludeVat: true,
    hasDiscount: true,
    priced: true,
    sideRows: false,
    payments: false,
    showsBank: true,
    bankDefault: true,
    saleTypeRow: true,
    showsTerms: true,
    signatures: SIGN_SELLER_BUYER,
    serial: 'company',
  },
  PROFORMA_SIMPLE: {
    key: 'PROFORMA_SIMPLE',
    title: 'پیش فاکتور',
    label: 'پیش فاکتور ساده (شمارهٔ عددی)',
    sheetName: 'پیش فاکتور',
    orientation: 'portrait',
    header: 'simple',
    partyTitle: 'مشخصات خریدار',
    partyNameLabel: 'آقا / خانم / شرکت',
    addressLabel: 'نشانی',
    columns: [
      'index',
      'description',
      'quantity',
      'unit',
      'unitPrice',
      'lineTotal',
      'lineDiscount',
      'afterDiscount',
      'lineVat',
      'lineGrandTotal',
    ],
    vatMode: 'none',
    defaultIncludeVat: false,
    hasDiscount: true,
    priced: true,
    sideRows: false,
    payments: false,
    showsBank: false,
    bankDefault: false,
    saleTypeRow: false,
    showsTerms: true,
    signatures: SIGN_SELLER_BUYER,
    serial: { prefix: '', start: 1, pad: 0 },
  },
  SERVICES: {
    key: 'SERVICES',
    title: 'پیش فاکتور',
    label: 'پیش فاکتور خدمات / اجرت',
    sheetName: 'پیش فاکتور خدمات',
    orientation: 'portrait',
    header: 'simple',
    partyTitle: 'مشخصات خریدار',
    partyNameLabel: 'آقا / خانم / شرکت',
    addressLabel: 'نشانی',
    columns: ['index', 'description', 'quantity', 'unit', 'unitPrice', 'lineTotal', 'lineVat', 'lineGrandTotal'],
    vatMode: 'line',
    defaultIncludeVat: true,
    hasDiscount: false,
    priced: true,
    sideRows: false,
    payments: false,
    showsBank: false,
    bankDefault: false,
    saleTypeRow: false,
    showsTerms: true,
    signatures: SIGN_SELLER_BUYER,
    serial: { prefix: '', start: 1, pad: 0 },
  },
  INFORMAL_INVOICE: {
    key: 'INFORMAL_INVOICE',
    title: 'صورت حساب فروش',
    label: 'صورت حساب فروش (غیررسمی، بدون مالیات)',
    sheetName: 'صورت حساب فروش',
    orientation: 'portrait',
    header: 'simple',
    partyTitle: 'مشخصات خریدار',
    partyNameLabel: 'نام شخص حقیقی / حقوقی',
    addressLabel: 'نشانی پروژه',
    columns: ['index', 'description', 'quantity', 'unit', 'unitPrice', 'lineTotal', 'lineVat', 'lineGrandTotal'],
    vatMode: 'none',
    defaultIncludeVat: false,
    hasDiscount: false,
    priced: true,
    sideRows: true,
    payments: false,
    showsBank: false,
    bankDefault: false,
    saleTypeRow: true,
    showsTerms: false,
    signatures: SIGN_SELLER_BUYER,
    serial: 'company',
  },
  MULTI_STAGE: {
    key: 'MULTI_STAGE',
    title: 'صورتحساب فروش',
    label: 'صورتحساب فروش چندمرحله‌ای (واریزی و مانده)',
    sheetName: 'صورتحساب فروش',
    orientation: 'portrait',
    header: 'simple',
    partyTitle: 'مشخصات خریدار',
    partyNameLabel: 'آقای / خانم / شرکت',
    addressLabel: 'نشانی پروژه',
    columns: ['index', 'shipDate', 'description', 'quantity', 'unit', 'unitPrice', 'lineTotal'],
    vatMode: 'document',
    defaultIncludeVat: false,
    hasDiscount: false,
    priced: true,
    sideRows: false,
    payments: true,
    showsBank: true,
    bankDefault: false,
    saleTypeRow: false,
    showsTerms: false,
    signatures: SIGN_SELLER_BUYER,
    serial: 'company',
  },
  STATEMENT: {
    key: 'STATEMENT',
    title: 'صورتحساب / صورت وضعیت',
    label: 'صورتحساب / صورت وضعیت (واریزی و مانده)',
    sheetName: 'صورت وضعیت',
    orientation: 'portrait',
    header: 'simple',
    partyTitle: 'مشخصات خریدار',
    partyNameLabel: 'آقای / خانم / شرکت',
    addressLabel: 'نشانی پروژه',
    columns: ['index', 'description', 'quantity', 'unit', 'unitPrice', 'lineTotal'],
    vatMode: 'document',
    defaultIncludeVat: false,
    hasDiscount: false,
    priced: true,
    sideRows: false,
    payments: true,
    showsBank: true,
    bankDefault: false,
    saleTypeRow: false,
    showsTerms: false,
    signatures: SIGN_SELLER_BUYER,
    serial: 'company',
  },
  CONTRACTING: {
    key: 'CONTRACTING',
    title: 'صورت وضعیت پیمانکاری',
    label: 'صورت وضعیت پیمانکاری (وزنی)',
    sheetName: 'صورت وضعیت پیمانکاری',
    orientation: 'landscape',
    header: 'official',
    partyTitle: 'مشخصات پروژه',
    partyNameLabel: 'نام شخص حقیقی / حقوقی',
    addressLabel: 'نشانی',
    columns: [],
    vatMode: 'none',
    defaultIncludeVat: false,
    hasDiscount: false,
    priced: true,
    sideRows: false,
    payments: false,
    showsBank: false,
    bankDefault: false,
    saleTypeRow: false,
    showsTerms: false,
    signatures: ['مهر و امضاء پیمانکار', 'مهر و امضاء کارفرما'],
    serial: 'company',
    contracting: true,
  },
  GOODS_REQUEST: {
    key: 'GOODS_REQUEST',
    title: 'فرم درخواست استعلام کالا',
    label: 'فرم درخواست استعلام کالا (به تأمین‌کننده)',
    sheetName: 'فرم درخواست کالا',
    orientation: 'landscape',
    header: 'form',
    partyTitle: 'تأمین‌کننده',
    partyNameLabel: 'نام تأمین‌کننده',
    addressLabel: 'نشانی',
    columns: ['index', 'description', 'quantity', 'unit', 'remark'],
    vatMode: 'none',
    defaultIncludeVat: false,
    hasDiscount: false,
    priced: false,
    sideRows: false,
    payments: false,
    showsBank: false,
    bankDefault: false,
    saleTypeRow: false,
    showsTerms: false,
    signatures: ['درخواست کننده', 'تصویب کننده', 'واحد مالی'],
    serial: { prefix: '', start: 1, pad: 0 },
  },
  DELIVERY: {
    key: 'DELIVERY',
    title: 'فرم تحویل کالا',
    label: 'فرم تحویل کالا',
    sheetName: 'فرم تحویل کالا',
    orientation: 'portrait',
    header: 'form',
    partyTitle: 'تحویل گیرنده',
    partyNameLabel: 'تحویل گیرنده / پروژه',
    addressLabel: 'نشانی',
    columns: ['index', 'description', 'quantity', 'unit', 'remark'],
    vatMode: 'none',
    defaultIncludeVat: false,
    hasDiscount: false,
    priced: false,
    sideRows: false,
    payments: false,
    showsBank: false,
    bankDefault: false,
    saleTypeRow: false,
    showsTerms: false,
    signatures: ['تحویل گیرنده', 'واحد مالی'],
    serial: 'company',
  },
};

export const DOC_TYPE_KEYS = Object.keys(DOC_TYPE_SPECS) as DocTypeKey[];

export function docSpec(type: string | null | undefined): DocTypeSpec {
  return DOC_TYPE_SPECS[(type ?? 'PROFORMA') as DocTypeKey] ?? DOC_TYPE_SPECS.PROFORMA;
}

/** برچسب ستون‌ها (واحد پول با سند تنظیم می‌شود) */
export function columnLabel(key: ColumnKey, currencyLabel = 'ریال', spec?: DocTypeSpec): string {
  const c = currencyLabel;
  switch (key) {
    case 'index':
      return 'ردیف';
    case 'productCode':
      return 'کد کالا';
    case 'shipDate':
      return 'تاریخ ارسال';
    case 'description':
      return spec?.priced === false ? 'شرح درخواست' : 'شرح کالا یا خدمات';
    case 'quantity':
      return spec?.priced === false ? 'مقدار' : 'تعداد/مقدار';
    case 'unit':
      return 'واحد';
    case 'unitPrice':
      return `مبلغ واحد (${c})`;
    case 'lineTotal':
      return spec?.columns.includes('lineVat') ? `مبلغ کل (${c})` : `جمع کل (${c})`;
    case 'lineDiscount':
      return 'مبلغ تخفیف';
    case 'afterDiscount':
      return `مبلغ کل پس از تخفیف (${c})`;
    case 'lineVat':
      return `جمع مالیات و عوارض (${c})`;
    case 'lineGrandTotal':
      return `جمع مبلغ کل بعلاوه جمع مالیات و عوارض (${c})`;
    case 'remark':
      return 'توضیحات';
  }
}

export const LINE_KIND_LABEL: Record<LineKindKey, string> = {
  GOODS: 'کالا',
  FREIGHT: 'کرایه بار',
  WEIGHBRIDGE: 'باسکول',
  LOADING: 'بارگیری',
};

/** آیا مبلغ در ستون‌های این نوع سند وجود دارد */
export function isMoneyColumn(key: ColumnKey): boolean {
  return ['unitPrice', 'lineTotal', 'lineDiscount', 'afterDiscount', 'lineVat', 'lineGrandTotal'].includes(key);
}

/** وزن نسبی عرض ستون‌ها برای چاپ */
export const COLUMN_WEIGHT: Record<ColumnKey, number> = {
  index: 3,
  productCode: 7,
  shipDate: 9,
  description: 26,
  quantity: 7,
  unit: 6.5,
  unitPrice: 9,
  lineTotal: 10,
  lineDiscount: 7.5,
  afterDiscount: 10,
  lineVat: 8.5,
  lineGrandTotal: 11,
  remark: 18,
};
