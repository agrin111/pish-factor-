import { z } from 'zod';
import { isValidJalali } from '@/lib/jalali';
import { normalizeNumberString, toEnglishDigits } from '@/lib/format';
import { DOC_TYPE_KEYS, docSpec } from '@/lib/doc-types';
import { IBAN_ERROR_MESSAGE, validateIban } from '@/lib/iban';

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** ورودی عددی ممکن است ارقام فارسی، ممیز عربی یا جداکننده هزارگان داشته باشد. */
const faNumber = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? normalizeNumberString(value) : value),
    schema,
  );

export const optionalText = (max: number) =>
  z.preprocess(emptyToUndefined, z.string().trim().max(max).optional());

export const requiredText = (label: string, max: number) =>
  z
    .string({ required_error: `${label} الزامی است.` })
    .trim()
    .min(1, `${label} الزامی است.`)
    .max(max, `${label} بیش از حد طولانی است.`);

/** موبایل اختیاری است؛ اگر وارد شود باید فقط رقم و علامت باشد. */
export const mobileSchema = z.preprocess(
  (value) => (value === null || value === undefined ? '' : value),
  z
    .string()
    .trim()
    .max(20, 'شماره موبایل معتبر نیست.')
    .regex(/^[\d+\-() \u06F0-\u06F9]*$/, 'شماره موبایل فقط می‌تواند شامل رقم و علامت باشد.'),
);

export const UNIT_VALUES = [
  'KILOGRAM',
  'PIECE',
  'SHEET',
  'BRANCH',
  'METER',
  'LINEAR_METER',
  'TON',
  'FLOOR',
  'SQUARE_METER',
  'SERVICE',
] as const;

export const customerSchema = z.object({
  id: z.string().optional(),
  name: requiredText('نام مشتری', 120),
  mobile: mobileSchema,
  secondaryPhone: optionalText(40),
  companyOrProject: optionalText(160),
  customerType: z.enum(['INDIVIDUAL', 'COMPANY']).default('INDIVIDUAL'),
  nationalId: optionalText(30),
  economicCode: optionalText(30),
  province: optionalText(80),
  county: optionalText(80),
  city: optionalText(80),
  postalCode: optionalText(20),
  address: optionalText(400),
  notes: optionalText(800),
});

export const productSchema = z.object({
  id: z.string().optional(),
  sku: requiredText('کد کالا', 60),
  name: requiredText('نام کالا', 160),
  categoryId: z.preprocess(emptyToUndefined, z.string().optional()),
  factory: optionalText(120),
  specs: optionalText(400),
  size: optionalText(80),
  thickness: optionalText(80),
  length: optionalText(80),
  unit: z.enum(UNIT_VALUES),
  weightPerUnitKg: faNumber(
    z.coerce.number().min(0, 'وزن نمی‌تواند منفی باشد.').max(1_000_000),
  ).default(0),
  unitPrice: faNumber(z.coerce.number().min(0, 'قیمت نمی‌تواند منفی باشد.').max(1e15)).default(0),
  description: optionalText(600),
  isActive: z.coerce.boolean().default(true),
});

export const categorySchema = z.object({
  id: z.string().optional(),
  name: requiredText('نام دسته‌بندی', 80),
  sortOrder: faNumber(z.coerce.number().int().min(0).max(999)).default(0),
  isActive: z.coerce.boolean().default(true),
});

export const quotationItemSchema = z.object({
  rowIndex: faNumber(z.coerce.number().int().min(1).max(500)),
  productId: z.preprocess(emptyToUndefined, z.string().optional()),
  sku: optionalText(60),
  productName: requiredText('شرح کالا در ردیف', 300),
  specs: optionalText(400),
  size: optionalText(80),
  unit: z.enum(UNIT_VALUES),
  quantity: faNumber(z.coerce.number().gt(0, 'مقدار باید بزرگ‌تر از صفر باشد.').max(1e9)),
  unitPrice: faNumber(z.coerce.number().min(0, 'قیمت واحد نامعتبر است.').max(1e15)),
  lineDiscount: faNumber(z.coerce.number().min(0, 'تخفیف نامعتبر است.').max(1e15)).default(0),
  branchCount: z.preprocess(
    (value) => (value === '' || value === null || value === 0 ? undefined : value),
    faNumber(z.coerce.number().gt(0).max(1e7)).optional(),
  ),
  lengthMeters: z.preprocess(
    (value) => (value === '' || value === null || value === 0 ? undefined : value),
    faNumber(z.coerce.number().gt(0).max(1e5)).optional(),
  ),
  weightKg: faNumber(z.coerce.number().min(0).max(1e9)).default(0),
  lineKind: z.enum(['GOODS', 'FREIGHT', 'WEIGHBRIDGE', 'LOADING']).default('GOODS'),
  productCode: optionalText(60),
  shipDate: optionalText(20),
  remark: optionalText(400),
});

export const paymentSchema = z.object({
  paidAt: optionalText(20),
  amount: faNumber(z.coerce.number().gt(0, 'مبلغ واریزی باید بزرگ‌تر از صفر باشد.').max(1e15)),
  note: optionalText(200),
});

const optionalNum = (max: number) =>
  z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : value),
    faNumber(z.coerce.number().min(0).max(max)).optional(),
  );

export const contractingRowSchema = z.object({
  description: requiredText('شرح ردیف صورت وضعیت', 300),
  material: optionalText(80),
  double: z.coerce.boolean().default(false),
  height: optionalNum(1e5),
  count: optionalNum(1e7),
  weightPerMeter: optionalNum(1e5),
  branchLength: optionalNum(1e3),
  lengthOverride: optionalNum(1e8),
  weightOverride: optionalNum(1e9),
});

export const contractingSchema = z.object({
  sections: z
    .array(
      z.object({
        title: optionalText(400).transform((v) => v ?? ''),
        rows: z.array(contractingRowSchema).max(200),
      }),
    )
    .min(1, 'حداقل یک بخش لازم است.')
    .max(30),
  servicePricePerKg: faNumber(z.coerce.number().min(0).max(1e12)).default(0),
  paintPricePerMeter: faNumber(z.coerce.number().min(0).max(1e12)).default(0),
});

export const bankAccountSchema = z.object({
  id: z.preprocess(emptyToUndefined, z.string().max(60).optional()),
  bankName: optionalText(80),
  holderName: requiredText('نام صاحب حساب', 160),
  iban: z.string().superRefine((value, ctx) => {
    const result = validateIban(value);
    if (!result.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: IBAN_ERROR_MESSAGE[result.error] });
  }),
  cardNumber: z.preprocess(
    (value) => (typeof value === 'string' ? normalizeNumberString(value).replace(/[\s-]/g, '') : value),
    z.union([z.literal(''), z.string().regex(/^\d{16}$/, 'شمارهٔ کارت باید ۱۶ رقم باشد.')]).optional(),
  ),
  accountNumber: optionalText(40),
  isDefault: z.coerce.boolean().default(false),
});

/** مشخصات خریدار که مستقیم در فرم سند تایپ می‌شود (بدون نیاز به صفحهٔ مشتریان) */
export const buyerSchema = z.object({
  customerId: z.preprocess(emptyToUndefined, z.string().max(60).optional()),
  name: requiredText('نام خریدار (شخص حقیقی/حقوقی)', 160),
  economicCode: optionalText(30),
  nationalId: optionalText(30),
  province: optionalText(80),
  county: optionalText(80),
  city: optionalText(80),
  postalCode: optionalText(20),
  address: optionalText(400),
  phone: optionalText(60),
  mobile: optionalText(20),
});

export const quotationSchema = z.object({
  id: z.string().optional(),
  buyer: buyerSchema,
  docType: z.enum(DOC_TYPE_KEYS as [string, ...string[]]).default('PROFORMA'),
  saleType: z.enum(['CASH', 'CREDIT']).default('CASH'),
  issueDate: z.string().min(1, 'تاریخ صدور الزامی است.'),
  validDays: faNumber(
    z.coerce.number().int().min(0, 'مدت اعتبار معتبر نیست.').max(365, 'حداکثر ۳۶۵ روز'),
  ),
  status: z.enum(['DRAFT', 'SENT', 'APPROVED', 'CANCELLED', 'EXPIRED']).default('DRAFT'),
  currency: z.enum(['TOMAN', 'RIAL']).default('RIAL'),
  includeVat: z.coerce.boolean().default(true),
  vatRate: faNumber(z.coerce.number().min(0).max(100, 'درصد مالیات معتبر نیست.')).default(10),
  transportCost: faNumber(z.coerce.number().min(0).max(1e15)).default(0),
  discountAmount: faNumber(z.coerce.number().min(0).max(1e15)).default(0),
  paymentTerms: optionalText(600),
  deliveryTerms: optionalText(600),
  notes: optionalText(2000),
  letterheadType: z.enum(['MAIN', 'MISC']).default('MAIN'),
  items: z.array(quotationItemSchema).max(300),
  payments: z.array(paymentSchema).max(200).default([]),
  bankAccountId: z.preprocess(emptyToUndefined, z.string().max(60).optional()),
  contracting: contractingSchema.optional(),
}).refine((data) => docSpec(data.docType).contracting || data.items.length > 0, {
  message: 'حداقل یک ردیف کالا لازم است.',
  path: ['items'],
}).refine((data) => !docSpec(data.docType).contracting || Boolean(data.contracting), {
  message: 'جدول صورت وضعیت را تکمیل کنید.',
  path: ['contracting'],
}).refine(
  (data) => {
    const [jy, jm, jd] = toEnglishDigits(data.issueDate)
      .replace(/[-.]/g, '/')
      .split('/')
      .map((part) => Number(part));
    return isValidJalali(jy, jm, jd);
  },
  { message: 'تاریخ صدور معتبر نیست (نمونه: ۱۴۰۵/۰۸/۲۸).', path: ['issueDate'] },
);

export const companySettingsSchema = z.object({
  companyName: requiredText('نام شرکت', 160),
  subtitle: optionalText(160),
  phone: optionalText(60),
  secondaryPhone: optionalText(60),
  email: optionalText(120),
  website: optionalText(120),
  address: optionalText(400),
  province: optionalText(80),
  county: optionalText(80),
  city: optionalText(80),
  postalCode: optionalText(20),
  nationalId: optionalText(30),
  economicCode: optionalText(30),
  registrationNo: optionalText(30),
  bankInfo: optionalText(600),
  defaultPaymentTerms: optionalText(600),
  defaultDeliveryTerms: optionalText(600),
  defaultNotes: optionalText(2000),
  disclaimerText: optionalText(1000),
  currency: z.enum(['TOMAN', 'RIAL']).default('RIAL'),
  defaultVatRate: faNumber(z.coerce.number().min(0).max(100)).default(0),
  defaultIncludeVat: z.coerce.boolean().default(false),
  defaultValidDays: faNumber(z.coerce.number().int().min(0).max(365)).default(7),
  numberPrefix: requiredText('پیشوند شمارهٔ سریال', 12),
  numberNext: z.preprocess(
    emptyToUndefined,
    faNumber(z.coerce.number().int().min(1, 'شمارهٔ بعدی معتبر نیست.').max(99_999_999)).optional(),
  ),
  logoDataUrl: z.preprocess(emptyToUndefined, z.string().max(4_000_000).optional()),
  stampDataUrl: z.preprocess(emptyToUndefined, z.string().max(4_000_000).optional()),
  miscCompanyName: optionalText(160),
  miscSubtitle: optionalText(160),
  miscPhone: optionalText(60),
  miscSecondaryPhone: optionalText(60),
  miscEmail: optionalText(120),
  miscWebsite: optionalText(120),
  miscAddress: optionalText(400),
  miscNationalId: optionalText(30),
  miscEconomicCode: optionalText(30),
  miscRegistrationNo: optionalText(30),
  miscBankInfo: optionalText(600),
  miscLogoDataUrl: z.preprocess(emptyToUndefined, z.string().max(4_000_000).optional()),
  smtpHost: optionalText(160),
  smtpPort: z.preprocess(
    emptyToUndefined,
    faNumber(z.coerce.number().int().min(1).max(65535)).optional(),
  ),
  smtpSecure: z.coerce.boolean().default(false),
  smtpUser: optionalText(160),
  smtpPass: z.preprocess(emptyToUndefined, z.string().max(240).optional()),
  smtpFrom: optionalText(160),
});

export const quotationEmailSchema = z.object({
  to: z
    .string({ required_error: 'آدرس ایمیل گیرنده الزامی است.' })
    .trim()
    .email('فرمت آدرس ایمیل معتبر نیست.')
    .max(160),
  subject: requiredText('موضوع ایمیل', 200),
  body: requiredText('متن ایمیل', 5000),
  paperSize: z.enum(['A4', 'A5']).default('A4'),
});

export const letterheadUpdateSchema = z.object({
  target: z.enum(['MAIN', 'MISC']),
  companyName: requiredText('عنوان / نام سربرگ', 160),
  subtitle: optionalText(160),
  phone: optionalText(60),
  secondaryPhone: optionalText(60),
  email: optionalText(120),
  website: optionalText(120),
  address: optionalText(400),
  nationalId: optionalText(30),
  economicCode: optionalText(30),
  registrationNo: optionalText(30),
  bankInfo: optionalText(600),
  logoDataUrl: z.preprocess(emptyToUndefined, z.string().max(4_000_000).optional()),
});

export const statusChangeSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['DRAFT', 'SENT', 'APPROVED', 'CANCELLED', 'EXPIRED']),
  note: optionalText(400),
});

export type CustomerInput = z.infer<typeof customerSchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type QuotationInput = z.infer<typeof quotationSchema>;
export type CompanySettingsFormInput = z.infer<typeof companySettingsSchema>;
