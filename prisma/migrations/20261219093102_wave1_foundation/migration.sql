-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('ORDERED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseSource" AS ENUM ('CHINA', 'DUBAI', 'LOCAL_SHOP', 'OTHER');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReceiptCostKind" AS ENUM ('LOGISTICS', 'CUSTOMS', 'OTHER');

-- CreateEnum
CREATE TYPE "CostAllocationMethod" AS ENUM ('BY_VALUE', 'BY_QTY', 'BY_WEIGHT', 'NONE');

-- CreateEnum
CREATE TYPE "OrderExpenseKind" AS ENUM ('UNLOADING', 'INSTALLATION', 'DELIVERY', 'OTHER');

-- CreateEnum
CREATE TYPE "OrderExpensePayer" AS ENUM ('COMPANY', 'CLIENT');

-- CreateEnum
CREATE TYPE "HelpTicketStatus" AS ENUM ('OPEN', 'ANSWERED', 'CLOSED');

-- CreateEnum
CREATE TYPE "VoiceAliasTarget" AS ENUM ('ACCOUNT', 'CATEGORY', 'SUBCATEGORY', 'COUNTERPARTY', 'DEPARTMENT');

-- CreateEnum
CREATE TYPE "DailyReportStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "DailyReportLineKind" AS ENUM ('MINUS', 'PLUS', 'DEBT');

-- AlterEnum
ALTER TYPE "CustomerKind" ADD VALUE 'WHOLESALE';

-- AlterTable
ALTER TABLE "ClientProfile" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "archivedReason" TEXT,
ADD COLUMN     "lastOrderAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cancelNote" TEXT,
ADD COLUMN     "cancelReasonId" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "deliveryLocationUrl" TEXT,
ADD COLUMN     "stageId" TEXT;

-- AlterTable
ALTER TABLE "ProductPriceHistory" ADD COLUMN     "priceTypeId" TEXT;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "stockReceiptId" TEXT;

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'ORDERED',
    "source" "PurchaseSource" NOT NULL DEFAULT 'LOCAL_SHOP',
    "sourceNote" TEXT,
    "supplierId" TEXT,
    "supplierNameSnapshot" TEXT,
    "warehouseId" TEXT,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "exchangeRateSnapshot" DOUBLE PRECISION,
    "orderedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedAt" TIMESTAMP(3),
    "inTransitAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderItem" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "catalogProductId" TEXT NOT NULL,
    "productNameSnapshot" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    "receivedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unitType" "UnitType" NOT NULL DEFAULT 'DONA',
    "unitCost" DOUBLE PRECISION,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderStatusHistory" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "fromStatus" "PurchaseOrderStatus",
    "toStatus" "PurchaseOrderStatus" NOT NULL,
    "changedById" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "PurchaseOrderStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReceipt" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "supplierId" TEXT,
    "warehouseId" TEXT,
    "purchaseOrderId" TEXT,
    "invoiceNo" TEXT,
    "receiptDate" TIMESTAMP(3),
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "exchangeRateSnapshot" DOUBLE PRECISION,
    "allocationMethod" "CostAllocationMethod" NOT NULL DEFAULT 'BY_VALUE',
    "itemsTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "extraCostsTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "note" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReceiptItem" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "catalogProductId" TEXT NOT NULL,
    "purchaseOrderItemId" TEXT,
    "qty" DOUBLE PRECISION NOT NULL,
    "unitType" "UnitType" NOT NULL DEFAULT 'DONA',
    "unitCost" DOUBLE PRECISION NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "allocatedExtra" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "landedUnitCost" DOUBLE PRECISION,
    "inventoryLotId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockReceiptItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockReceiptCost" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "kind" "ReceiptCostKind" NOT NULL DEFAULT 'LOGISTICS',
    "title" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "exchangeRateSnapshot" DOUBLE PRECISION,
    "paidToId" TEXT,
    "paymentId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockReceiptCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceType" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "editPermission" TEXT NOT NULL DEFAULT 'catalog.price_edit',
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductPrice" (
    "id" TEXT NOT NULL,
    "catalogProductId" TEXT NOT NULL,
    "priceTypeId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStageConfig" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "mapsToStatus" "OrderStatus" NOT NULL,
    "types" "OrderType"[] DEFAULT ARRAY[]::"OrderType"[],
    "isTerminal" BOOLEAN NOT NULL DEFAULT false,
    "opensDeliveryForm" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderStageConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderCancelReason" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderCancelReason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderEditLog" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "batchId" TEXT,
    "editedById" TEXT,
    "editedByName" TEXT,
    "editedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "field" TEXT NOT NULL,
    "fieldLabel" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,

    CONSTRAINT "OrderEditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderExpense" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" "OrderExpenseKind" NOT NULL DEFAULT 'OTHER',
    "title" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "payer" "OrderExpensePayer" NOT NULL DEFAULT 'COMPANY',
    "payeeId" TEXT,
    "payeeName" TEXT,
    "paymentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HelpTicket" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "userNameSnapshot" TEXT,
    "subject" TEXT,
    "message" TEXT NOT NULL,
    "pageUrl" TEXT,
    "status" "HelpTicketStatus" NOT NULL DEFAULT 'OPEN',
    "answer" TEXT,
    "answeredById" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HelpTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoiceAlias" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL DEFAULT '*',
    "phrase" TEXT NOT NULL,
    "phraseNorm" TEXT NOT NULL,
    "targetType" "VoiceAliasTarget" NOT NULL,
    "targetId" TEXT NOT NULL,
    "targetLabel" TEXT,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoiceAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReport" (
    "id" TEXT NOT NULL,
    "reportDate" DATE NOT NULL,
    "userId" TEXT NOT NULL,
    "userNameSnapshot" TEXT,
    "warehouseId" TEXT,
    "status" "DailyReportStatus" NOT NULL DEFAULT 'DRAFT',
    "source" TEXT NOT NULL DEFAULT 'web',
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "totalSales" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cashAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "minusAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "plusAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "debtAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "note" TEXT,
    "rawText" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReportLine" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "kind" "DailyReportLineKind" NOT NULL,
    "counterpartyId" TEXT,
    "counterpartyName" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DailyReportLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_seq_key" ON "PurchaseOrder"("seq");

-- CreateIndex
CREATE INDEX "PurchaseOrder_status_idx" ON "PurchaseOrder"("status");

-- CreateIndex
CREATE INDEX "PurchaseOrder_supplierId_idx" ON "PurchaseOrder"("supplierId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_orderedAt_idx" ON "PurchaseOrder"("orderedAt");

-- CreateIndex
CREATE INDEX "PurchaseOrderItem_purchaseOrderId_idx" ON "PurchaseOrderItem"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "PurchaseOrderItem_catalogProductId_idx" ON "PurchaseOrderItem"("catalogProductId");

-- CreateIndex
CREATE INDEX "PurchaseOrderStatusHistory_purchaseOrderId_idx" ON "PurchaseOrderStatusHistory"("purchaseOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "StockReceipt_seq_key" ON "StockReceipt"("seq");

-- CreateIndex
CREATE INDEX "StockReceipt_status_idx" ON "StockReceipt"("status");

-- CreateIndex
CREATE INDEX "StockReceipt_supplierId_idx" ON "StockReceipt"("supplierId");

-- CreateIndex
CREATE INDEX "StockReceipt_purchaseOrderId_idx" ON "StockReceipt"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "StockReceipt_warehouseId_idx" ON "StockReceipt"("warehouseId");

-- CreateIndex
CREATE INDEX "StockReceipt_createdAt_idx" ON "StockReceipt"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockReceiptItem_inventoryLotId_key" ON "StockReceiptItem"("inventoryLotId");

-- CreateIndex
CREATE INDEX "StockReceiptItem_receiptId_idx" ON "StockReceiptItem"("receiptId");

-- CreateIndex
CREATE INDEX "StockReceiptItem_catalogProductId_idx" ON "StockReceiptItem"("catalogProductId");

-- CreateIndex
CREATE INDEX "StockReceiptItem_purchaseOrderItemId_idx" ON "StockReceiptItem"("purchaseOrderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "StockReceiptCost_paymentId_key" ON "StockReceiptCost"("paymentId");

-- CreateIndex
CREATE INDEX "StockReceiptCost_receiptId_idx" ON "StockReceiptCost"("receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceType_key_key" ON "PriceType"("key");

-- CreateIndex
CREATE INDEX "ProductPrice_priceTypeId_idx" ON "ProductPrice"("priceTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductPrice_catalogProductId_priceTypeId_key" ON "ProductPrice"("catalogProductId", "priceTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderStageConfig_key_key" ON "OrderStageConfig"("key");

-- CreateIndex
CREATE INDEX "OrderStageConfig_sortOrder_idx" ON "OrderStageConfig"("sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "OrderCancelReason_label_key" ON "OrderCancelReason"("label");

-- CreateIndex
CREATE INDEX "OrderEditLog_orderId_editedAt_idx" ON "OrderEditLog"("orderId", "editedAt");

-- CreateIndex
CREATE INDEX "OrderEditLog_batchId_idx" ON "OrderEditLog"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderExpense_paymentId_key" ON "OrderExpense"("paymentId");

-- CreateIndex
CREATE INDEX "OrderExpense_orderId_idx" ON "OrderExpense"("orderId");

-- CreateIndex
CREATE INDEX "OrderExpense_payer_idx" ON "OrderExpense"("payer");

-- CreateIndex
CREATE UNIQUE INDEX "HelpTicket_seq_key" ON "HelpTicket"("seq");

-- CreateIndex
CREATE INDEX "HelpTicket_userId_createdAt_idx" ON "HelpTicket"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "HelpTicket_status_createdAt_idx" ON "HelpTicket"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VoiceAlias_targetType_targetId_idx" ON "VoiceAlias"("targetType", "targetId");

-- CreateIndex
CREATE UNIQUE INDEX "VoiceAlias_userId_phraseNorm_key" ON "VoiceAlias"("userId", "phraseNorm");

-- CreateIndex
CREATE INDEX "DailyReport_reportDate_idx" ON "DailyReport"("reportDate");

-- CreateIndex
CREATE INDEX "DailyReport_status_idx" ON "DailyReport"("status");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReport_userId_reportDate_key" ON "DailyReport"("userId", "reportDate");

-- CreateIndex
CREATE INDEX "DailyReportLine_reportId_idx" ON "DailyReportLine"("reportId");

-- CreateIndex
CREATE INDEX "Attendance_date_clockIn_idx" ON "Attendance"("date", "clockIn");

-- CreateIndex
CREATE INDEX "ClientProfile_archivedAt_idx" ON "ClientProfile"("archivedAt");

-- CreateIndex
CREATE INDEX "ClientProfile_lastOrderAt_idx" ON "ClientProfile"("lastOrderAt");

-- CreateIndex
CREATE INDEX "Order_stageId_idx" ON "Order"("stageId");

-- CreateIndex
CREATE INDEX "Order_cancelReasonId_idx" ON "Order"("cancelReasonId");

-- CreateIndex
CREATE INDEX "Order_sellerEmployeeId_createdAt_idx" ON "Order"("sellerEmployeeId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_clientId_createdAt_idx" ON "Order"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_status_createdAt_idx" ON "Order"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_categoryId_date_idx" ON "Payment"("categoryId", "date");

-- CreateIndex
CREATE INDEX "Payment_accountId_date_idx" ON "Payment"("accountId", "date");

-- CreateIndex
CREATE INDEX "Payment_counterpartyId_date_idx" ON "Payment"("counterpartyId", "date");

-- CreateIndex
CREATE INDEX "ProductPriceHistory_priceTypeId_idx" ON "ProductPriceHistory"("priceTypeId");

-- CreateIndex
CREATE INDEX "StockMovement_stockReceiptId_idx" ON "StockMovement"("stockReceiptId");

-- CreateIndex
CREATE INDEX "StockMovement_type_createdAt_idx" ON "StockMovement"("type", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_catalogProductId_createdAt_idx" ON "StockMovement"("catalogProductId", "createdAt");

-- AddForeignKey
ALTER TABLE "ProductPriceHistory" ADD CONSTRAINT "ProductPriceHistory_priceTypeId_fkey" FOREIGN KEY ("priceTypeId") REFERENCES "PriceType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_stockReceiptId_fkey" FOREIGN KEY ("stockReceiptId") REFERENCES "StockReceipt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "OrderStageConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_cancelReasonId_fkey" FOREIGN KEY ("cancelReasonId") REFERENCES "OrderCancelReason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Counterparty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_catalogProductId_fkey" FOREIGN KEY ("catalogProductId") REFERENCES "CatalogProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderStatusHistory" ADD CONSTRAINT "PurchaseOrderStatusHistory_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceipt" ADD CONSTRAINT "StockReceipt_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Counterparty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceipt" ADD CONSTRAINT "StockReceipt_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceipt" ADD CONSTRAINT "StockReceipt_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceiptItem" ADD CONSTRAINT "StockReceiptItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "StockReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceiptItem" ADD CONSTRAINT "StockReceiptItem_catalogProductId_fkey" FOREIGN KEY ("catalogProductId") REFERENCES "CatalogProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceiptItem" ADD CONSTRAINT "StockReceiptItem_purchaseOrderItemId_fkey" FOREIGN KEY ("purchaseOrderItemId") REFERENCES "PurchaseOrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceiptItem" ADD CONSTRAINT "StockReceiptItem_inventoryLotId_fkey" FOREIGN KEY ("inventoryLotId") REFERENCES "InventoryLot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceiptCost" ADD CONSTRAINT "StockReceiptCost_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "StockReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceiptCost" ADD CONSTRAINT "StockReceiptCost_paidToId_fkey" FOREIGN KEY ("paidToId") REFERENCES "Counterparty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReceiptCost" ADD CONSTRAINT "StockReceiptCost_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductPrice" ADD CONSTRAINT "ProductPrice_catalogProductId_fkey" FOREIGN KEY ("catalogProductId") REFERENCES "CatalogProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductPrice" ADD CONSTRAINT "ProductPrice_priceTypeId_fkey" FOREIGN KEY ("priceTypeId") REFERENCES "PriceType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderEditLog" ADD CONSTRAINT "OrderEditLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderExpense" ADD CONSTRAINT "OrderExpense_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderExpense" ADD CONSTRAINT "OrderExpense_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Counterparty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderExpense" ADD CONSTRAINT "OrderExpense_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReportLine" ADD CONSTRAINT "DailyReportLine_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "DailyReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ═══ F1: boshlang'ich ma'lumotlar (faqat qo'shish, mavjud qatorlar o'zgarmaydi) ═══

-- Narx turlari
INSERT INTO "PriceType" ("id","key","label","description","editPermission","isSystem","isActive","sortOrder","updatedAt") VALUES
 ('pt_wholesale','WHOLESALE','Ulgurji','Ulgurji (optom) narx','catalog.price_edit',true,true,10,CURRENT_TIMESTAMP),
 ('pt_piece','PIECE','Dona','Dona (chakana) narx','catalog.price_edit',true,true,20,CURRENT_TIMESTAMP),
 ('pt_street','STREET','Ko''cha','Ko''cha narxi','catalog.price_edit',true,true,30,CURRENT_TIMESTAMP),
 ('pt_acquaintance','ACQUAINTANCE','Tanish','Tanish-bilish uchun narx','catalog.price_edit',true,true,40,CURRENT_TIMESTAMP),
 ('pt_min','MIN','Minimal','Eng past sotish narxi','catalog.price_edit',true,true,50,CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Mavjud basePrice -> Dona, minPrice -> Minimal (asl ustunlar o'zgarmaydi)
INSERT INTO "ProductPrice" ("id","catalogProductId","priceTypeId","amount","currency","updatedAt")
SELECT 'pp_' || md5(p."id" || 'PIECE'), p."id", 'pt_piece', p."basePrice", p."basePriceCurrency", CURRENT_TIMESTAMP
FROM "CatalogProduct" p WHERE p."basePrice" IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO "ProductPrice" ("id","catalogProductId","priceTypeId","amount","currency","updatedAt")
SELECT 'pp_' || md5(p."id" || 'MIN'), p."id", 'pt_min', p."minPrice", p."minPriceCurrency", CURRENT_TIMESTAMP
FROM "CatalogProduct" p WHERE p."minPrice" IS NOT NULL
ON CONFLICT DO NOTHING;

-- Bekor qilish sabablari
INSERT INTO "OrderCancelReason" ("id","label","sortOrder") VALUES
 ('ocr_client_refused','Mijoz rad etdi',10),
 ('ocr_price','Narx to''g''ri kelmadi',20),
 ('ocr_no_stock','Mahsulot omborda yo''q',30),
 ('ocr_no_answer','Mijoz javob bermadi',40),
 ('ocr_mistake','Xato kiritilgan',50),
 ('ocr_other','Boshqa',90)
ON CONFLICT ("label") DO NOTHING;

-- Buyurtma bosqichlari (har OrderStatus uchun bittadan + "Yetkazib berish")
INSERT INTO "OrderStageConfig" ("id","key","label","color","sortOrder","mapsToStatus","types","isTerminal","opensDeliveryForm","isActive","isSystem","updatedAt") VALUES
 ('stage_YANGI_SOROV','YANGI_SOROV','Yangi so''rov','slate',1,'YANGI_SOROV','{RETAIL,WHOLESALE,POS}',false,false,true,false,CURRENT_TIMESTAMP),
 ('stage_MASLAHAT_BERILDI','MASLAHAT_BERILDI','Maslahat berildi','slate',2,'MASLAHAT_BERILDI','{RETAIL,WHOLESALE}',false,false,true,false,CURRENT_TIMESTAMP),
 ('stage_NARX_KELISHILDI','NARX_KELISHILDI','Narx kelishildi','blue',3,'NARX_KELISHILDI','{RETAIL,WHOLESALE}',false,false,true,false,CURRENT_TIMESTAMP),
 ('stage_BUYURTMA_OLINDI','BUYURTMA_OLINDI','Buyurtma olindi','amber',10,'BUYURTMA_OLINDI','{RETAIL,WHOLESALE}',false,false,true,false,CURRENT_TIMESTAMP),
 ('stage_YETKAZILMOQDA','YETKAZILMOQDA','Yetkazilmoqda','blue',20,'YETKAZILMOQDA','{RETAIL,WHOLESALE}',false,true,true,false,CURRENT_TIMESTAMP),
 ('stage_YAKUNLANDI','YAKUNLANDI','Yakunlandi','emerald',30,'YAKUNLANDI','{RETAIL,WHOLESALE,POS}',true,false,true,false,CURRENT_TIMESTAMP),
 ('stage_PROPOSAL','PROPOSAL','Taklif','slate',100,'PROPOSAL','{MANUFACTURING}',false,false,false,false,CURRENT_TIMESTAMP),
 ('stage_NEW','NEW','Yangi','slate',110,'NEW','{MANUFACTURING}',false,false,true,false,CURRENT_TIMESTAMP),
 ('stage_PROCESSING','PROCESSING','Ishlanmoqda','amber',120,'PROCESSING','{MANUFACTURING}',false,false,true,false,CURRENT_TIMESTAMP),
 ('stage_READY','READY','Tayyor','blue',130,'READY','{MANUFACTURING}',false,false,true,false,CURRENT_TIMESTAMP),
 ('stage_DELIVERY','DELIVERY','Yetkazib berish','violet',140,'READY','{MANUFACTURING}',false,true,true,false,CURRENT_TIMESTAMP),
 ('stage_DELIVERED','DELIVERED','Yetkazildi','emerald',150,'DELIVERED','{MANUFACTURING}',true,false,true,false,CURRENT_TIMESTAMP),
 ('stage_CANCELLED','CANCELLED','Bekor bo''ldi','rose',900,'CANCELLED','{}',true,false,true,true,CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Mavjud buyurtmalarni o'z bosqichiga bog'lash
UPDATE "Order" o SET "stageId" = s."id" FROM "OrderStageConfig" s
 WHERE o."stageId" IS NULL AND s."key" = o."status"::text;

-- Mijozning oxirgi buyurtma sanasi (90 kunlik arxiv uchun)
UPDATE "ClientProfile" cp SET "lastOrderAt" = x.m
 FROM (SELECT "clientId", MAX("createdAt") AS m FROM "Order" WHERE "clientId" IS NOT NULL GROUP BY "clientId") x
 WHERE cp."counterpartyId" = x."clientId" AND cp."lastOrderAt" IS NULL;
