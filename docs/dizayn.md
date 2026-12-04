# OneShop - dizayn tizimi

Platformaning ko'rinishi qanday tuzilgani: ranglar, shrift, sahifa tuzilishi, komponentlar, animatsiyalar va qorong'i rejim. Barcha qiymatlar koddan olingan (`src/app/globals.css`, `src/components/*`).

---

## Mundarija

1. [Umumiy uslub](#1-umumiy-uslub)
2. [Ranglar](#2-ranglar)
3. [Shrift](#3-shrift)
4. [Sahifa tuzilishi](#4-sahifa-tuzilishi)
5. [Komponentlar](#5-komponentlar)
6. [Animatsiyalar](#6-animatsiyalar)
7. [Qorong'i rejim](#7-qorongi-rejim)
8. [Grafiklar](#8-grafiklar)
9. [Qulaylik (accessibility)](#9-qulaylik-accessibility)
10. [Texnologiyalar](#10-texnologiyalar)
11. [Yangi sahifa yozishda qoidalar](#11-yangi-sahifa-yozishda-qoidalar)

---

## 1. Umumiy uslub

- **Ilhom manbai:** "Vessa" uslubi - toza, yumshoq, ko'p bo'sh joyli boshqaruv paneli
- **Asosiy rang:** to'q yashil, fon - yalpiz-kulrang
- **Shakl:** katta yumaloq burchaklar (kartalar 24px, menyu 28px, tugmalar 12px)
- **Soyalar:** juda yengil, ko'p qatlamli, yashil tusli
- **Til:** butun interfeys o'zbek tilida (lotin)
- **Ikki rejim:** yorug' va qorong'i, foydalanuvchi o'zi almashtiradi

---

## 2. Ranglar

Ranglar CSS o'zgaruvchilarida saqlanadi. Qorong'i rejimda faqat o'zgaruvchilar almashadi, komponentlardagi klasslar o'zgarmaydi.

### Asosiy ranglar

| Nomi | Tailwind klassi | Yorug' | Qorong'i | Qayerda |
|---|---|---|---|---|
| Asosiy | `primary` | `#1f6b47` | `#2ea466` | Tugmalar, faol menyu, havolalar |
| Asosiy (och) | `primary-light` | `#2f8a5e` | `#4cc283` | Hover holatlari |
| Asosiy (to'q) | `primary-dark` | `#17543a` | `#22834f` | Bosilgan tugma |
| Aksent | `accent` | `#9fe0b8` | `#3ddc84` | Belgilar, yorqin urg'u |
| Aksent (yumshoq) | `accent-soft` | `#e3f4ea` | `#15291e` | Avatar foni, yengil bloklar |

### Holat ranglari

| Nomi | Klass | Yorug' | Qorong'i | Ma'nosi |
|---|---|---|---|---|
| Muvaffaqiyat | `success` | `#22a061` | `#3ddc84` | To'landi, bajarildi |
| Ogohlantirish | `warning` | `#e8a317` | `#f2b53a` | Muddat yaqin, vaqtinchalik parol |
| Xato | `danger` | `#e5484d` | `#f0625f` | O'chirish, qarz, kechikish |
| Ma'lumot | `info` | `#3b82c4` | `#5aa2e0` | Eslatmalar |

### Fon va matn

| Nomi | Klass | Yorug' | Qorong'i | Qayerda |
|---|---|---|---|---|
| Sahifa foni | `bg` | `#eef2ef` | `#090c0b` | Butun sahifa orqasi |
| Karta foni | `panel` | `#ffffff` | `#121715` | Kartalar, menyu, oynalar |
| Chegara | `border` | `#e2e8e4` | `#212a25` | Barcha chiziqlar |
| Matn | `ink` | `#13201a` | `#e7eee9` | Asosiy matn |
| Yordamchi matn | `ink-soft` | `#6b7a72` | `#8a9a91` | Izohlar, sarlavha ustunlari |

### "Chip" (belgi) ranglari

Holat belgilari shaffof fon + to'q matn qoidasida yoziladi:

| Ma'nosi | Klasslar |
|---|---|
| Faol, bajarildi | `bg-emerald-500/15 text-emerald-700` |
| Ogohlantirish | `bg-amber-500/15 text-amber-700` |
| Xato, bloklangan | `bg-rose-500/15 text-rose-700` |
| Neytral, arxiv | `bg-slate-500/15 text-slate-600` |
| Maxsus (rol) | `bg-violet-500/15 text-violet-700` |

Har biriga `dark:` varianti yoziladi (masalan `dark:text-emerald-300`). Bundan tashqari, qorong'i rejimda Tailwind'ning kulrang, emerald, amber, rose, sky, indigo va violet ranglari `globals.css`da qayta belgilangan, shuning uchun eski kod ham qorong'ida to'g'ri ko'rinadi.

---

## 3. Shrift

- **Shrift:** Inter (Google Fonts, `next/font` orqali yuklanadi)
- **Zaxira:** `system-ui, -apple-system, sans-serif`
- **Silliqlash:** `-webkit-font-smoothing: antialiased`

| Element | O'lcham | Qalinlik |
|---|---|---|
| Sahifa sarlavhasi | 30-32px | bold |
| Bo'lim sarlavhasi | 18px (`text-lg`) | bold |
| Oddiy matn | 14px (`text-sm`) | normal |
| Jadval sarlavhasi | 12px (`text-xs`), KATTA HARF | semibold |
| Izoh, belgi | 11-12px | normal / semibold |
| Raqamlar | `tabular-nums` | - |

Pul va vaqt ustunlarida `tabular-nums` ishlatiladi - raqamlar ustun bo'ylab tekis turadi.

---

## 4. Sahifa tuzilishi

```
┌──────────┬───────────────────────────────────────────┐
│          │                Yuqori panel               │
│  Chap    │  (mavzu, parol, bildirishnoma, profil)    │
│  menyu   ├───────────────────────────────────────────┤
│          │  ← Sarlavha              [Amal tugmalari] │
│ 248px    │  [Tablar]                                 │
│ (yig'ilsa│  [Qidiruv va filtrlar]                    │
│  76px)   │  ┌─────────────────────────────────────┐  │
│          │  │  Karta (panel)                      │  │
│          │  └─────────────────────────────────────┘  │
└──────────┴───────────────────────────────────────────┘
```

### Chap menyu (`sidebar.tsx`)
- Kengligi 248px, yig'ilganda 76px
- Ekran chetidan 12px ichkarida "suzib" turadi, burchaklari 28px
- Faol bo'lim - yashil "kapsula" bo'lib ajraladi, bosilganda unga silliq sirpanib o'tadi
- Rolga qarab faqat ruxsat berilgan bo'limlar ko'rinadi
- Telefonda chapdan chiqadigan oyna bo'ladi

### Yuqori panel (`topbar.tsx`)
- Yumaloq (40px) ikonka tugmalari: mavzu, parol, bildirishnomalar (qizil son belgisi bilan)
- O'ngda profil: avatar, salomlashish, ism va rol

### Kontent maydoni
- Ichki chekka: telefonda 16px, kompyuterda 32px
- Sahifa boshi (`page-header.tsx`): orqaga tugmasi, sarlavha, izoh, o'ng tomonda amallar
- Bo'lim tablari (`section-tabs.tsx`): kapsula shaklida, faoli yashil

---

## 5. Komponentlar

### Karta - `.panel`
Platformaning asosiy bloki.
- Oq fon, 1px chegara, **24px** burchak
- Ikki qatlamli yengil soya
- Havola bo'lgan karta hover'da 2px tepaga ko'tariladi

### Tugmalar

| Turi | Klass / variant | Ko'rinishi |
|---|---|---|
| Asosiy | `btn-primary` yoki `<Button>` | Yashil fon, oq matn, yengil yashil soya |
| Yumshoq | `btn-soft` / `outline` | Oq fon, chegara |
| Muvaffaqiyat | `btn-success` | Och yashil |
| Xavfli | `danger` | Qizil |
| Ikkinchi darajali | `secondary` | Kulrang fon |
| Shaffof | `ghost` | Fonsiz, hover'da kulrang |

- Balandligi 36px, burchak 12px, matn 14px semibold
- O'lchamlar: `sm`, `md`, `lg`
- O'chirilgan holat: 50% shaffof

### Kiritish maydonlari
- `inputClass`: to'liq kenglik, 12px burchak, chegara
- Fokusda: yashil chegara + 3px yumshoq yashil halqa
- `Field` - yorliq, maydon va pastida izoh
- Maxsus maydonlar: `money-input` (pul, bo'shliq bilan), `phone-input` (+998), `date-picker`, `select` va `search-select` (sayt uslubidagi ochiladigan ro'yxat)

### Belgi - `.chip`
- Kapsula shakli, 12px matn, semibold
- Holat, rol, son ko'rsatish uchun

### Oynalar
- `Overlay` / `modal` - qorong'ilashgan fon, markazda karta, Esc bilan yopiladi
- `useDialog` - tasdiqlash va xabar oynalari (brauzerning `confirm/alert` o'rniga)
- Pastdan chiqadigan yon oyna (vazifa oynasi)

### Jadvallar
- Sarlavha qatori: kichik, katta harf, och fon
- Qatorlar orasida yupqa chiziq, hover'da yengil yashil fon
- Qator bosilsa kartochka ochiladi (`clickable-row`)
- Pastida sahifalash (`pagination`)

### Ro'yxat paneli (`list-toolbar.tsx`)
- Qidiruv maydoni + filtrlar (select, sana oralig'i)
- Filtr qiymatlari URL'da saqlanadi - sahifa yangilansa ham turadi
- "Tozalash" tugmasi

### Bo'sh holat (`empty-state.tsx`)
- Ikonka, qisqa matn va amal tugmasi

---

## 6. Animatsiyalar

Hamma animatsiyalar `prefers-reduced-motion` sozlamasida o'chadi.

| Nomi | Qayerda | Qanday |
|---|---|---|
| `pageRise` | Sahifa ochilganda | Bloklar navbat bilan pastdan ko'tarilib chiqadi (0.05s oraliq) |
| `fadeIn` | Oynalar | 8px pastdan, 0.2s |
| `pop` | Kassa savatidagi son | Bir lahza kattalashib qaytadi |
| `sparkDraw` | Bosh sahifa KPI | Chiziq chizilib chiqadi |
| `barGrow` | Mini progress | Chapdan to'ladi |
| Mavzu almashinuvi | Oy/quyosh tugmasi | Yangi rejim bosilgan nuqtadan doira bo'lib ochiladi |
| Menyu kapsulasi | Chap menyu | Faol bo'limga "prujinali" sirpanadi |
| "Sayt yangilandi" | Yangi versiya chiqqanda | Tepadan tushadi, yaltiraydi |

**Egri chiziq:** asosan `cubic-bezier(0.22, 1, 0.36, 1)` - tez boshlanib, yumshoq to'xtaydi.

---

## 7. Qorong'i rejim

- `<html class="dark">` orqali yoqiladi, tizim sozlamasiga bog'liq emas
- Tanlov brauzerda saqlanadi (`theme-toggle.tsx`)
- Fon deyarli qora (`#090c0b`), kartalar to'q yashil-kulrang (`#121715`)
- Asosiy yashil yorqinroq bo'ladi (`#2ea466`), soyalar o'chadi
- Grafik ranglari qorong'i fonda alohida tekshirilgan

---

## 8. Grafiklar

- Kutubxona: **Recharts**
- Kirim - yashil (`#17804b`), chiqim - sariq-to'q sariq (`#d99a14`)
- Bu juftlik rang ko'rish nuqsoni bo'lganlar uchun ham ajralib turishi tekshirilgan
- Setka va fon chiziqlari juda och, asosiy e'tibor ma'lumotda
- Katta summalar qisqartiriladi (mln, mlrd, trln)

---

## 9. Qulaylik (accessibility)

- Ikonka tugmalarida `aria-label` va `title`
- Katakchalar (ruxsatlar matritsasi) `role="checkbox"` va `aria-checked` bilan
- Fokus halqasi aniq ko'rinadi
- Holat faqat rang bilan emas, matn bilan ham yoziladi ("Bloklangan", "Kechikkan")
- Animatsiyalar tizim sozlamasiga ko'ra o'chadi
- Chop etish uchun alohida uslub (chek, prognoz hisoboti)

---

## 10. Texnologiyalar

| Qism | Vosita |
|---|---|
| Freymvork | Next.js 16 (App Router), React 19 |
| Uslublar | Tailwind CSS 4 + `globals.css`dagi o'zgaruvchilar |
| Ikonkalar | lucide-react |
| Grafiklar | Recharts |
| Shrift | Inter (`next/font`) |
| Klasslarni birlashtirish | `cn()` (clsx asosida) |

---

## 11. Yangi sahifa yozishda qoidalar

1. Ranglarni to'g'ridan-to'g'ri hex bilan yozmang - `primary`, `ink-soft`, `border` kabi nomlardan foydalaning
2. Har blok `.panel` ichida, sarlavhasi `font-bold` + yashil ikonka
3. Sahifa boshi - `PageHeader`, bo'limlar - `SectionTabs`, ro'yxat - `ListToolbar` + jadval + `Pagination`
4. Tugmalar - `btn-primary` / `btn-soft`, maydonlar - `inputClass` va `Field`
5. Tasdiqlash uchun `useDialog`, oyna uchun `Overlay`
6. Holat belgisi - `.chip` + shaffof rang + `dark:` varianti
7. Pul va vaqt - `tabular-nums`, pul formati - `formatMoney`
8. Ikonkali tugmaga albatta `aria-label`
9. Ikkala rejimda ham tekshiring (yorug' va qorong'i)
10. Telefonda ham ko'ring: jadval `overflow-x-auto` ichida, ustunlar `flex-wrap`
