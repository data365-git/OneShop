-- Idempotent: production'da bu migratsiya bir marta yiqilib qolgan. Qisman
-- qo'llangan yoki umuman qo'llanmagan holatdan ham xavfsiz qayta ishlaydi.

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "PaymentStatus" AS ENUM ('CONFIRMED', 'PENDING', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'BANK', 'PAYME', 'CLICK');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum
ALTER TYPE "PaymentSource" ADD VALUE IF NOT EXISTS 'ADJUSTMENT';

-- AlterTable
ALTER TABLE "Account" ADD COLUMN IF NOT EXISTS "accountNumber" TEXT,
ADD COLUMN IF NOT EXISTS "color" TEXT,
ADD COLUMN IF NOT EXISTS "groupName" TEXT,
ADD COLUMN IF NOT EXISTS "notes" TEXT,
ADD COLUMN IF NOT EXISTS "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "attachmentId" TEXT,
ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "deletedById" TEXT,
ADD COLUMN IF NOT EXISTS "deletedReason" TEXT,
ADD COLUMN IF NOT EXISTS "department" TEXT,
ADD COLUMN IF NOT EXISTS "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH',
ADD COLUMN IF NOT EXISTS "project" TEXT,
ADD COLUMN IF NOT EXISTS "purgedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "receiptNumber" TEXT,
ADD COLUMN IF NOT EXISTS "recurrence" TEXT,
ADD COLUMN IF NOT EXISTS "recurrenceNextOn" DATE,
ADD COLUMN IF NOT EXISTS "recurringPaymentId" TEXT,
ADD COLUMN IF NOT EXISTS "responsibleId" TEXT,
ADD COLUMN IF NOT EXISTS "seq" SERIAL NOT NULL,
ADD COLUMN IF NOT EXISTS "status" "PaymentStatus" NOT NULL DEFAULT 'CONFIRMED',
ADD COLUMN IF NOT EXISTS "targetAccountId" TEXT,
ADD COLUMN IF NOT EXISTS "targetAmount" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN IF NOT EXISTS "usdAmount" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "TransactionCategory" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "color" TEXT,
ADD COLUMN IF NOT EXISTS "icon" TEXT,
ADD COLUMN IF NOT EXISTS "isSystem" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "TransactionSubcategory" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE IF NOT EXISTS "FinanceDepartment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceDepartment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PaymentAttachment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RecurringPayment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "accountId" TEXT,
    "categoryId" TEXT,
    "department" TEXT,
    "counterpartyName" TEXT,
    "interval" TEXT NOT NULL DEFAULT 'monthly',
    "nextDueOn" DATE NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "lastPaidAt" TIMESTAMP(3),
    "remindedForDue" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FinanceDepartment_name_key" ON "FinanceDepartment"("name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RecurringPayment_isActive_nextDueOn_idx" ON "RecurringPayment"("isActive", "nextDueOn");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_seq_key" ON "Payment"("seq");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_deletedAt_idx" ON "Payment"("deletedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_status_idx" ON "Payment"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_accountId_idx" ON "Payment"("accountId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_targetAccountId_idx" ON "Payment"("targetAccountId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_recurringPaymentId_idx" ON "Payment"("recurringPaymentId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "RecurringPayment" ADD CONSTRAINT "RecurringPayment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "RecurringPayment" ADD CONSTRAINT "RecurringPayment_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "TransactionCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "Payment_targetAccountId_fkey" FOREIGN KEY ("targetAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "Payment_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "Payment_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "PaymentAttachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "Payment_recurringPaymentId_fkey" FOREIGN KEY ("recurringPaymentId") REFERENCES "RecurringPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "Payment_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- Mavjud operatsiyalarni sana bo'yicha raqamlash (TR-1, TR-2 ...)
UPDATE "Payment" SET "seq" = "seq" + 100000000;
UPDATE "Payment" p SET "seq" = s.rn
FROM (SELECT id, row_number() OVER (ORDER BY "date", "createdAt", id) AS rn FROM "Payment") s
WHERE p.id = s.id;
SELECT setval(pg_get_serial_sequence('"Payment"', 'seq'), COALESCE((SELECT MAX("seq") FROM "Payment"), 0) + 1, false);

-- Boshlang'ich qoldiq: hozirgi balansdan operatsiyalar ta'sirini ayirib topiladi,
-- shunda ko'chirma (har operatsiyadan keyingi qoldiq) hozirgi balansga to'g'ri keladi
UPDATE "Account" a SET "openingBalance" = a."balanceCache" - COALESCE((
  SELECT SUM(CASE WHEN p."type" IN ('CASH_IN', 'BANK_IN') THEN p."amount"
                  WHEN p."type" IN ('CASH_OUT', 'BANK_OUT') THEN -p."amount"
                  ELSE 0 END)
  FROM "Payment" p
  WHERE p."accountId" = a.id AND p."voidedAt" IS NULL
), 0);
