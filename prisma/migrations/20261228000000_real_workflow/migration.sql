-- Phase 1: real Excel workflow (پیش فاکتور رسمی)
-- enum values, document type, sale type, per-line discount/VAT, buyer/seller address fields,
-- edit history (QuotationRevision), product memory, serial numbering 00gNNN.
-- Note: new UnitType values are added but not used inside this migration (safe inside a transaction on PostgreSQL 12+).
-- CreateEnum
CREATE TYPE "DocType" AS ENUM ('PROFORMA', 'INVOICE');

-- CreateEnum
CREATE TYPE "SaleType" AS ENUM ('CASH', 'CREDIT');

-- AlterEnum


ALTER TYPE "UnitType" ADD VALUE 'PIECE';
ALTER TYPE "UnitType" ADD VALUE 'LINEAR_METER';
ALTER TYPE "UnitType" ADD VALUE 'FLOOR';
ALTER TYPE "UnitType" ADD VALUE 'SQUARE_METER';
ALTER TYPE "UnitType" ADD VALUE 'SERVICE';

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "county" TEXT,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "province" TEXT,
ALTER COLUMN "mobile" SET DEFAULT '';

-- AlterTable
ALTER TABLE "Quotation" ADD COLUMN     "customerCounty" TEXT,
ADD COLUMN     "customerPostalCode" TEXT,
ADD COLUMN     "customerProvince" TEXT,
ADD COLUMN     "docType" "DocType" NOT NULL DEFAULT 'PROFORMA',
ADD COLUMN     "itemsDiscount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "saleType" "SaleType" NOT NULL DEFAULT 'CASH',
ALTER COLUMN "customerMobile" SET DEFAULT '',
ALTER COLUMN "currency" SET DEFAULT 'RIAL',
ALTER COLUMN "includeVat" SET DEFAULT true,
ALTER COLUMN "vatRate" SET DEFAULT 10;

-- AlterTable
ALTER TABLE "QuotationItem" ADD COLUMN     "branchCount" DECIMAL(12,2),
ADD COLUMN     "lengthMeters" DECIMAL(10,2),
ADD COLUMN     "lineDiscount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "lineGrandTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "lineVat" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "company_settings" ADD COLUMN     "city" TEXT,
ADD COLUMN     "county" TEXT,
ADD COLUMN     "numberStart" INTEGER NOT NULL DEFAULT 166,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "province" TEXT,
ALTER COLUMN "currency" SET DEFAULT 'RIAL',
ALTER COLUMN "defaultIncludeVat" SET DEFAULT true,
ALTER COLUMN "numberPrefix" SET DEFAULT '00g';

-- CreateTable
CREATE TABLE "QuotationRevision" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "revisionNo" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "customerName" TEXT NOT NULL,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "grandTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "savedBy" TEXT,

    CONSTRAINT "QuotationRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductMemory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "unit" "UnitType" NOT NULL DEFAULT 'KILOGRAM',
    "lastUnitPrice" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMemory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuotationRevision_quotationId_idx" ON "QuotationRevision"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "QuotationRevision_quotationId_revisionNo_key" ON "QuotationRevision"("quotationId", "revisionNo");

-- CreateIndex
CREATE UNIQUE INDEX "ProductMemory_nameKey_key" ON "ProductMemory"("nameKey");

-- CreateIndex
CREATE INDEX "ProductMemory_useCount_idx" ON "ProductMemory"("useCount");

-- CreateIndex
CREATE INDEX "ProductMemory_lastUsedAt_idx" ON "ProductMemory"("lastUsedAt");

-- AddForeignKey
ALTER TABLE "QuotationRevision" ADD CONSTRAINT "QuotationRevision_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------- data updates
-- Existing rows had no per-line VAT; keep their line totals as the line grand total.
UPDATE "QuotationItem" SET "lineGrandTotal" = "lineTotal" WHERE "lineGrandTotal" = 0;

-- Real workflow defaults: Rial, VAT 10% per line, serial 00gNNN.
UPDATE "company_settings" SET "numberPrefix" = '00g' WHERE "numberPrefix" = 'AG';
UPDATE "company_settings" SET "currency" = 'RIAL' WHERE "currency" = 'TOMAN';
UPDATE "company_settings" SET "defaultIncludeVat" = true, "defaultVatRate" = 10
 WHERE "defaultIncludeVat" = false AND "defaultVatRate" = 0;
UPDATE "company_settings"
   SET "defaultNotes" = E'1) تسویه بصورت 100% نقد پیش پرداخت و صدور مجوز ترخیص بار از انبارها منوط به تسویه کامل تمام هزینه‌ها می‌باشد.\n2) پیش فاکتور جهت اطلاع بنا به درخواست مشتری تنظیم گردیده و ملاک محاسبه برای دفاتر قانونی نمی‌باشد.\n3) تاریخ، شرح، متراژ، وزن و عدد درج شده در فاکتور اصلی، نهایی الزاماً با پیش فاکتور یکسان نمی‌باشد.\n4) اعتبار پیش فاکتور به روز می‌باشد.\n5) کرایه حمل و بارگیری به عهده مشتری می‌باشد.\n6) ورق‌های بالای 6 متر 2 تکه برش می‌خورند.'
 WHERE "defaultNotes" IS NULL OR "defaultNotes" = '' OR "defaultNotes" LIKE '۱) تسویه به‌صورت ۱۰۰٪%';

-- Shared serial sequence for pre-invoices and sales invoices: next number is 00g166.
-- Key format: 'serial-<prefix>' (see lib/numbering.ts).
INSERT INTO "NumberSequence" ("key", "value", "updatedAt")
VALUES ('serial-00g', 165, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
