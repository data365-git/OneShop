-- Additiv: mijozga mas'ul sotuvchi (mavjud yozuvlar o'zgarmaydi, ownerId = NULL)
ALTER TABLE "Counterparty" ADD COLUMN "ownerId" TEXT;
CREATE INDEX "Counterparty_ownerId_idx" ON "Counterparty"("ownerId");
ALTER TABLE "Counterparty" ADD CONSTRAINT "Counterparty_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
