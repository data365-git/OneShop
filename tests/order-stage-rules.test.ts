import { describe, expect, it } from "vitest";
import {
  MANUFACTURING_FLOW,
  RETAIL_FLOW,
  LEGACY_HIDDEN_STATUSES,
  allowedTransitions,
  canTransition,
  isFullyPaid,
  debtConfirmText,
  debtHistoryNote,
  debtNotAcknowledgedText,
  debtToAcknowledge,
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

describe("OS-182: qarz bilan yakunlash - ogohlantirish (taqiq emas)", () => {
  it("to'lanmagan buyurtma Yakunlandi'da tasdiq talab qiladi, summa qoldiq", () => {
    expect(debtToAcknowledge("RETAIL", "YAKUNLANDI", { total: 100000, paid: 0 })).toBe(100000);
  });
  it("qisman (avans) to'langan: faqat qoldiq", () => {
    expect(debtToAcknowledge("RETAIL", "YAKUNLANDI", { total: 100000, paid: 40000 })).toBe(60000);
  });
  it("to'liq to'langan - tasdiq so'ralmaydi", () => {
    expect(debtToAcknowledge("RETAIL", "YAKUNLANDI", { total: 100000, paid: 100000 })).toBe(0);
  });
  it("Yetkazilmoqda va Yetkazildi o'tishida to'lov tekshirilmaydi", () => {
    expect(debtToAcknowledge("RETAIL", "YETKAZILMOQDA", { total: 100, paid: 0 })).toBe(0);
    expect(debtToAcknowledge("MANUFACTURING", "DELIVERED", { total: 5, paid: 1 })).toBe(0);
    expect(debtToAcknowledge("MANUFACTURING", "PROCESSING", { total: 100, paid: 0 })).toBe(0);
  });
  it("kassa (bir martalik) sotuvda tekshirilmaydi", () => {
    expect(debtToAcknowledge("POS", "YAKUNLANDI", { total: 100, paid: 0 })).toBe(0);
  });
  it("summasi 0 buyurtmada qoldiq yo'q; kasr farqi (0.005) qarz emas", () => {
    expect(debtToAcknowledge("RETAIL", "YAKUNLANDI", { total: 0, paid: 0 })).toBe(0);
    expect(debtToAcknowledge("RETAIL", "YAKUNLANDI", { total: 100.005, paid: 100 })).toBe(0);
  });
  it("matnlar: tasdiq oynasi, server 409 xabari, tarix yozuvi", () => {
    expect(debtConfirmText(465000)).toBe("To'lanmagan qoldiq: 465 000 so'm. Baribir yakunlaysizmi? Qoldiq mijoz qarzida qoladi.");
    expect(debtNotAcknowledgedText(465000)).toContain("acknowledgeDebt");
    expect(debtHistoryNote(465000)).toBe("qarz bilan yakunlandi, qoldiq 465 000 so'm");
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
