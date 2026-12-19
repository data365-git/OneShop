-- OS-164: bosqich tavsifi (qo'shuvchi)
ALTER TABLE "OrderStage" ADD COLUMN "description" TEXT;

-- OS-162: CRM bosqichlari va "Taklif" sukut bo'yicha yashiriladi (ma'lumot o'chmaydi,
-- Sozlamalardan qayta ko'rsatish mumkin).
UPDATE "OrderStage"
SET "hidden" = true
WHERE "isSystem" = true
  AND "status" IN ('YANGI_SOROV', 'MASLAHAT_BERILDI', 'NARX_KELISHILDI', 'PROPOSAL');
