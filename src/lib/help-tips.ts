// "!" izoh matnlari: bitta joyda, sahifalar faqat kalitni beradi (<Tip k="prognoz" />).
// Matnlarda uzun tire yo'q.
export const HELP_TIPS = {
  prognoz:
    "Prognoz: byudjet, takroriy va rejalangan to'lovlar asosida yil oxirigacha hisoblarda pul qancha qolishini oldindan ko'rsatadi. Bu taxmin, haqiqiy natija emas.",
  "prognoz-ombor":
    "Prognoz: oxirgi davrdagi o'rtacha kunlik sotuvga qarab, hozirgi qoldiq necha kunga yetishini va qachon zakaz berish kerakligini hisoblaydi.",
  byudjet:
    "Byudjet: oy yoki yil uchun kirim va chiqim rejasi. Reja bilan haqiqiy natija (fakt) yonma-yon ko'rsatiladi, farqi qizil yoki yashil bo'ladi.",
  "reja-fakt": "Reja - byudjetda belgilangan summa, fakt - shu davrda haqiqatda bo'lgan to'lovlar yig'indisi. Farq = fakt minus reja.",
  takroriy:
    "Takroriy to'lov: har oy yoki har hafta bir xil summada qaytariladigan to'lov (ijara, maosh). Tizim uni o'z vaqtida o'zi yozadi va prognozga qo'shadi.",
  tannarx:
    "Tannarx: mahsulotni omborga qancha pulga olib kelganingiz (kirim narxi, kursi va xarajatlar bilan). Foyda = sotuv narxi minus tannarx. Partiyalar bo'yicha o'rtacha olinadi.",
  kurs: "Kurs: bir dollarning so'mdagi narxi. Dollarda kirim yoki to'lov shu kunning kursi bilan so'mga o'giriladi va saqlanadi, keyin kurs o'zgarsa ham eski yozuv o'zgarmaydi.",
  marja: "Marja: sotuvdan tushgan pulning qancha qismi foyda bo'lib qolishi. Marja = (sotuv - tannarx) / sotuv, foizda.",
  "kutilayotgan-balans":
    "Kutilayotgan balans: hozirgi qoldiq plyus kutilayotgan kirimlar minus kutilayotgan chiqimlar. Hali amalga oshmagan to'lovlar ham hisobga olinadi.",
} as const;

export type HelpTipKey = keyof typeof HELP_TIPS;
