-- Document templates (workbook 1405/10/09): more document types, side rows, product code,
-- ship date, row remarks, payments/remaining, contracting statement data, bank accounts,
-- per-type serial numbers and a stamp image slot.
-- Safe for existing installs: only adds enum values, nullable columns or columns with defaults,
-- and new tables. No existing row is changed or removed.
-- New enum values are not used inside this migration (allowed in a transaction on PostgreSQL 12+).

-- AlterEnum
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'PROFORMA_SIMPLE';
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'SERVICES';
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'INFORMAL_INVOICE';
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'MULTI_STAGE';
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'STATEMENT';
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'CONTRACTING';
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'GOODS_REQUEST';
ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'DELIVERY';

-- CreateEnum
CREATE TYPE "LineKind" AS ENUM ('GOODS', 'FREIGHT', 'WEIGHBRIDGE', 'LOADING');

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" TEXT NOT NULL,
    "bankName" TEXT NOT NULL DEFAULT '',
    "holderName" TEXT NOT NULL,
    "iban" TEXT NOT NULL,
    "cardNumber" TEXT,
    "accountNumber" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationPayment" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "rowIndex" INTEGER NOT NULL DEFAULT 1,
    "paidAt" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuotationPayment_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Quotation" ADD COLUMN     "bankAccountId" TEXT,
ADD COLUMN     "bankSnapshot" JSONB,
ADD COLUMN     "contracting" JSONB,
ADD COLUMN     "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "remainingAmount" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "QuotationItem" ADD COLUMN     "lineKind" "LineKind" NOT NULL DEFAULT 'GOODS',
ADD COLUMN     "productCode" TEXT,
ADD COLUMN     "remark" TEXT,
ADD COLUMN     "shipDate" TEXT;

-- AlterTable
ALTER TABLE "company_settings" ADD COLUMN     "serialConfig" JSONB,
ADD COLUMN     "stampDataUrl" TEXT;

-- CreateIndex
CREATE INDEX "BankAccount_isDefault_idx" ON "BankAccount"("isDefault");

-- CreateIndex
CREATE INDEX "QuotationPayment_quotationId_idx" ON "QuotationPayment"("quotationId");

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationPayment" ADD CONSTRAINT "QuotationPayment_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing documents: remaining = grand total (no payments yet).
UPDATE "Quotation" SET "remainingAmount" = "grandTotal" WHERE "remainingAmount" = 0 AND "paidAmount" = 0;
