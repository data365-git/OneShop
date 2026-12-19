-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "stageId" TEXT;

-- CreateTable
CREATE TABLE "OrderStage" (
    "id" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'slate',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderStage_status_idx" ON "OrderStage"("status");

-- CreateIndex
CREATE INDEX "OrderStage_sortOrder_idx" ON "OrderStage"("sortOrder");

-- CreateIndex
CREATE INDEX "Order_stageId_idx" ON "Order"("stageId");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "OrderStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

