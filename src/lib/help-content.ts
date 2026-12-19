// Yordam (bilimlar bazasi): hozircha statik kontent. Keyin bazaga ko'chadi.
// Matnlarda uzun tire yo'q. Video darsliklar tayyor bo'lganda `video` maydoni to'ldiriladi.

export interface HelpArticle {
  id: string;
  section: string;
  title: string;
  /** Qisqa qadamlar yoki izoh */
  steps: string[];
  /** Qidiruv uchun qo'shimcha so'zlar */
  keywords?: string[];
  /** Video havola (hozircha yo'q) */
  video?: string;
  /** Tegishli sahifa */
  href?: string;
}

export const HELP_SECTIONS = ["Buyurtma", "Kirim", "Kassa", "Moliya", "Xavfsizlik"] as const;

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "order-create",
    section: "Buyurtma",
    title: "Yangi buyurtma qanday yaratiladi",
    href: "/buyurtmalar/yangi",
    steps: [
      "Chap menyudan Buyurtmalar bo'limiga kiring va «Yangi buyurtma» tugmasini bosing.",
      "Mijozni tanlang. Ro'yxatda yo'q bo'lsa, shu oynaning o'zida yangi mijoz qo'shing.",
      "Mahsulotni qidirib tanlang, miqdorini kiriting. Omborda qoldiq mahsulot yonida ko'rinadi.",
      "Kerak bo'lsa chegirma va yetkazish ma'lumotini kiriting, so'ng saqlang.",
    ],
    keywords: ["zakaz", "mijoz", "mahsulot", "chegirma", "yetkazish"],
  },
  {
    id: "order-stage",
    section: "Buyurtma",
    title: "Buyurtma holatini o'zgartirish",
    href: "/buyurtmalar",
    steps: [
      "Buyurtmalar sahifasida buyurtmani oching.",
      "Holat yorlig'ini bosib keyingi bosqichga o'tkazing. Bekor qilishda sababni tanlang.",
      "Bekor qilingan buyurtma o'chmaydi: yozuv qoladi, ombor va pul qaytariladi.",
    ],
    keywords: ["bosqich", "bekor", "status", "kanban"],
  },
  {
    id: "order-print",
    section: "Buyurtma",
    title: "Nakladnoyni chop etish yoki PDF qilish",
    steps: [
      "Buyurtmani oching.",
      "O'ng tepadagi nakladnoy, chop etish yoki PDF belgisini bosing (ustiga borsangiz nomi chiqadi).",
    ],
    keywords: ["nakladnoy", "chek", "pdf", "printer"],
  },
  {
    id: "stock-in",
    section: "Kirim",
    title: "Omborga tovar kirimi",
    href: "/omborxona",
    steps: [
      "Chap menyudan Ombor bo'limiga kiring.",
      "Mahsulotni tanlab, kelgan miqdor, narx va valyutani kiriting. Majburiy maydonlar qizil yulduzcha (*) bilan belgilangan.",
      "Dollarda kirim bo'lsa, o'sha kundagi kursni kiriting: u partiyada saqlanadi va tannarxga ta'sir qiladi.",
      "Saqlangach qoldiq avtomatik oshadi.",
    ],
    keywords: ["partiya", "kurs", "tannarx", "kirim qilish", "ombor"],
  },
  {
    id: "stock-low",
    section: "Kirim",
    title: "Kam qolgan tovarni ko'rish",
    href: "/omborxona?status=kam",
    steps: [
      "Ombor sahifasida «Kam qoldiq» kartochkasini bosing.",
      "Chegarani mahsulot kartochkasidagi kam qoldiq chegarasi maydonida o'zgartirasiz.",
    ],
    keywords: ["qoldiq", "chegara", "minimal"],
  },
  {
    id: "pos-sale",
    section: "Kassa",
    title: "Kassada sotish",
    href: "/pos",
    steps: [
      "Chap menyudan Kassa (POS) bo'limiga kiring.",
      "Mahsulotni bosib savatga qo'shing, miqdorini o'zgartiring.",
      "Mijozni tanlang, to'lov usulini belgilang va sotuvni yakunlang.",
    ],
    keywords: ["pos", "chek", "savat", "naqd", "karta"],
  },
  {
    id: "fin-expense",
    section: "Moliya",
    title: "Chiqim yoki kirim yozish",
    href: "/moliya/tranzaksiyalar",
    steps: [
      "Moliya > Tranzaksiyalar sahifasida yangi to'lov tugmasini bosing.",
      "Summa, valyuta, kategoriya, hisobni tanlang. Chek rasmi ixtiyoriy.",
      "Saqlangach hisob qoldig'i o'zgaradi. Xato bo'lsa yozuvni oching va tahrirlang.",
    ],
    keywords: ["tranzaksiya", "chiqim", "kirim", "kategoriya", "hisob", "chek"],
  },
  {
    id: "fin-forecast",
    section: "Moliya",
    title: "Prognoz va byudjet nima beradi",
    href: "/moliya/prognoz",
    steps: [
      "Byudjet: yil bo'yicha kirim va chiqim rejasi, keyin rejaga nisbatan haqiqiy natija ko'rinadi.",
      "Prognoz: byudjet, takroriy va rejalangan to'lovlar asosida yil oxirigacha pul yetadimi yoki yo'qligini ko'rsatadi.",
      "Murakkab joylar yonidagi «!» belgisini bosing yoki ustiga boring: qisqa izoh chiqadi.",
    ],
    keywords: ["prognoz", "byudjet", "reja", "fakt", "takroriy"],
  },
  {
    id: "sec-2fa",
    section: "Xavfsizlik",
    title: "Ikki bosqichli kirish va yangi qurilma",
    href: "/sozlamalar/xavfsizlik",
    steps: [
      "Sozlamalar > Xavfsizlik bo'limida ikki bosqichli kirishni (Telegram orqali) yoqing.",
      "Yangi qurilmadan kirilsa, rahbarga tepada qurilma belgisi chiqadi: uni bosib tasdiqlang yoki rad qiling.",
      "Kirishlar tarixi Xavfsizlik > Jurnal sahifasida saqlanadi.",
    ],
    keywords: ["2fa", "parol", "qurilma", "jurnal", "telegram", "kirish"],
  },
  {
    id: "sec-password",
    section: "Xavfsizlik",
    title: "Parolni almashtirish",
    href: "/sozlamalar",
    steps: [
      "Chap menyu pastidagi ismingizni bosing: Sozlamalar ochiladi.",
      "Profil bo'limida yangi parolni kiriting va saqlang.",
    ],
    keywords: ["parol", "profil", "chiqish"],
  },
];

export function searchHelp(query: string): HelpArticle[] {
  const q = query.trim().toLowerCase();
  if (!q) return HELP_ARTICLES;
  const words = q.split(/\s+/).filter(Boolean);
  return HELP_ARTICLES.filter((a) => {
    const hay = [a.title, a.section, ...a.steps, ...(a.keywords ?? [])].join(" ").toLowerCase();
    return words.every((x) => hay.includes(x));
  });
}
