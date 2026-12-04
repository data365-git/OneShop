# OneShop - dizayn tizimi («Akademiya LMS» uslubi)

Bu fayl OneShop'ning yangi ko'rinishini belgilaydi. Uslub Shayx Akademiyasi LMS'dan olingan: to'q ko'k-qora chap menyu, oq kartalar, bitta ko'k urg'u rang, Plus Jakarta Sans shrifti. Maqsad: jiddiy, tinch, ko'p ma'lumotni ko'taradigan ERP. Avvalgi «Vessa» uslubidagi katta yumaloqliklar, gradientli rangli kartalar, yaltiroq animatsiyalar va yashil «kapsula»lar olib tashlanadi.

Namuna: Tranzaksiyalar sahifasi (`/moliya/tranzaksiyalar`) shu uslubda. Filtr komponentlari - `src/components/filters.tsx`, yangilanish banneri - `src/components/update-banner.tsx` + `src/release-notes.json`.

> Ishlovchi (Claude) uchun: komponent va klass NOMLARI (`.panel`, `btn-primary`, `.chip`, `primary`, `ink-soft` ...) avvalgidek qoladi. Asosan `src/app/globals.css`dagi qiymatlar, shrift, burchaklar, chap menyu va bir nechta komponentning ko'rinishi o'zgaradi. Pastdagi «12. Ko'chirish tartibi» bo'yicha ishlang.

---

## Mundarija

1. [Umumiy uslub](#1-umumiy-uslub)
2. [Ranglar](#2-ranglar)
3. [Shrift](#3-shrift)
4. [Burchaklar va soyalar](#4-burchaklar-va-soyalar)
5. [Sahifa tuzilishi](#5-sahifa-tuzilishi)
6. [Komponentlar](#6-komponentlar)
7. [Animatsiyalar](#7-animatsiyalar)
8. [Qorong'i rejim](#8-qorongi-rejim)
9. [Grafiklar](#9-grafiklar)
10. [Qulaylik (accessibility)](#10-qulaylik-accessibility)
11. [Yangi sahifa yozishda qoidalar](#11-yangi-sahifa-yozishda-qoidalar)
12. [Ko'chirish tartibi (eski uslubdan)](#12-kochirish-tartibi-eski-uslubdan)

---

## 1. Umumiy uslub

- **Ilhom manbai:** Shayx Akademiyasi LMS - jiddiy ish paneli, ortiqcha bezaksiz
- **Asosiy rang:** ko'k (`#2563eb`), menyu - to'q ko'k-qora (`#0f172a`)
- **Fon:** juda och kulrang-ko'k (`#f5f7fb`), kartalar oq
- **Shakl:** o'rtacha burchaklar - kartalar 16px, tugma va maydonlar 12px, belgilar to'liq yumaloq (kapsula emas, kichik)
- **Soyalar:** bitta yumshoq soya (`card-shadow`), rangsiz (kulrang-ko'k)
- **Rang qoidasi:** ekranda bitta urg'u rang (ko'k). Yashil - faqat «kirim / bajarildi», qizil - faqat «chiqim / xato / qarz», sariq - faqat «ogohlantirish». Bezak uchun rang ishlatilmaydi
- **Gradient yo'q:** hisob kartalari (kassa, bank) ham oq karta, rang faqat kichik ikonka qutisida
- **Til:** butun interfeys o'zbek tilida (lotin). Matnda uzun tire «—» emas, oddiy «-»
- **Ikki rejim:** yorug' (asosiy) va qorong'i

---

## 2. Ranglar

Ranglar CSS o'zgaruvchilarida (`globals.css`). Nomlar avvalgidek - faqat qiymatlar yangi.

### Asosiy ranglar

| Nomi | Tailwind klassi | Yorug' | Qorong'i | Qayerda |
|---|---|---|---|---|
| Asosiy | `primary` | `#2563eb` | `#3b82f6` | Asosiy tugma, havola, faol tab chizig'i, fokus |
| Asosiy (hover) | `primary-light` | `#3b82f6` | `#60a5fa` | Hover |
| Asosiy (to'q) | `primary-dark` | `#1d4ed8` | `#2563eb` | Bosilgan tugma |
| Aksent | `accent` | `#dbeafe` | `#1e3a8a` | Tanlangan qator, ikonka qutisi foni |
| Aksent (yumshoq) | `accent-soft` | `#eff6ff` | `#172554` | Avatar foni, yengil bloklar |

### Chap menyu ranglari (yangi o'zgaruvchilar)

| Nomi | O'zgaruvchi | Qiymat | Qayerda |
|---|---|---|---|
| Menyu foni | `--sidebar` | `#0f172a` | Chap menyu (ikkala rejimda ham) |
| Menyu matni | `--sidebar-ink` | `#cbd5e1` | Oddiy band |
| Menyu hover | `--sidebar-hover` | `rgb(30 41 59 / .7)` (`#1e293b`) | Sichqoncha ustida |
| Faol band foni | `--sidebar-active` | `#172554` | Tanlangan bo'lim |
| Faol band chizig'i | `--sidebar-accent` | `#3b82f6` | Chap tomondagi 3px chiziq |
| Guruh sarlavhasi | `--sidebar-muted` | `#64748b` | «MOLIYA», «OMBOR» kabi kichik sarlavhalar |

### Holat ranglari

| Nomi | Klass | Yorug' | Qorong'i | Ma'nosi |
|---|---|---|---|---|
| Muvaffaqiyat | `success` | `#16a34a` | `#22c55e` | Kirim, to'landi, bajarildi |
| Ogohlantirish | `warning` | `#d97706` | `#f59e0b` | Muddat yaqin, kurs kiritilmagan |
| Xato | `danger` | `#dc2626` | `#ef4444` | Chiqim, qarz, o'chirish, kechikish |
| Ma'lumot | `info` | `#2563eb` | `#60a5fa` | Eslatmalar |

### Fon va matn

| Nomi | Klass | Yorug' | Qorong'i | Qayerda |
|---|---|---|---|---|
| Sahifa foni | `bg` | `#f5f7fb` | `#0b1120` | Butun sahifa orqasi |
| Karta foni | `panel` | `#ffffff` | `#111827` | Kartalar, oynalar, yuqori panel |
| Ikkinchi fon | `panel-2` | `#f8fafc` | `#0f172a` | Jadval sarlavhasi, kichik bloklar |
| Chegara | `border` | `#e5e7eb` | `#1f2937` | Barcha chiziqlar |
| Matn | `ink` | `#18202b` | `#e5e7eb` | Asosiy matn |
| Yordamchi matn | `ink-soft` | `#64748b` | `#94a3b8` | Izoh, ustun sarlavhasi, sana |

### «Chip» (belgi) ranglari

Belgi = och fon + to'q matn + ingichka chegara. Rang faqat ma'noga qarab:

| Ma'nosi | Klasslar |
|---|---|
| Kirim, faol, bajarildi | `bg-emerald-50 text-emerald-700 border border-emerald-200` |
| Ogohlantirish, kutmoqda | `bg-amber-50 text-amber-700 border border-amber-200` |
| Chiqim, xato, bloklangan | `bg-rose-50 text-rose-700 border border-rose-200` |
| Neytral, ko'chirish, arxiv | `bg-slate-100 text-slate-700 border border-slate-200` |
| Ma'lumot, jarayonda | `bg-blue-50 text-blue-700 border border-blue-200` |
| Maxsus (rol) | `bg-indigo-50 text-indigo-700 border border-indigo-100` |

Qorong'i rejim uchun har biriga `dark:` varianti: `dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30` va hokazo.

**Taqiqlangan:** `violet`, `pink`, `fuchsia`, `orange` bezak sifatida; to'yingan to'liq rangli fon (`bg-emerald-500 text-white`) belgilarda; gradientlar.

---

## 3. Shrift

- **Shrift:** Plus Jakarta Sans (Google Fonts, `next/font/google` orqali, og'irliklari 400, 500, 600, 700, 800)
- **Zaxira:** `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`
- **Silliqlash:** `-webkit-font-smoothing: antialiased`

| Element | O'lcham | Qalinlik |
|---|---|---|
| Sahifa sarlavhasi | 22px (`text-[22px]`), telefonda 20px | extrabold (800) |
| Sahifa izohi | 13px | normal, `ink-soft` |
| Karta sarlavhasi | 15-16px | bold (700) |
| Oddiy matn | 13-14px (`text-[13px]` / `text-sm`) | medium (500) |
| Jadval sarlavhasi | 11px, KATTA HARF, `tracking-wider` | bold, `ink-soft` |
| Jadval katagi | 13px | normal; asosiy ustun - semibold |
| Izoh, belgi | 11-12px | semibold |
| Katta raqam (KPI) | 24-28px | extrabold |
| Raqamlar | `tabular-nums` | - |

Pul, son, sana va vaqt ustunlarida doim `tabular-nums` (raqamlar ustun bo'ylab tekis turadi). Pul summasi o'ngga tekislanadi.

---

## 4. Burchaklar va soyalar

| Nima | Burchak | Tailwind |
|---|---|---|
| Karta (`.panel`), oyna | 16px | `rounded-2xl` |
| Tugma, maydon, select, tab | 12px | `rounded-xl` |
| Kichik tugma, menyu bandi | 10-11px | `rounded-[11px]` / `rounded-lg` |
| Belgi (`.chip`) | to'liq | `rounded-full` |
| Ikonka qutisi | 12px | `rounded-xl` |

**Avvalgi 24px / 28px burchaklar ishlatilmaydi.**

Soyalar:

```css
--shadow-card: 0 10px 30px rgb(15 23 42 / 0.08);   /* .panel, .card-shadow */
--shadow-pop:  0 20px 50px rgb(15 23 42 / 0.18);   /* ochiladigan menyu, oyna */
```

- Kartalarda faqat `--shadow-card` (yoki `shadow-sm` + chegara). Rangli (yashil, ko'k) soya yo'q
- Qorong'i rejimda soya o'chadi, o'rniga chegara ishlaydi

---

## 5. Sahifa tuzilishi

```
┌──────────────┬────────────────────────────────────────────────┐
│ ▣ OneShop    │ Moliya / Tranzaksiyalar   [Ishga keldim] 🔔 (BA)│  ← yuqori panel 64-72px, oq
│   ERP tizimi ├────────────────────────────────────────────────┤
│              │ Tranzaksiyalar               [+ Kirim][− Chiqim]│
│ ⌂ Bosh sahifa│ Barcha pul harakatlari                         │
│ 🛒 Buyurtmalar│ [Tranzaksiyalar] Korzina  Hisoblar  Byudjet ... │  ← tablar
│ ▌Moliya      │ ┌ ogohlantirish (sariq, ingichka) ────────────┐ │
│ ...          │ ┌KPI┐ ┌Kassa┐ ┌Bank┐ ┌USD┐                     │
│ to'q ko'k-   │ [🔍 Qidiruv......................] [Filtrlar][⚙]│
│ qora #0f172a │ ┌ jadval (oq karta) ─────────────────────────┐ │
│ 270px        │ └────────────────────────────────────────────┘ │
│ (yig'ilsa 76)│                                                │
└──────────────┴────────────────────────────────────────────────┘
```

### Chap menyu (`sidebar.tsx`)
- Kengligi **270px**, yig'ilganda **76px**. Ekran chetiga yopishib turadi (suzib turmaydi), balandligi ekran bo'yicha, `sticky top-0 h-dvh`
- Fon `#0f172a`, o'ngda `border-r border-slate-800`
- Logo: 42×42, `rounded-[13px]`, ko'k (`from-[#60a5fa] to-[#2563eb]` - bu yagona ruxsat etilgan gradient, faqat logoda), yonida «OneShop» 15px bold va «ERP tizimi» 11px `text-slate-400`
- Band: `rounded-[11px] px-3 py-2.5 gap-2.5 text-[13px] font-medium text-[#cbd5e1]`, hover - `hover:bg-[#1e293b]/70 hover:text-white`
- **Faol band:** `bg-[#172554] text-white font-semibold shadow-[inset_3px_0_0_#3b82f6]` - to'q ko'k fon va chapda 3px ko'k chiziq. Yashil kapsula, sirpanuvchi «prujina» animatsiyasi yo'q
- Guruh sarlavhalari (ixtiyoriy): `text-[10px] uppercase tracking-widest font-bold text-[#64748b] px-2.5 pt-2 pb-1`
- Telefonda: chapdan chiqadigan oyna, orqasi `bg-slate-900/60 backdrop-blur-xs`

### Yuqori panel (`topbar.tsx`)
- Balandligi 64-72px, `bg-white/95 backdrop-blur-md border-b border-[#e5e7eb] sticky top-0 z-20`
- Chapda: non yo'li (`Moliya / Tranzaksiyalar`) - `text-[13px] text-slate-500`, oxirgisi `font-semibold text-slate-900`
- O'ngda: 42×42 ikonka tugmalari - `rounded-[12px] border border-[#e5e7eb] bg-white hover:bg-slate-50`; bildirishnoma soni - kichik qizil doira
- «Ishga keldim» - oddiy oq tugma (`btn-soft`), yashil katta tugma emas
- Profil: 32-36px avatar (`bg-blue-50 text-blue-700 rounded-xl`), yonida ism (bold) va rol (`text-slate-500`)
- «Xayrli kech» salomlashuvi olib tashlanadi - joy egallaydi

### Kontent maydoni
- Ichki chekka: telefonda 16px, kompyuterda 24px (`p-4 md:p-6`), bloklar orasida `space-y-4`
- Sahifa boshi (`page-header.tsx`): sarlavha 22px extrabold, ostida izoh 13px `ink-soft`; o'ngda amallar. Orqaga tugmasi faqat ichki sahifalarda (masalan, mijoz kartasi), oddiy bo'limlarda yo'q
- Bo'lim tablari (`section-tabs.tsx`): faoli - `bg-slate-900 text-white rounded-lg px-3 py-1.5`, qolganlari - `text-slate-600 hover:bg-slate-100`. Tablar umumiy kapsula ichida turmaydi

---

## 6. Komponentlar

### Karta - `.panel`
- `bg-white border border-slate-200 rounded-2xl` + `--shadow-card`
- Ichki chekka 16-20px (`p-4` / `p-5`)
- Sarlavhali karta: sarlavha qatori `px-5 py-3 border-b border-slate-100 font-bold text-[15px]`
- Havola karta hover'da faqat chegara rangi o'zgaradi (`hover:border-blue-300`), tepaga ko'tarilmaydi

### KPI va hisob kartalari (Moliya)
- Hammasi **oq** `.panel`. Gradientli rangli kartalar (yashil, to'q sariq, binafsha) olib tashlanadi
- Tuzilishi: chap tepada 32×32 ikonka qutisi (`bg-blue-50 text-blue-600 rounded-xl`), yonida nomi (13px semibold) va turi (`KASSA`, `BANK` - 10px katta harf `ink-soft`); pastda summa 19-24px bold `tabular-nums`; eng pastda «Bu oy: +48 120 000» - yashil yoki qizil, 12px
- «Harakatsiz» holati - kichik neytral `.chip`

### Tugmalar

| Turi | Klass / variant | Ko'rinishi |
|---|---|---|
| Asosiy | `btn-primary` / `<Button>` | `bg-blue-600 hover:bg-blue-700 text-white`, soyasiz |
| Qora (muhim amal) | `btn-dark` (yangi) | `bg-[#0f172a] hover:bg-slate-800 text-white` - masalan «Yangi buyurtma» |
| Yumshoq | `btn-soft` / `outline` | `bg-white border border-slate-200 text-slate-700 hover:bg-slate-50` |
| Muvaffaqiyat | `btn-success` | `bg-emerald-600 text-white` - faqat «Tasdiqlash», «To'landi» |
| Xavfli | `danger` | `border border-rose-200 text-rose-600 bg-white hover:bg-rose-50`; to'liq qizil faqat tasdiqlash oynasida |
| Ikkinchi darajali | `secondary` | `bg-slate-100 text-slate-700` |
| Shaffof | `ghost` | fonsiz, `hover:bg-slate-100` |

- Balandligi 36-40px (`h-9` / `h-10`), burchak 12px, matn 12-13px **bold**, `px-3.5`
- Ikonka 16px, matndan 6px chapda
- O'chirilgan holat: `opacity-50 cursor-not-allowed`
- Bir sahifada bittadan ortiq ko'k asosiy tugma bo'lmasin. «Kirim / Chiqim / Ko'chirish» - bitta asosiy (Kirim), qolgani `btn-soft`

### Kiritish maydonlari
- `inputClass`: `w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[13px] font-medium`
- Fokusda: `focus:outline-none focus:ring-2 focus:ring-blue-500` (yashil halqa emas)
- Qidiruv maydoni: chapda lupa, `bg-slate-50/70 focus:bg-white`
- `Field`: yorliq `text-[11px] font-bold text-slate-500 mb-1`, pastida izoh `text-[11px] text-slate-400`
- `money-input`, `phone-input`, `date-picker`, `select`, `search-select` - avvalgidek, faqat ko'rinish yangi klasslarda

### Filtrlar (`list-toolbar.tsx`)
LMS'dagi qoida:
- Bitta qatorda: qidiruv (keng) + «☰ Filtrlar» tugmasi (faol filtrlar soni belgisi bilan) + kerak bo'lsa ⚙ sahifa sozlamalari
- «Filtrlar» bosilganda ostida ochiladigan panel: select'lar, sana oralig'i, «Tozalash» va «Yopish»
- Panel yopilganda tanlangan filtrlar `.chip` bo'lib qoladi, har birida ×
- Sahifada ochiq turgan select'lar qatori bo'lmaydi
- Filtr qiymatlari URL'da saqlanadi (avvalgidek)

### ⚙ Sahifa sozlamalari
Ro'yxat sahifalarida ⚙ tugmasi: ko'rinish (jadval / kartochka / kanban), ko'rinadigan ustunlar va tartibi, saralash, bir sahifada nechta, Excel/CSV, chop etish, «Standart ko'rinishga qaytarish». Tanlov foydalanuvchi bo'yicha saqlanadi. «Ustunlar» tugmasi alohida turmaydi - shu menyuda.

### Belgi - `.chip`
- `inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border`
- Rangi - 2-bo'limdagi jadvaldan. Holat doim matn bilan («Kirim», «Qarzdor»), faqat rang bilan emas

### Ogohlantirish satri
- `bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5 text-[13px]`
- Chapda ⚠, qalin sarlavha, yonida izoh, o'ngda tagi chizilgan havola
- Xato satri - xuddi shunday `rose`, ma'lumot - `blue`

### Oynalar
- `Overlay` / `modal`: fon `bg-slate-900/60 backdrop-blur-xs`; karta `bg-white rounded-2xl shadow-2xl border border-slate-200 p-5`; sarlavha `text-lg font-bold` + pastida `border-b border-slate-100`; o'ngda × (`rounded-lg hover:bg-slate-100`); Esc bilan yopiladi
- O'ng tomondan ochiladigan panel (buyurtma, tranzaksiya tafsiloti): `w-full sm:w-[540px]`, katta ma'lumot uchun `md:w-[min(880px,70vw)]`; tepada ma'lumot, o'rtada yorliqlar, pastda doim ko'rinib turadigan amal tugmalari
- `useDialog` - tasdiqlash. O'chirishda doim «Aniq o'chirmoqchimisiz?» deb so'raladi

### Jadvallar
- Karta ichida, `overflow-x-auto`
- Sarlavha qatori: `bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider font-bold text-slate-500`, `py-3 px-4`
- Qatorlar: `divide-y divide-slate-100`, katak `py-2.5 px-3/4 text-[13px]`, hover `hover:bg-slate-50`
- Raqam ustuni (TR-280) - `ink-soft`; asosiy ustun (mijoz, nom) - semibold; summa - o'ngda, `tabular-nums`, kirim yashil, chiqim qizil
- Sana va vaqt bitta katakda: «23.10.2026 <span ink-soft>16:47</span>»
- Qator bosilsa o'ng panel yoki kartochka ochiladi (`clickable-row`); ism bosilsa - profil
- Pastida sahifalash: «1-24 / 241» va ‹ 1 / 11 ›

### Kanban (Buyurtmalar)
- Ustun sarlavhasi to'liq rangli emas: oq karta ichida, chapda 3px rangli chiziq (`border-l-[3px]`) + nomi + soni (`.chip`) + summasi
- Ustun ranglari faqat chiziqda: Olindi - `amber-500`, Yetkazilmoqda - `blue-500`, Yakunlandi - `emerald-500`, Bekor - `rose-500`
- Buyurtma kartochkasi: oq, `rounded-xl border border-slate-200 p-3`, raqami ko'k (`text-blue-600 font-bold text-[12px]`), mijoz semibold, pastda sana (`ink-soft`) va summa (bold, o'ngda)

### Bo'sh holat (`empty-state.tsx`)
- Kulrang ikonka, qisqa matn `text-sm text-slate-500`, kerak bo'lsa bitta tugma. Chegarasi `border-dashed border-slate-300`

---

## 7. Animatsiyalar

Kam va tez. Hammasi `prefers-reduced-motion` da o'chadi.

| Nomi | Qayerda | Qanday |
|---|---|---|
| `fadeIn` | Oynalar, ochiladigan menyular | 150-200ms, shaffoflik + 4px |
| Panel | O'ng panel | o'ngdan 200ms |
| Hover | Tugma, qator | faqat rang (`transition-colors`) |
| «Sayt yangilandi» | Yangi versiya | tepada oddiy banner, yaltiramaydi |

**Olib tashlanadi:** `pageRise` (sahifa bloklarining navbat bilan ko'tarilishi), menyu kapsulasining «prujina» sirpanishi, mavzu almashganda doira bo'lib ochilish, `pop`. `sparkDraw` va `barGrow` qolishi mumkin (grafiklarda).

**Egri chiziq:** `ease-out` yoki `cubic-bezier(0.22, 1, 0.36, 1)`.

---

## 8. Qorong'i rejim

LMS'da qorong'i rejim yo'q; OneShop'da u qoladi, lekin shu uslubga moslab:

- `<html class="dark">`, tanlov brauzerda saqlanadi (avvalgidek, `theme-toggle.tsx`)
- Fon `#0b1120`, kartalar `#111827`, chegara `#1f2937`, matn `#e5e7eb`, yordamchi `#94a3b8`
- Chap menyu ikkala rejimda bir xil (`#0f172a`), qorong'ida faqat `border-r border-[#1f2937]`
- Asosiy ko'k yorqinroq (`#3b82f6`), soyalar o'chadi, belgilarda `/10` fon va `-300` matn
- Har bir yangi ekran ikkala rejimda tekshiriladi

---

## 9. Grafiklar

- Kutubxona: Recharts (avvalgidek)
- Kirim - `#16a34a`, chiqim - `#dc2626`, prognoz/reja - `#2563eb` (uzuq chiziq), qo'shimcha seriyalar - `#64748b`, `#d97706`
- Setka `#e5e7eb` (qorong'ida `#1f2937`), o'qlar matni 11px `ink-soft`
- Bitta seriyada legend yo'q, sarlavha nomlaydi. Ikki o'qli grafik ishlatilmaydi
- Katta summalar qisqartiriladi (mln, mlrd), tooltip'da to'liq summa

---

## 10. Qulaylik (accessibility)

- Ikonka tugmalarida `aria-label` va `title`
- Fokus halqasi: `focus-visible:ring-2 ring-blue-500` (menyuda `ring-blue-400/60`)
- Holat faqat rang bilan emas, matn bilan ham
- Kichik matn ham `text-slate-500` dan och bo'lmasin (o'qilishi uchun)
- Telefonda tugma balandligi kamida 40px
- Chop etish uchun alohida uslub (chek, hisobot) - avvalgidek

---

## 11. Yangi sahifa yozishda qoidalar

1. Ranglarni hex bilan yozmang - `primary`, `ink`, `ink-soft`, `border`, `panel` dan foydalaning (menyu - `sidebar-*`)
2. Har blok `.panel` ichida (`rounded-2xl`, oq, ingichka chegara, `card-shadow`)
3. Sahifa boshi - `PageHeader` (22px extrabold + izoh), bo'limlar - `SectionTabs`, ro'yxat - `ListToolbar` (qidiruv + «Filtrlar» + ⚙) + jadval + `Pagination`
4. Bir sahifada bitta ko'k asosiy tugma; qolganlari `btn-soft`
5. Gradient, rangli soya, rangli to'liq fonli karta ishlatmang
6. Rang faqat ma'no uchun: yashil - kirim/bajarildi, qizil - chiqim/qarz/xato, sariq - ogohlantirish, ko'k - harakat/tanlov
7. Holat belgisi - `.chip` + och fon + chegara + `dark:` varianti
8. Pul, son, vaqt - `tabular-nums`, pul formati - `formatMoney`, summa o'ngda
9. Ism bosilsa profil ochilsin; o'chirishda doim «Aniq o'chirmoqchimisiz?»
10. Matnda uzun tire «—» ishlatmang, oddiy «-»
11. Ikkala rejimda va telefonda tekshiring: jadval `overflow-x-auto`, tugmalar `flex-wrap`

---

## 12. Ko'chirish tartibi (eski uslubdan)

Shu tartibda, har qadamdan keyin ilovani ochib tekshirib boring:

1. **`globals.css`**: 2-bo'limdagi qiymatlarni yorug' va qorong'i o'zgaruvchilarga yozing; `--sidebar*`, `panel-2`, `--shadow-card`, `--shadow-pop` ni qo'shing. Tailwind kulrang/emerald ranglarini qorong'ida qayta belgilagan joylar qoladi
2. **Shrift**: `next/font` da Inter o'rniga `Plus_Jakarta_Sans` (400-800), `--font-sans` ga ulang
3. **Burchaklar**: `.panel` 24px → 16px (`rounded-2xl`); menyu 28px → yo'q (chekkaga yopishgan); tugma/maydon 12px qoladi
4. **`sidebar.tsx`**: 5-bo'limdagidek - to'q fon, faol band chiziq bilan, kapsula va sirpanish animatsiyasi olib tashlanadi, kengligi 270/76
5. **`topbar.tsx`**: oq panel, non yo'li, oddiy ikonka tugmalar, «Ishga keldim» `btn-soft`
6. **`page-header.tsx`, `section-tabs.tsx`**: sarlavha 22px, tablar kapsula ichidan chiqadi
7. **`button.tsx`** va `btn-*` klasslari: asosiy rang ko'k, rangli soya olib tashlanadi, `btn-dark` qo'shiladi
8. **`.chip`** va holat belgilari: 2-bo'limdagi jadval bo'yicha
9. **Moliya**: hisob kartalaridagi gradientlar → oq karta + ikonka qutisi
10. **Buyurtmalar kanbani**: rangli to'liq sarlavhalar → oq sarlavha + rangli chap chiziq
11. **Animatsiyalar**: `pageRise`, menyu «prujina»si, mavzu doirasi, yaltiroq banner olib tashlanadi
12. Barcha sahifalarni yorug' va qorong'i rejimda, kompyuter va telefonda ko'rib chiqing
