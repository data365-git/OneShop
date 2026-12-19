// Ovozli kirim-chiqim: haqiqiy gaplar to'plami. Summa, yo'nalish va valyuta noto'g'ri
// aniqlansa pul xato yoziladi, shuning uchun har bir ibora alohida tekshiriladi.
// null - bot taxmin qilmaydi, tugma bilan so'raydi ("non oldim" - kirimmi, xaridmi noaniq).
import { describe, expect, it } from "vitest";
import { detectAmount, detectCurrency, detectDate, detectKind } from "@/lib/finance-voice-core";

const PHRASES: [string, number, "IN" | "OUT" | null, string | null][] = [
  ["Kassadan besh yuz ming so'm to'ladim",500000,"OUT","UZS"],
  ["Bir yarim million so'm kirim bo'ldi",1500000,"IN","UZS"],
  ["ikki yarim million berdim",2500000,"OUT",null],
  ["yarim million so'm oldim",500000,"IN","UZS"],
  ["bir million ikki yuz ellik ming so'm chiqim",1250000,"OUT","UZS"],
  ["3 mln 200 ming tushdi",3200000,"IN",null],
  ["yuz ellik dollar berdim",150,"OUT","USD"],
  ["150$ xarajat",150,"OUT","USD"],
  ["$150 to'ladim",150,"OUT","USD"],
  ["1,5 mln so'm avans berdim",1500000,"OUT","UZS"],
  ["Karimga 300 000 so'm berdim",300000,"OUT","UZS"],
  ["Karimdan 300 ming oldim",300000,"IN",null],
  ["Karim 300 ming berdi",300000,"IN",null],
  ["Karim menga 2 million to'ladi",2000000,"IN",null],
  ["mijoz pul to'ladi 700 ming",700000,"IN",null],
  ["Ijara uchun to'lov 4 million",4000000,null,null],
  ["20 dona polizol uchun 5 million to'ladim",5000000,"OUT",null],
  ["5 ta ishchiga 200 mingdan 1 million berdim",1000000,"OUT",null],
  ["15 dekabr kuni 600 ming so'm to'ladim",600000,"OUT","UZS"],
  ["05.12 da 600 ming to'ladim",600000,"OUT",null],
  ["yigirma besh ming so'mga suv oldim",25000,"OUT","UZS"],
  ["non oldim 12 ming",12000,null,null],
  ["o'n ikki ming besh yuz so'm",12500,null,"UZS"],
  ["to'qqiz yuz ming so'm oylik berdim",900000,"OUT","UZS"],
  ["Заплатил поставщику два миллиона сум",2000000,"OUT","UZS"],
  ["Получил от клиента пятьсот тысяч",500000,"IN",null],
  ["Поступило 1 200 000 сум",1200000,"IN","UZS"],
  ["оплатили аренду 3 млн",3000000,"OUT",null],
  ["ikki ming yigirma oltinchi yil uchun 5 mln to'ladim",5000000,"OUT",null],
  ["mashinaga yuz mingga benzin quydim",100000,"OUT",null],
  ["qaytardim 100 ming",100000,"OUT",null],
  ["Akmaldan qarz 400 ming qaytdi",400000,"IN",null],
  ["kommunalga 350 ming ketdi",350000,"OUT",null],
  ["bir million",1000000,null,null],
  ["1.5 million",1500000,null,null],
  ["1 500 000",1500000,null,null],
  ["2,500,000 so'm",2500000,null,"UZS"],
  ["telefon 998901234567 ga 50 ming",50000,null,null],
  ["uch yuz evro oldim",300,"IN","EUR"],
  ["o'ttiz ming rubl berdim",30000,"OUT","RUB"],
  ["yetti yuz ellik",750,null,null]
];

describe("ovozli iboralar", () => {
  it.each(PHRASES)("%s", (text, amount, kind, cur) => {
    expect(detectAmount(text)).toBe(amount);
    expect(detectKind(text)).toBe(kind);
    expect(detectCurrency(text)).toBe(cur);
  });
});

describe("sana (bugun 2026-12-15, seshanba)", () => {
  const T = "2026-12-15";
  it.each([
    ["1.5 million so'm to'ladim", null],
    ["1.10 mln berdim", null],
    ["12.05 kg uchun 50 ming", null],
    ["1,5 mln to'ladim", null],
    ["kecha to'ladim", "2026-12-14"],
    ["05.12 da 600 ming", "2026-12-05"],
    ["15 dekabr kuni", "2026-12-15"],
    ["25 dekabr kuni to'langan", "2025-12-25"],
    ["uch kun oldin berdim", "2026-12-12"],
    ["dushanba kuni", "2026-12-14"],
    ["o'tgan seshanba", "2026-12-08"],
    ["31.02.2026", null],
    // ismlar va shahar hafta kuni emas
    ["Jumaboyga 500 ming berdim", null],
    ["Jumayevdan 2 million oldim", null],
    ["Juma akaga 300 ming berdim", null],
    ["Dushanbaga yuk uchun 700 ming", null],
    ["juma kuni 500 ming to'ladim", "2026-12-11"],
    ["o'tgan juma 500 ming to'ladim", "2026-12-11"],
    ["jumada 500 ming to'ladim", "2026-12-11"],
    ["payshanbada berdim", "2026-12-10"],
    ["shanba kuni tushdi", "2026-12-12"],
  ])("%s", (text, iso) => expect(detectDate(text, T)).toBe(iso));
});
