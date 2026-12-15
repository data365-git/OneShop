-- Mijozga Telegramda yuborilgan jonli buyurtma kartasi (faqat yangi jadval, mavjud ma'lumotga tegmaydi)
CREATE TABLE "telegram_order_cards" (
    "orderId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "messageId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_order_cards_pkey" PRIMARY KEY ("orderId")
);

ALTER TABLE "telegram_order_cards" ADD CONSTRAINT "telegram_order_cards_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
