import { describe, expect, it } from "vitest";
import {
  MANUFACTURING_FLOW,
  RETAIL_FLOW,
  LEGACY_HIDDEN_STATUSES,
  allowedTransitions,
  canTransition,
  isFullyPaid,
  paymentBlock,
  stagesFor,
  suggestPrepare,
} from "@/lib/state-machine";

describe("OS-162: Taklif va CRM bosqichlari oqimda yo'q", () => {
  it("ishlab chiqarish oqimida Taklif yo'q", () => {
    expect(MANUFACTURING_FLOW).not.toContain("PROPOSAL");
    expect(stagesFor("MANUFACTURING")[0]).toBe("NEW");
  });
  it("eski Taklif buyurtmasi Yangi'ga yoki bekorga o'tadi", () => {
    expect(allowedTransitions("MANUFACTURING", "PROPOSAL").sort()).toEqual(["CANCELLED", "NEW"]);
  });
  it("eski CRM holatidagi chakana buyurtma Buyurtma olindi'ga o'tadi", () => {
    expect(canTransition("RETAIL", "YANGI_SOROV", "BUYURTMA_OLINDI")).toBe(true);
    expect(RETAIL_FLOW).not.toContain("YANGI_SOROV");
  });
  it("yashiriladigan holatlar ro'yxati", () => {
    expect(LEGACY_HIDDEN_STATUSES).toEqual(["YANGI_SOROV", "MASLAHAT_BERILDI", "NARX_KELISHILDI", "PROPOSAL"]);
  });
});

describe("OS-182: to'lov holati va bosqich", () => {
  it("to'lanmagan buyurtma Yakunlandi'ga o'tmaydi", () => {
    expect(paymentBlock("RETAIL", "YAKUNLANDI", { total: 100000, paid: 0 })).toMatch(/to'liq to'langan/);
  });
  it("qisman (avans) to'langan ham o'tmaydi, qarz summasi aytiladi", () => {
    expect(paymentBlock("RETAIL", "YAKUNLANDI", { total: 100000, paid: 40000 })).toContain("60");
  });
  it("to'liq to'langan o'tadi", () => {
    expect(paymentBlock("RETAIL", "YAKUNLANDI", { total: 100000, paid: 100000 })).toBeNull();
  });
  it("ishlab chiqarishda Yetkazildi (yakuniy) ham to'liq to'lovni talab qiladi", () => {
    expect(paymentBlock("MANUFACTURING", "DELIVERED", { total: 5, paid: 1 })).not.toBeNull();
    expect(paymentBlock("MANUFACTURING", "DELIVERED", { total: 5, paid: 5 })).toBeNull();
  });
  it("oraliq bosqichlar (tayyorlash, yo'lda) qarz bilan ham mumkin", () => {
    expect(paymentBlock("RETAIL", "YETKAZILMOQDA", { total: 100, paid: 0 })).toBeNull();
    expect(paymentBlock("MANUFACTURING", "PROCESSING", { total: 100, paid: 0 })).toBeNull();
  });
  it("kassa (bir martalik) sotuvda qoida tekshirilmaydi", () => {
    expect(paymentBlock("POS", "YAKUNLANDI", { total: 100, paid: 0 })).toBeNull();
  });
  it("summasi 0 buyurtmada qarz yo'q", () => {
    expect(paymentBlock("RETAIL", "YAKUNLANDI", { total: 0, paid: 0 })).toBeNull();
  });
  it("kasr farqi (0.005) qarz hisoblanmaydi", () => {
    expect(paymentBlock("RETAIL", "YAKUNLANDI", { total: 100.005, paid: 100 })).toBeNull();
  });
  it("isFullyPaid: summa 0 bo'lsa to'langan emas", () => {
    expect(isFullyPaid({ total: 0, paid: 0 })).toBe(false);
    expect(isFullyPaid({ total: 10, paid: 10 })).toBe(true);
  });
});

describe("OS-209: to'langan buyurtmaga 'Tayyorlashga o'tkazish' taklifi", () => {
  const paid = { total: 195000, paid: 195000 };
  it("to'langan ishlab chiqarish buyurtmasi Yangi'da - Ishlanmoqda taklif qilinadi", () => {
    expect(suggestPrepare("MANUFACTURING", "NEW", paid)).toBe("PROCESSING");
  });
  it("to'langan, eski CRM holatidagi chakana buyurtma - Buyurtma olindi", () => {
    expect(suggestPrepare("RETAIL", "YANGI_SOROV", paid)).toBe("BUYURTMA_OLINDI");
  });
  it("to'lanmagan yoki qisman - taklif yo'q", () => {
    expect(suggestPrepare("MANUFACTURING", "NEW", { total: 100, paid: 50 })).toBeNull();
    expect(suggestPrepare("MANUFACTURING", "NEW", { total: 100, paid: 0 })).toBeNull();
  });
  it("allaqachon tayyorlashda/yo'lda/yakunlangan/bekor - taklif yo'q", () => {
    for (const st of ["PROCESSING", "READY", "DELIVERED", "CANCELLED"] as const) {
      expect(suggestPrepare("MANUFACTURING", st, paid)).toBeNull();
    }
    for (const st of ["BUYURTMA_OLINDI", "YETKAZILMOQDA", "YAKUNLANDI", "CANCELLED"] as const) {
      expect(suggestPrepare("RETAIL", st, paid)).toBeNull();
    }
  });
  it("kassa sotuviga taklif yo'q; taklif har doim ruxsat etilgan o'tish", () => {
    expect(suggestPrepare("POS", "YANGI_SOROV", paid)).toBeNull();
    const t = suggestPrepare("WHOLESALE", "MASLAHAT_BERILDI", paid);
    expect(t && canTransition("WHOLESALE", "MASLAHAT_BERILDI", t)).toBe(true);
  });
  it("avtomatik o'tkazish yo'q: funksiya faqat bosqich nomini qaytaradi (holatni o'zgartirmaydi)", () => {
    expect(typeof suggestPrepare("MANUFACTURING", "NEW", paid)).toBe("string");
  });
});
