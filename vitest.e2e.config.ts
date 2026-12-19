// Telegram bot uchun end-to-end sinov: haqiqiy webhook kodi + haqiqiy (alohida) baza + soxta Telegram.
// Ishga tushirish: TG_E2E_DATABASE_URL="postgresql://.../oneshop_tg" npm run test:telegram
import { defineConfig } from "vitest/config";
import path from "node:path";

const url = process.env.TG_E2E_DATABASE_URL ?? "";
// Himoya: sinov ma'lumotni o'zgartiradi, shuning uchun faqat nomi "_tg" bilan tugagan bazada ishlaydi
if (!/\/[A-Za-z0-9_]+_tg(\?|$)/.test(url)) {
  throw new Error("TG_E2E_DATABASE_URL kerak va baza nomi _tg bilan tugashi shart (masalan oneshop_tg)");
}

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/e2e/**/*.e2e.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: url,
      TELEGRAM_BOT_TOKEN: "1:FAKE",
      TELEGRAM_WEBHOOK_SECRET: "e2e-secret",
      TELEGRAM_GROUP_CHAT_ID: "-100500",
      TELEGRAM_API_BASE: "http://telegram.test",
      OPENROUTER_API_KEY: "fake",
      GEMINI_API_KEY: "fake",
      TWO_FA_BOT_TOKEN: "2:FAKE",
      JWT_SECRET: "e2e",
      APP_URL: "https://erp.example.test",
      TELEGRAM_RECEIVE_WAIT_MS: "200",
    },
  },
});
