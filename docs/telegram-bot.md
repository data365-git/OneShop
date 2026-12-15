# Telegram bot

Kod: `src/app/api/telegram/webhook/route.ts` (faqat tekshiradi) -> `src/lib/bot/dispatch.ts` (kim yozdi, qaysi bo'lim).

| Fayl | Vazifasi |
|---|---|
| `lib/telegram.ts` | Bot API: 10 s kutish, 429 da qayta urinish, xabarni qisqartirish, guruhga fonda yuborish |
| `lib/bot/identity.ts` | Telefon bo'yicha tanish, rol (mijoz / ta'minotchi / haydovchi) |
| `lib/bot/roles.ts` | Rollar menyusi, «Yetkazdim», «Oldingizmi?» |
| `lib/bot/notify.ts` | ERPdagi voqea -> Telegram xabari (bosqich, haydovchi, qabul) |
| `lib/bot/widgets.ts` | Vidjetlar: jonli buyurtma kartasi va katalog |
| `lib/telegram-client-order.ts` | Mijoz buyurtmasi: katalog, savat, manzil, tasdiq |
| `lib/finance-voice.ts`, `finance-voice-core.ts` | Xodimning ovozli / matnli kirim-chiqimi |

## Kimga nima boradi

| Voqea | Mijoz | Haydovchi | Ta'minotchi | Guruh |
|---|---|---|---|---|
| Buyurtma «Yetkazilmoqda» / «Tayyor» | xabar + karta | topshiriq | - | ha |
| Yetkazildi | «Oldingizmi?» | - | - | haydovchi bosgan bo'lsa |
| Bekor qilindi | xabar (sababsiz) | «sizda emas» | - | - |
| Haydovchi almashdi | karta yangilanadi | ikkalasiga | - | - |
| Mijozdan kirim | xabar + karta | - | - | - |
| Ta'minotchiga chiqim | - | - | summa va qolgan hisob | - |
| Mahsulot qabul qilindi | - | - | ro'yxat (narxsiz) | - |

Orqaga qaytarishda mijozga xabar ketmaydi.

## Vidjetlar

Vidjet faqat yangi Telegram ilovasida va shaxsiy chatda ko'rinadi. Har mijozga avval bitta sinov kartasi ketadi: ilova uni chizsa, karta o'zi `hi` so'rovini yuboradi va mijozga jonli rejim yoqiladi. Javob kelmasa 30 kun oddiy xabar ketadi. Hammasini o'chirish: `TELEGRAM_WIDGETS=off`.

## Sinov

```
npm test                  # parser, vidjet, miqdor
TG_E2E_DATABASE_URL=".../oneshop_tg" npm run test:telegram   # to'liq oqim, soxta Telegram
```

E2E faqat nomi `_tg` bilan tugagan bazada ishlaydi va haqiqiy Telegramga hech narsa yubormaydi.
