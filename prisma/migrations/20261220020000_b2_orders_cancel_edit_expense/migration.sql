-- B2-buyurtma: bekor qilish sabablari katalogi, tahrir tarixi (maydon bo'yicha),
-- kompaniya hisobidagi xarajatlar, ortiqcha to'lov, mijoz kompaniyasi. Faqat qo'shuvchi.

-- Bekor qilish sabablari katalogi
CREATE TABLE "CancelReason" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CancelReason_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CancelReason_code_key" ON "CancelReason"("code");

INSERT INTO "CancelReason" ("id","code","label","sortOrder") VALUES
  ('cr_price','PRICE','Narx to''g''ri kelmadi',1),
  ('cr_competitor','COMPETITOR','Raqobatchiga ketdi',2),
  ('cr_deadline','DEADLINE','Muddat to''g''ri kelmadi',3),
  ('cr_material','NO_MATERIAL','Xomashyo tugadi',4),
  ('cr_changed','CHANGED_MIND','Mijoz fikridan qaytdi',5),
  ('cr_other','OTHER','Boshqa',6);

-- Holat tarixida sabab kodi va alohida izoh
ALTER TABLE "OrderStatusHistory" ADD COLUMN "reasonCode" TEXT;
ALTER TABLE "OrderStatusHistory" ADD COLUMN "reasonNote" TEXT;

-- Tahrir tarixi: kim, qachon, qaysi maydon eski -> yangi
CREATE TABLE "OrderEditLog" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT,
    "userName" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "summary" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    CONSTRAINT "OrderEditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderEditLog_orderId_idx" ON "OrderEditLog"("orderId");
ALTER TABLE "OrderEditLog" ADD CONSTRAINT "OrderEditLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ortiqcha to'lov (tahrirdan keyin jami kamaygan, ortiqcha qismi avans sifatida qoldi)
ALTER TABLE "Order" ADD COLUMN "overpaidAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Qo'shimcha xarajat: turi, kim to'laydi, kimga to'langan, Moliya yozuvi
ALTER TABLE "OrderAdditionalItem" ADD COLUMN "kind" TEXT;
ALTER TABLE "OrderAdditionalItem" ADD COLUMN "paidBy" TEXT NOT NULL DEFAULT 'CLIENT';
ALTER TABLE "OrderAdditionalItem" ADD COLUMN "paidToId" TEXT;
ALTER TABLE "OrderAdditionalItem" ADD COLUMN "paidToName" TEXT;
ALTER TABLE "OrderAdditionalItem" ADD COLUMN "expensePaymentId" TEXT;
ALTER TABLE "OrderAdditionalItem" ADD COLUMN "expenseBookedAt" TIMESTAMP(3);

-- Mijoz: ism va kompaniya alohida
ALTER TABLE "Counterparty" ADD COLUMN "companyName" TEXT;
