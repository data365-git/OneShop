-- Additive only: Telegram bot kirim-chiqim qoralamalari (tasdiqlanmaguncha pul yozilmaydi).
CREATE TABLE "telegram_finance_drafts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceText" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "paymentIds" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telegram_finance_drafts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "telegram_finance_drafts_userId_status_idx" ON "telegram_finance_drafts"("userId", "status");
