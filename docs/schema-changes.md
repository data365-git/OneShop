# schema-changes.md: 1-to'lqin (F1-schema) sxema o'zgarishlari

Migratsiya: `prisma/migrations/20261219093102_wave1_foundation` (bitta, faqat qo'shuvchi: DROP/RENAME/ustun turi o'zgarishi yo'q).
Boshqa modul agentlari **yangi migratsiya yaratmaydi**. Yetishmagan narsa bo'lsa: `needs_decision` yozing yoki F1 ga qaytaring.
Modul qisqartmalari: B1 bosqichlar, B2 buyurtma, K1 kirim, K2 zakaz, P katalog, C kassa/mijoz, M moliya, V ovoz, R rollar, U filtr.

## 0. Mavjud edi, takror yaratilmadi

| Kerak | Allaqachon bor | Izoh |
|---|---|---|
| Kredit limit (OS-243) | `ClientProfile.creditLimit`, `creditLimitCurrency`, `creditLimitEnabled` | C faqat UI/mantiq |
| Minimal qoldiq (minQty) | `CatalogProduct.lowStockThreshold` (default 0), `InventoryLot.lowStockThreshold` | Yangi `minQty` YARATILMADI. Shu maydon ishlatiladi. Qiymat 0 bo'lsa B2 "10 dan kam = qizil" qoidasini qo'llaydi |
| Mijoz manbasi (OS-205) | `ClientProfile.source` (String?), `Order.channel` (OrderChannel enum) | Tavsiya qiymatlar: INSTAGRAM, TELEGRAM, OLX, WALK_IN, REFERRAL, PHONE, OTHER |
| Yetkazish: haydovchi, telefon, mashina, yo'l kira, to'langanmi | `Order.driverName`, `driverPhone`, `driverCarNumber`, `deliveryCost`, `deliveryCostCurrency`, `deliveryPaidToId`, `deliveryPaidAt` (to'langan = `deliveryPaidAt != null`), `deliveredAt`, `deliveryAddress` | Yetishmagani faqat `deliveryLocationUrl` (quyida) |
| Narx tarixi | `ProductPriceHistory` (field, oldValue, newValue, changedBy) | Kengaytirildi: `priceTypeId` |
| Buyurtma holat tarixi | `OrderStatusHistory` | O'zgarmadi. Maydon tahriri uchun alohida `OrderEditLog` |
| Korzina / butunlay o'chirish (to'lov) | `Payment.deletedAt`, `deletedReason`, `deletedById`, `purgedAt` | Faqat ruxsat nomi kerak (7-bo'lim) |
| Kirimga xarajat chiqimi | `PaymentSource.BATCH_RECEIVE` | Yangi PaymentSource qiymati qo'shilmadi (`labels.ts` Record sinmasligi uchun). Kirim xarajatidagi chiqimda `sourceType = BATCH_RECEIVE`, `sourceId = StockReceipt.id` |
| Hisob alias: karta -> hisob | `Account.accountNumber` | Alias jadvali yo'q edi -> `VoiceAlias` |
| Vazifa "xato/bag" turi | `Task.isBug` (Boolean, enum emas) | DB o'zgarmaydi; R faqat formadan yashiradi (9-bo'lim) |
| Eski `CounterpartyExpense` | bor, kodda ishlatilmaydi | Buyurtma xarajati uchun yangi `OrderExpense` (payer/payee/payment bor). Eskisiga tegilmadi |

## 1. Zakaz (purchase order): K2

| Nom | Maqsad | OS | Kim |
|---|---|---|---|
| `PurchaseOrder` | Yetkazib beruvchiga zakaz. `seq` (ZK-1001), `status`, `source`, `sourceNote`, `supplierId` -> Counterparty (SUPPLIER), `supplierNameSnapshot`, `warehouseId`, `currency`, `exchangeRateSnapshot`, `orderedAt`, `expectedAt`, `inTransitAt`, `receivedAt`, `cancelledAt`, `cancelReason`, `note`, `createdById` | OS-144, OS-146, OS-147, OS-142 | K2 (K1 kirimga bog'laydi) |
| `PurchaseOrderStatus` enum | ORDERED, IN_TRANSIT, RECEIVED, CANCELLED | OS-147 | K2 |
| `PurchaseSource` enum | CHINA, DUBAI, LOCAL_SHOP, OTHER | OS-146 | K2 |
| `PurchaseOrderItem` | Zakaz qatori: `qty`, `receivedQty` (qisman kirim), `unitCost`, `unitType`, `currency` | OS-144 | K2 |
| `PurchaseOrderStatusHistory` | Zakaz holati tarixi | OS-147 | K2 |

Kirimga bog'lanish: `StockReceipt.purchaseOrderId`, `StockReceiptItem.purchaseOrderItemId`. Kirim POSTED bo'lganda K1 `PurchaseOrderItem.receivedQty` ni oshiradi, hamma qator to'liq kelsa zakaz RECEIVED.

## 2. Kirim (stock receipt): K1

| Nom | Maqsad | OS | Kim |
|---|---|---|---|
| `StockReceipt` | Kirim hujjati. `seq` (KR-1001), `status` DRAFT/POSTED/CANCELLED, `receiptDate` (**ixtiyoriy**, bo'sh bo'lsa `postedAt`), `invoiceNo`, `supplierId`, `warehouseId`, `purchaseOrderId`, `allocationMethod`, `itemsTotal`, `extraCostsTotal`, `postedAt`, `postedById` | OS-138, OS-141, OS-142 | K1 |
| `ReceiptStatus` enum | DRAFT (omborga tegmaydi), POSTED (lot + StockMovement IN yaratilgan), CANCELLED | OS-138 | K1 |
| `StockReceiptItem` | Qator: `qty`, `unitCost`, `allocatedExtra`, `landedUnitCost` (tannarx), `inventoryLotId` (POSTED da yaratilgan partiya) | OS-141 | K1 |
| `StockReceiptCost` | Qo'shimcha xarajat: `kind`, `title`, `amount`, `currency`, `paidToId`, `paymentId` (chiqim yozuvi) | OS-141 | K1 (M ko'radi) |
| `ReceiptCostKind` enum | LOGISTICS, CUSTOMS, OTHER | OS-141 | K1 |
| `CostAllocationMethod` enum | BY_VALUE, BY_QTY, BY_WEIGHT, NONE | OS-141 | K1 |
| `StockMovement.stockReceiptId` (yangi ustun) | Harakat qaysi kirimdan | OS-142 | K1 |

Qoida (kodda K1 yozadi): tannarx = `unitCost + allocatedExtra / qty`; `InventoryLot.cost` = `landedUnitCost`. Xarajat to'langan bo'lsa `Payment` (CASH_OUT/BANK_OUT, `sourceType BATCH_RECEIVE`) yaratilib `StockReceiptCost.paymentId` ga yoziladi.

## 3. Narx turlari: P

| Nom | Maqsad | OS | Kim |
|---|---|---|---|
| `PriceType` | Narx turi. `key` (WHOLESALE, PIECE, STREET, ACQUAINTANCE, MIN), `label` (Ulgurji, Dona, Ko'cha, Tanish, Minimal), `editPermission` (o'zgartirish ruxsat nomi, default `catalog.price_edit`), `isSystem`, `isActive`, `sortOrder` | OS-153, OS-156 | P (R ruxsatni ro'yxatga oladi) |
| `ProductPrice` | Mahsulotning bitta narx turi qiymati. `@@unique([catalogProductId, priceTypeId])` | OS-153, OS-156 | P, B2 (buyurtmada ko'rsatadi) |
| `ProductPriceHistory.priceTypeId` (yangi ustun, nullable) | Tarixda qaysi narx turi o'zgargan | OS-153 | P |

Boshlang'ich ma'lumot (migratsiyada): 5 ta PriceType; mavjud `basePrice` -> `PIECE`, `minPrice` -> `MIN` nusxa (jami 7 ta qator lokal demo bazada). Asl ustunlar (`basePrice`, `minPrice`) o'zgarmadi va saqlanadi: P ularni PIECE/MIN bilan sinxron yuritadi (yoki fallback sifatida o'qiydi).

## 4. Buyurtma: B1, B2

| Nom | Maqsad | OS | Kim |
|---|---|---|---|
| `OrderStageConfig` | Sozlanadigan bosqich: `key` (unique), `label`, `description`, `color`, `sortOrder`, `mapsToStatus` (OrderStatus; ombor/to'lov/state-machine shu bilan ishlaydi), `types` (OrderType[]; bo'sh = hammasi), `isTerminal`, `opensDeliveryForm`, `isActive`, `isSystem` | OS-161..166, OS-162, OS-181 | B1 |
| `Order.stageId` (nullable) | Buyurtma bosqichi. Backfill: `stage.key = status`. O'chirish qoidasi (kodda B1): `Order.stageId` bo'yicha buyurtma bor bosqichni o'chirib bo'lmaydi (`isActive=false` qilish mumkin) | OS-164 | B1 |
| `OrderCancelReason` | Bekor qilish sabablari ro'yxati (`label` unique, `sortOrder`, `isActive`). 6 ta boshlang'ich sabab | OS-177, OS-186 | B2 |
| `Order.cancelReasonId`, `cancelNote`, `cancelledAt`, `cancelledById` | Sabab ro'yxatdan, izoh alohida maydonda | OS-177, OS-185, OS-186 | B2 |
| `OrderEditLog` | Tahrir tarixi: har o'zgargan maydon uchun qator (`field`, `fieldLabel`, `oldValue`, `newValue`, `editedById`, `editedByName`, `editedAt`, `batchId` = bitta "Saqlash") | OS-180, OS-214 | B2 (ko'rish ruxsati: R) |
| `Order.deliveryLocationUrl` | Manzil havolasi (xarita) | OS-181 | B1 (yetkazish oynasi), B2 |
| `OrderExpense` | Buyurtmaga haqiqiy xarajat: `kind` (UNLOADING, INSTALLATION, DELIVERY, OTHER), `title`, `amount`, `currency`, `payer` (COMPANY/CLIENT), `payeeId`/`payeeName` (kimga), `paymentId` (kassadan chiqim), `paidAt` | OS-203 | B2 (M hisobotda) |
| `OrderExpenseKind`, `OrderExpensePayer` enum | | OS-203 | B2 |
| `CustomerKind.WHOLESALE` (yangi enum qiymati) | "Ulgurji". `RESELLER` saqlanadi (legacy, UI'da "Ulgurji"); mavjud RESELLER qatorlari **o'zgartirilmadi** (enum qiymatini shu migratsiyada ishlatib bo'lmaydi). B2/C yangi yozuvga WHOLESALE yozadi, o'qishda RESELLER = WHOLESALE | OS-167 | B2, C |

Boshlang'ich bosqichlar (13 qator): har `OrderStatus` uchun bittadan + `DELIVERY` ("Yetkazib berish", `mapsToStatus = READY`, `opensDeliveryForm`, faqat MANUFACTURING). `PROPOSAL` ("Taklif") `isActive=false` (OS-162). Hamma mavjud buyurtmaga `stageId` yozildi.

`OrderStatus` enumiga YANGI qiymat qo'shilmadi (`Record<OrderStatus,...>` ishlatilgan `labels.ts`, `orders-kanban.tsx` sinmasligi uchun). "Yetkazib berish" `OrderStageConfig` qatori sifatida mavjud. B1 `src/lib/state-machine.ts` da `stage` bo'yicha o'tishni qo'llaydi.

## 5. Mijoz: C

| Nom | Maqsad | OS | Kim |
|---|---|---|---|
| `ClientProfile.archivedAt`, `archivedReason` | Arxiv (`archivedAt != null` = arxivda). `archivedReason`: AUTO_90D, MANUAL | OS-244, OS-245 | C |
| `ClientProfile.lastOrderAt` | Oxirgi buyurtma sanasi keshi (backfill qilingan). 90 kun qoidasi: `lastOrderAt < now-90d` -> arxiv. C buyurtma yaratilganda yangilaydi, qaytganda `archivedAt = null` | OS-245 | C (cron: V yoki C) |
| Kredit limit, manba | Allaqachon bor (0-bo'lim) | OS-243, OS-205 | C |

## 6. Stok minimal qoldiq: B2, K2

Yangi maydon yo'q: `CatalogProduct.lowStockThreshold` ishlatiladi (0-bo'lim).

## 7. Rollar / ruxsatlar: R (faqat hujjat; DB o'zgarmadi)

Ruxsat kodda `src/lib/permissions-core.ts` da `ACCESS_GROUPS` (har guruh: `key`, `label`, `cells: { read|write|manage }`), nom = `${key}.${action}`; `ALL_PERMISSIONS` shundan hosil bo'ladi, noma'lum nom `isKnownPermission` da rad etiladi. `ACCESS_ACTIONS` hozir faqat `read|write|manage`, shuning uchun mayda ruxsatlar uchun R ikkita yo'ldan birini tanlaydi: (a) `ACCESS_ACTIONS` ni kengaytirish (`ACCESS_ACTION_LABELS: Record<AccessAction,string>` ham), yoki (b) yangi guruhlar. Tavsiya nomlar (guruh.harakat):

| Ruxsat nomi (tavsiya) | Nima | Kim ishlatadi |
|---|---|---|
| `catalog.price_edit` | Narxni o'zgartirish (`PriceType.editPermission` default qiymati, DB'da shu nom turadi, shuning uchun nomni o'zgartirmang) | P |
| `catalog.price_history_view` | Narx o'zgarishi tarixini ko'rish | P |
| `orders.history_view` | Buyurtma tahrir tarixini ko'rish (`OrderEditLog`) | B2 |
| `orders.stage_manage` | Bosqichlarni sozlash (`OrderStageConfig`) | B1 |
| `orders.cancel` | Buyurtmani bekor qilish | B2 |
| `orders.expense_write` | Buyurtma xarajati (`OrderExpense`) kiritish | B2 |
| `finance.purge` | Korzinadan butunlay o'chirish (hozir `finance.manage` ichida; OS-089: faqat rahbar) | M |
| `finance.export` | Moliya/hisobot eksporti | M |
| `warehouse.adjust` | Korrektirovka (ADJUST/WASTE harakat) | K1 |
| `warehouse.receipt_post` | Kirimni POSTED qilish (qoralamadan farqli) | K1 |
| `purchase.read`, `purchase.write` | Zakaz (`PurchaseOrder`) | K2 |
| `clients.archive` | Mijozni arxivlash/qaytarish | C |
| `reports.daily_write`, `reports.daily_view` | Kunlik hisobot (`DailyReport`) yozish / hammasini ko'rish | M, V |
| `help.manage` | Yordam so'rovlariga javob (`HelpTicket`) | U/R |
| `history.view` | Umumiy audit tarixini ko'rish (OS-040: rahbar + ruxsat berilgan menejer) | R |

Eslatma: DB'da faqat `PriceType.editPermission` ruxsat nomini saqlaydi; qolganlari kodda. `Role` va `CustomRole.permissions` (Json) o'zgarmadi.

## 8. Yordam: U/R (UI), `HelpTicket`

`HelpTicket`: `seq` (#12), `userId`, `userNameSnapshot`, `subject`, `message`, `pageUrl`, `status` (OPEN/ANSWERED/CLOSED), `answer`, `answeredById`, `answeredAt`. Enum `HelpTicketStatus`. OS-280, OS-281. (Yordam oynasi F2-uikit'da, API/sahifa egasi: R yoki U, menejer belgilaydi.)

## 9. Vazifalar "xato/bag" turi: R

`Task.isBug` Boolean; enum emas, shuning uchun DB o'zgarmaydi va **DROP qilinmaydi**. Tavsiya: R vazifa formasidan "Xato/bag" tanlovini yashiradi, ro'yxatdagi qizil belgini eski yozuvlar uchun qoldiradi. OS-247.

## 10. Ovozli kiritish alias: V

`VoiceAlias`: `userId` (xodim id yoki `"*"` = hamma uchun; NULL emas, shuning uchun `@@unique([userId, phraseNorm])` ishlaydi), `phrase`, `phraseNorm` (kichik harf, ortiqcha bo'shliqsiz), `targetType` (ACCOUNT, CATEGORY, SUBCATEGORY, COUNTERPARTY, DEPARTMENT), `targetId`, `targetLabel`, `hits`, `lastUsedAt`. Enum `VoiceAliasTarget`. Masalan "9953" -> ACCOUNT. OS-094. Foydalanuvchi shaxsiy alias umumiyni bosib o'tadi (V mantig'i).

## 11. Kunlik hisobot: M, V

`DailyReport`: `reportDate` (Date), `userId` (`@@unique([userId, reportDate])`), `userNameSnapshot`, `warehouseId`, `status` (DRAFT/SUBMITTED), `source` (web | telegram), `currency`, `totalSales`, `cashAmount`, `minusAmount`, `plusAmount`, `debtAmount`, `balance`, `note`, `rawText`, `submittedAt`. `DailyReportLine`: `kind` (MINUS, PLUS, DEBT), `counterpartyId`, `counterpartyName`, `amount`, `note`, `sortOrder`. Enumlar `DailyReportStatus`, `DailyReportLineKind`. OS-125 (M: sahifa/hisobot), OS-126 (V: bot).

## 12. Indekslar (hisobotlar uchun)

| Jadval | Indeks | Nega |
|---|---|---|
| `Order` | `(sellerEmployeeId, createdAt)`, `(clientId, createdAt)`, `(status, createdAt)`, `stageId`, `cancelReasonId` | eng yaxshi sotuvchi/mijoz, kanban (OS-122, OS-205) |
| `Payment` | `(categoryId, date)`, `(accountId, date)`, `(counterpartyId, date)` | moliya hisobotlari, hisob ko'chirmasi |
| `StockMovement` | `(type, createdAt)`, `(catalogProductId, createdAt)`, `stockReceiptId` | qaysi mahsulot ko'p/kam ketyapti (OS-150) |
| `Attendance` | `(date, clockIn)` | kechikish hisoboti (OS-123) |
| `ClientProfile` | `archivedAt`, `lastOrderAt` | arxiv filtri |

## Qo'shimcha kod o'zgarishi (kichik, additiv)

- `src/lib/labels.ts`: `customerKindLabel` ga `WHOLESALE: "Ulgurji"` (aks holda `Record<CustomerKind,string>` tsc xatosi beradi).

## Ma'lumot bazasi eslatmalari

- Migratsiya yangi bazada noldan ham (`migrate deploy`), mavjud bazada ham toza o'tadi (tekshirilgan).
- Hamma yangi foydalanuvchi id maydonlari (`createdById`, `changedById` ...) oddiy String (FK yo'q), `OrderStatusHistory.changedById` uslubida: foydalanuvchi o'chsa tarix saqlanadi.
- Boshlang'ich qatorlar (PriceType, OrderCancelReason, OrderStageConfig) migratsiya SQL ichida, `prisma/seed.ts` ga tegilmadi (seed ham migratsiyadan keyin ishlaydi).
