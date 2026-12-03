# OneShop - qo'shilgan imkoniyatlar

**Sana:** 2026-yil 3-dekabr
**Branch:** `claude/pensive-ride-vhomyw`
**Hajm:** 5 ta katta bo'lim, 150 ta fayl, 5 ta yangi migratsiya, 75 ta avtomatik test

Yuborilgan namuna kodlar (moliya, vazifalar, xodimlar, ruxsatlar) andoza sifatida o'rganildi va OneShop'ning o'z tuzilishi, rollari va bo'limlariga moslab yozildi. Akademiyaga xos qismlar (talabalar, darslar, darvoza va boshqalar) olinmadi.

---

## Mundarija

1. [Moliya: tranzaksiyalar](#1-moliya-tranzaksiyalar)
2. [Moliya: byudjet va prognoz](#2-moliya-byudjet-va-prognoz)
3. [Vazifalar](#3-vazifalar)
4. [Xodimlar](#4-xodimlar)
5. [Ruxsatlar](#5-ruxsatlar)
6. [Xavfsizlik bo'yicha tuzatishlar](#6-xavfsizlik-boyicha-tuzatishlar)
7. [Yangi sahifalar](#7-yangi-sahifalar)
8. [Ataylab qo'shilmagan qismlar](#8-ataylab-qoshilmagan-qismlar)
9. [Serverga chiqarish](#9-serverga-chiqarish)

---

## 1. Moliya: tranzaksiyalar

### Yagona "Yangi to'lov" oynasi
- Kirim, chiqim va hisoblar orasida ko'chirish bitta oynada
- To'lovni bir nechta kategoriyaga bo'lib yozish
- Komissiya (bank, terminal) alohida yoziladi
- Fayl biriktirish (chek, shartnoma)
- Takrorlanadigan to'lov qilib saqlash

### Har bir operatsiyada
- Holat, tranzaksiya va chek raqami, to'lov usuli
- Bo'lim, loyiha, mas'ul xodim, aniq vaqt
- O'sha kungi valyuta kursi va dollar ekvivalenti

### Ro'yxat bilan ishlash
- Operatsiyani tahrirlash
- Bir nechtasini tanlash, pastdagi xulosa paneli, ommaviy tahrir va o'chirish
- Kengaytirilgan filtrlar va chiplar, ustunlarni yoqish/o'chirish
- Chop etiladigan chek

### Korzina
- O'chirilgan operatsiyalar korzinaga tushadi
- Tiklash, butunlay o'chirish, korzinani tozalash

### Hisoblar (kassa va bank)
- Hisob ko'chirmasi - har qatordan keyingi qoldiq bilan
- Balansni to'g'rilash
- Hisob guruhlari, arxivlash
- Hisob o'chirilganda puli boshqa hisobga ko'chiriladi

### Yangi sahifalar
- **Kategoriyalar** - kirim va chiqim moddalari, ichki kategoriyalar, tartib
- **Bo'limlar** - har bo'lim bo'yicha hisobot
- **Takroriy to'lovlar** - ijara, kommunal kabi to'lovlar va muddat eslatmalari

### Boshqa
- Yangi `finance.manage` ruxsati (korzina, balans to'g'rilash, byudjet tasdiqlash)
- Ogohlantirishlar paneli
- Boshqa sahifalardagi hisoblar faqat tasdiqlangan va korzinada bo'lmagan operatsiyalarni oladi

---

## 2. Moliya: byudjet va prognoz

### Byudjet (smeta)
- Versiyalar: **qoralama → tasdiqlangan → arxiv**
- Nusxa olish va kelgusi yilga ko'chirish
- Standart moddalar so'nggi 3 oy o'rtachasidan avtomatik taklif qilinadi
- Moddalar manbai: qo'lda, oyliklardan yoki takroriy to'lovlardan
- Reja va haqiqat, bajarilish foizi, byudjetga kirmagan xarajatlar

### Moliyaviy prognoz
- Kassa qoldig'idan yil oxirigacha pul oqimi
- Hisobga olinadi:
  - mijozlar qarzi (bo'lib to'lash jadvali bo'yicha)
  - ta'minotchilarga qarzlar
  - rejalangan va kutilayotgan to'lovlar
- Kelgusi yil joriy yil oxiridagi prognozdan boshlanadi
- "Agar..." hisobi (masalan, sotuv 20% kamaysa)
- Pul yetishmasa tavsiyalar, versiyalarni solishtirish
- Chop etiladigan hisobot

### Rejalangan to'lovlar
- Holatlar: rejada / to'landi / bekor qilindi

---

## 3. Vazifalar

### Ko'rinishlar
- **Ro'yxat** - filtrlar va qidiruv bilan
- **Doska** - kartalarni sudrab o'tkazish, ustunlarni boshqarish, kartada qaysi maydonlar ko'rinishini tanlash
- **Kalendar** - oy bo'yicha

### Vazifa oynasi
- Joyida tahrirlash
- Kichik vazifalar (checklist)
- Izohlar va o'zgarishlar tarixi

### Bo'limlar
- Sotuv, Ishlab chiqarish, Ombor, Moliya, Logistika, Umumiy
- Xodimning bo'limi uning rolidagi ruxsatlardan avtomatik aniqlanadi
- Ruxsatlar: `tasks.read`, `tasks.write`, `tasks.manage` (rahbariyat hammasini ko'radi)

### Bog'lanishlar
- Vazifa buyurtma, mijoz yoki kontragentga biriktiriladi
- Buyurtma, mijoz va kontragent sahifalarida "Vazifalar" paneli

### Eslatmalar
- Bildirishnoma: vazifa berilganda, izoh yozilganda, bajarilganda
- "Bugungi vazifalaringiz" oynasi (soatiga bir marta)
- Har kuni muddat eslatmasi - bildirishnoma va Telegram guruhiga

---

## 4. Xodimlar

### Xodim profili
| Bo'lim | Nimalar bor |
|---|---|
| Shaxsiy ma'lumotlar | Telefon (bosib qo'ng'iroq, nusxalash), Telegram havolasi, tug'ilgan sana ("7 kundan keyin" eslatmasi), manzil, email |
| Ish ma'lumotlari | Lavozim, ish staji, oylik va turi, ish jadvali, mashina raqami, izoh |
| Tizimga kirish | Akkaunt ochish yoki bog'lash, rol, bloklash, parolni tiklash, oxirgi kirishlar (vaqt, IP, qurilma) |
| Davomat | Shu oy: kelgan kunlar, ishlagan soat, kechikishlar; oxirgi 7 ta yozuv |
| Oyliklar | Oxirgi 6 oy to'lovlari |
| Vazifalar | Ochiq vazifalari va muddatlari |

- "Tahrirlash" oynasi - barcha maydonlar bitta joyda
- "Ishdan bo'shatish / Ishga qaytarish" - bo'shatilganda akkaunt avtomatik bloklanadi, tarix saqlanadi

### Ish jadvali
- Kunlar Du-Ya tugmalari bilan tanlanadi, har kunga alohida soat
- "Hammasiga qo'llash" tugmasi
- Qisqa ko'rinish: `Du-Ju 09:00-18:00`, haftalik soat bilan
- Tungi smena qo'llab-quvvatlanadi

### Vaqtinchalik parol
- Akkaunt ochilganda parolni rahbar o'ylab topmaydi - tizim 12 belgili parol yaratadi
- Xodim birinchi kirishda parolni almashtirishga **majbur**
- "Parolni tiklash" tugmasi - yangi vaqtinchalik parol, eski sessiyalar yopiladi
- Parol qoidasi: kamida 8 belgi, harf va raqam, ichida login bo'lmasin
- Yuqori paneldagi kalit belgisi - istalgan vaqtda parolni almashtirish

### Xodimlar ro'yxati
- Filtrlar: ishlayotganlar / ishdan ketganlar / hammasi, akkaunti bor / yo'q
- Qidiruv: ism, lavozim, telefon, login, Telegram
- Ustunlar: ish jadvali, login va rol, "Vaqtinchalik parol" va "Bloklangan" belgilari, oxirgi kirish
- Ism bosilsa - profil ochiladi

### Davomat
- Bo'lim tablari: **Xodimlar / Davomat / Oyliklar**
- Oy tanlanadi, har xodim bo'yicha xulosa: kelgan kun, soat, kechikkan kun, jami kechikish
- Kechikish xodimning ish jadvaliga ko'ra hisoblanadi (5 daqiqa kechiriladi)
- "Faqat kechikkanlar" filtri

---

## 5. Ruxsatlar

**Manzil:** Sozlamalar → Foydalanuvchilar → "Ruxsatlar"

### Rollar matritsasi
- Rol tanlanadi, 15 ta bo'lim bo'yicha jadval: **Ko'rish / O'zgartirish / Boshqarish**
- Standartdan o'zgargan joylar ajralib turadi (yashil - qo'shilgan, qizil - olib qo'yilgan)
- "Standartga qaytarish" tugmasi
- Bazaga faqat koddan **farq** yoziladi - kod yangilansa, hech kim tegmagan joylar o'zi yangilanadi

### Xodimga alohida
- Bitta xodimga rolida yo'q ruxsat berish yoki boridan olib qo'yish
- Istisno rol shablonidan ustun turadi
- "Istisnolarni olib tashlash" - xodim yana rolidagi ruxsatlarga qaytadi

### Maxsus rollar
- Yangi rol: bo'sh yoki mavjud rolning nusxasi sifatida
- Matritsada tahrirlash, xodimga biriktirish
- Xodimlari bor rolni o'chirib bo'lmaydi

### Rol nomlari
- Masalan "Omborchi" → "Ombor mudiri"
- Ichki kalit va ruxsatlar o'zgarmaydi, yangi nom hamma joyda ko'rinadi

### Ishlash tartibi
- Har qanday o'zgarish **darhol** kuchga kiradi, qayta kirish shart emas
- Rahbarda barcha ruxsatlar bor va o'zgarmaydi
- Kassada sotish endi "Kassa: O'zgartirish" ruxsati bilan tekshiriladi

---

## 6. Xavfsizlik bo'yicha tuzatishlar

| Muammo (avval) | Hozir |
|---|---|
| Bloklangan xodim 7 kungacha tizimda ishlay olardi | Har so'rovda baza tekshiriladi - bloklash darhol ishlaydi |
| Rol o'zgarishi faqat qayta kirgandan keyin kuchga kirardi | Ruxsatlar har safar bazadan olinadi |
| Parol tiklanganda eski sessiyalar ochiq qolardi | Barcha sessiyalar yopiladi |
| Administrator o'zini "Rahbar" qilib olishi mumkin edi | Rahbar rolini faqat Rahbar beradi |
| Administrator Rahbarni bloklashi yoki parolini tiklashi mumkin edi | Rahbar akkauntini faqat Rahbar boshqaradi |
| Foydalanuvchi o'zini bloklab yoki o'chirib qo'yishi mumkin edi | O'z akkauntiga bunday amal taqiqlangan |

- Ruxsatlarni faqat Rahbar o'zgartiradi, boshqalar sahifani faqat ko'radi
- Kirishlar tarixi saqlanadi: vaqt, IP manzil, qurilma
- Har bir muhim amal jurnalga yoziladi

---

## 7. Yangi sahifalar

| Manzil | Vazifasi |
|---|---|
| `/moliya/korzina` | O'chirilgan operatsiyalar |
| `/moliya/kategoriyalar` | Kirim va chiqim kategoriyalari |
| `/moliya/bolimlar` | Bo'limlar va hisoboti |
| `/moliya/takroriy` | Takroriy to'lovlar |
| `/moliya/byudjet` | Byudjet (smeta) |
| `/moliya/prognoz` | Moliyaviy prognoz |
| `/vazifalar` | Vazifalar: ro'yxat, doska, kalendar |
| `/xodimlar/[id]` | Xodim profili |
| `/xodimlar/davomad` | Davomat va kechikishlar (yangilandi) |
| `/parolni-almashtirish` | Parolni almashtirish |
| `/sozlamalar/ruxsatlar` | Ruxsatlar |

---

## 8. Ataylab qo'shilmagan qismlar

Namunadagi bu qismlar o'quv markaziga xos bo'lgani uchun olinmadi:

- Talabalar, guruhlar, dars jadvali, dars stavkalari
- Turniket (darvoza) orqali kirish va talabalar uchun vaqt qoidalari
- Namozdan ozod qilish, murojaatlar
- Xodim raqami, ikki bosqichli kirish (2FA)
- Tashqi LMS bilan ma'lumot almashish

---

## 9. Serverga chiqarish

### Yangi migratsiyalar
1. `20261203100000_finance_transactions_full`
2. `20261203200000_budget_forecast`
3. `20261203230000_tasks`
4. `20261204100000_staff_profile`
5. `20261205100000_permission_overrides`

### Deploydan keyin
```bash
npm run prisma:deploy
```

### E'tibor bering
- Mavjud foydalanuvchilardan parol almashtirish **talab qilinmaydi** - bu faqat yangi ochilgan yoki paroli tiklangan akkauntlarga tegishli
- Ruxsatlar jadvallari bo'sh boshlanadi - hozirgi rollar va ruxsatlar o'zgarmaydi
- Menejer va Sex mudiri endi kassa orqali sota olmaydi (ular kassa sahifasini avval ham ko'rmas edi). Kerak bo'lsa - "Ruxsatlar" sahifasida yoqiladi

### Tekshiruv
- 75 ta avtomatik test: moliya, prognoz, vazifalar, xodimlar, ruxsatlar
- Loyiha build qilindi
- Asosiy oqimlar API va brauzerda sinab ko'rildi
