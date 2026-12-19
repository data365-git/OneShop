// Vidjet chegaralari (Telegram serveri shu qiymatlardan oshsa rad etadi).
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CATALOG_PAGE, ORDER_CARD_HTML, catalogHtml, packCard, parseCatalogQuery } from "@/lib/bot/widgets";

const sizes = (h: string) => [Buffer.byteLength(h), deflateSync(Buffer.from(h), { level: 9 }).length];
const NAMES = ["Полизол гидроизоляция стандарт 33 кг", "Folgali izolyatsiya 3 mm", "Bitum mastika (idish 18 kg)", "Праймер битумный 10 л", "Ruberoid RKP-350 15 m²", "Penoplex 50 mm 1200x600", "Geotekstil 200 g/m² 50 m", "Tom qoplamasi yashil"];
const items = NAMES.slice(0, CATALOG_PAGE).map((n, i) => ({ n: n.padEnd(60, "ж" + i), p: 123456789 + i * 7, u: "dona" }));

describe("vidjetlar", () => {
  it("HTML 32 KB dan, siqilgani 4 KB dan kichik (zaxira bilan)", () => {
    for (const h of [ORDER_CARD_HTML, catalogHtml(items, items.map(() => 999))]) {
      const [raw, zipped] = sizes(h);
      expect(raw).toBeLessThan(32768);
      expect(zipped).toBeLessThan(3900);
      expect(h).not.toContain("\u0000");
    }
  });
  it("mahsulot nomi kodni buza olmaydi", () => {
    const h = catalogHtml([{ n: "</script><script>alert(1)</script>", p: 1, u: "dona" }], [0]);
    expect(h.match(/<\/script>/g)).toHaveLength(1);
  });
  it("karta ma'lumoti doim 1024 baytga sig'adi", () => {
    const big = packCard({ o: "BZ-1", t: ["Қабул қилинди".repeat(3), "Йўлда".repeat(5), "Етказилди".repeat(5)], i: 1, s: "1 000 000 so'm", r: "ж".repeat(200), w: "ж".repeat(400), p: "+998901234567", e: "01.01.2026" });
    expect(Buffer.byteLength(big)).toBeLessThanOrEqual(1024);
    expect(JSON.parse(big).o).toBe("BZ-1");
  });
  it("eng katta tanlov ham 64 baytga sig'adi va qat'iy tekshiriladi", () => {
    const q = "c:" + items.map((_, i) => `${i}x999`).join(",");
    expect(Buffer.byteLength(q)).toBeLessThanOrEqual(64);
    expect(parseCatalogQuery(q, CATALOG_PAGE)).toHaveLength(CATALOG_PAGE);
    for (const bad of ["c:", "c:9x1", "c:0x0", "c:0x1,0x2", "c:0x-1", "x:0x1", "c:0x1;1x1", "c:0x1000"]) expect(parseCatalogQuery(bad, 8)).toBeNull();
  });
});
