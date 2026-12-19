-- CreateTable
CREATE TABLE "PriceType" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductPrice" (
    "id" TEXT NOT NULL,
    "catalogProductId" TEXT NOT NULL,
    "priceTypeId" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'UZS',
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'catalog',
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'APPLIED',
    "summary" JSONB NOT NULL,
    "details" JSONB NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PriceType_key_key" ON "PriceType"("key");
CREATE UNIQUE INDEX "ProductPrice_catalogProductId_priceTypeId_key" ON "ProductPrice"("catalogProductId", "priceTypeId");
CREATE INDEX "ProductPrice_priceTypeId_idx" ON "ProductPrice"("priceTypeId");
CREATE INDEX "ImportBatch_fileHash_idx" ON "ImportBatch"("fileHash");
CREATE INDEX "ImportBatch_createdAt_idx" ON "ImportBatch"("createdAt");

-- AddForeignKey
ALTER TABLE "ProductPrice" ADD CONSTRAINT "ProductPrice_catalogProductId_fkey" FOREIGN KEY ("catalogProductId") REFERENCES "CatalogProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductPrice" ADD CONSTRAINT "ProductPrice_priceTypeId_fkey" FOREIGN KEY ("priceTypeId") REFERENCES "PriceType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Sukut narx turlari
INSERT INTO "PriceType" ("id","key","name","sortOrder","isSystem") VALUES
 ('pt_dona','DONA','Dona',0,true),
 ('pt_ulgurji','ULGURJI','Ulgurji (optom)',1,true),
 ('pt_kocha','KOCHA','Ko''cha',2,false),
 ('pt_tanish','TANISH','Tanish',3,false),
 ('pt_minimal','MINIMAL','Minimal',4,true);

-- Mavjud basePrice / minPrice -> DONA / MINIMAL narxlari (eski ustunlar o'zgarmaydi)
INSERT INTO "ProductPrice" ("id","catalogProductId","priceTypeId","price","currency","updatedAt")
SELECT 'pp_d_' || "id", "id", 'pt_dona', "basePrice", "basePriceCurrency", CURRENT_TIMESTAMP
FROM "CatalogProduct" WHERE "basePrice" IS NOT NULL AND "basePrice" > 0;
INSERT INTO "ProductPrice" ("id","catalogProductId","priceTypeId","price","currency","updatedAt")
SELECT 'pp_m_' || "id", "id", 'pt_minimal', "minPrice", "minPriceCurrency", CURRENT_TIMESTAMP
FROM "CatalogProduct" WHERE "minPrice" IS NOT NULL AND "minPrice" > 0;
