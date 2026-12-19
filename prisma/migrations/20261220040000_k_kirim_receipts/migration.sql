-- K-kirim: kirim qoralamasi, tannarxga taqsimlangan xarajat, zakaz manbasi (faqat qo'shuvchi)
ALTER TABLE "InventoryLot" ADD COLUMN "baseCost" DOUBLE PRECISION,
ADD COLUMN "extraCostPerUnit" DOUBLE PRECISION;

ALTER TABLE "PurchaseOrder" ADD COLUMN "source" TEXT;

CREATE TABLE "StockReceipt" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "warehouseId" TEXT,
    "supplierId" TEXT,
    "payload" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "postedAt" TIMESTAMP(3),

    CONSTRAINT "StockReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StockReceipt_number_key" ON "StockReceipt"("number");
CREATE INDEX "StockReceipt_status_idx" ON "StockReceipt"("status");
