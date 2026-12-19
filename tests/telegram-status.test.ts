import { describe, expect, it } from "vitest";
import { diagnose, type StatusInput } from "@/lib/bot/status-core";

const ok: StatusInput = {
  botConfigured: true,
  webhookSecretSet: true,
  openrouter: true,
  gemini: false,
  user: { isActive: true, locked: false, telegramChatId: "123456", canWriteFinance: true },
};

describe("diagnose (OS-068: rahbar akkaunti)", () => {
  it("hammasi joyida: ulangan va tayyor", () => {
    const s = diagnose(ok);
    expect(s).toEqual({ telegramLinked: true, voiceReady: true, problems: [] });
  });
  it("rahbar Telegrami ulanmagan", () => {
    const s = diagnose({ ...ok, user: { ...ok.user, telegramChatId: null } });
    expect(s.telegramLinked).toBe(false);
    expect(s.voiceReady).toBe(false);
    expect(s.problems.map((p) => p.code)).toEqual(["NOT_LINKED"]);
    expect(s.problems[0].fix).toMatch(/Telegramni ulash/);
  });
  it("webhook secret yo'q: production'da bot 401 beradi", () => {
    expect(diagnose({ ...ok, webhookSecretSet: false }).problems.map((p) => p.code)).toContain("WEBHOOK_SECRET");
  });
  it("hech qanday STT kaliti yo'q; bittasi bo'lsa yetarli", () => {
    expect(diagnose({ ...ok, openrouter: false, gemini: false }).problems.map((p) => p.code)).toContain("VOICE_KEY");
    expect(diagnose({ ...ok, openrouter: false, gemini: true }).voiceReady).toBe(true);
  });
  it("faol emas / bloklangan / ruxsat yo'q alohida aytiladi", () => {
    const s = diagnose({ ...ok, user: { ...ok.user, isActive: false, locked: true, canWriteFinance: false } });
    expect(s.problems.map((p) => p.code)).toEqual(["INACTIVE", "LOCKED", "NO_PERMISSION"]);
  });
  it("bot kaliti yo'q", () => {
    expect(diagnose({ ...ok, botConfigured: false }).problems[0].code).toBe("BOT_TOKEN");
  });
  it("natijada kalitlarning o'zi yo'q (faqat bor/yo'q)", () => {
    const text = JSON.stringify(diagnose({ ...ok, openrouter: false }));
    expect(text).not.toMatch(/sk-|AIza|bot\d+:/);
  });
});
