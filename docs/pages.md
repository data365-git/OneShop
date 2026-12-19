# docs/pages.md: sahifa inventarizatsiyasi (ERP_QA.md 2-qism shabloni)

Yangi sahifa shu qator bilan birga qo'shiladi. Tur kodlari: `R` ro'yxat, `T` tafsilot, `F` forma, `E` tahrirlash, `M` modal, `D` dashboard/hisobot, `S` sozlama, `P` POS, `X` hujjat/yashirin.

Umumiy qobiq (hamma `(app)` sahifasida): chap menyu `Sidebar` (pastida foydalanuvchi bloki, chiqish, kun/tun tugmasi, versiya), yuqori panel `Topbar` (non yo'li, yangi qurilma belgisi, ishga keldim belgisi, bildirishnoma, `?` yordam).

| # | Marshrut | Turi | Asosiy komponentlar | Kim ko'radi | Pul/ombor yozadimi | Holat |
|---|---|---|---|---|---|---|
| 1 | `/` | D | StatsCards, grafiklar | dashboard.read | yo'q | ✅ |
| 2 | `/login` | S | LoginForm | hamma (kirmagan) | yo'q | ✅ |
| 3 | `/parolni-almashtirish` | S | ChangePasswordForm, Field | kirgan foydalanuvchi | yo'q | ✅ |
| 4 | `/buyurtmalar` | R | ListToolbar, Kanban/jadval, StageStepper | orders.read | yo'q | ✅ |
| 5 | `/buyurtmalar/yangi` | F | OrderForm, ProductPicker, Label | orders.write | **ha** (ombor, qarz) | ✅ |
| 6 | `/buyurtmalar/[id]` | T | StageStepper, IconLink (nakladnoy), AuditHistory | orders.read | **ha** | ✅ |
| 7 | `/buyurtmalar/[id]/tahrirlash` | E | OrderForm | orders.write | **ha** | ✅ |
| 8 | `/pos` | P | POS client, Receipt, Select | pos.read | **ha** | ✅ |
| 9 | `/mijozlar` | R | ListToolbar (FilterBar), PageSettings | clients.read (sotuvchi/menejer faqat o'z mijozlari) | yo'q | ✅ |
| 10 | `/mijozlar/[id]` | T | CreditLimitPanel, PaymentModal, OwnerPanel (clients.assign) | clients.read (faqat o'z mijozi) | **ha** (to'lov, limit) | ✅ |
| 11 | `/kontragentlar` | R | ListToolbar (FilterBar) | counterparties.read | yo'q | ✅ |
| 12 | `/kontragentlar/[id]` | T | PartyActions | counterparties.read | **ha** | ✅ |
| 13 | `/crm` | X | (yashirilgan, CRM_ENABLED=false, '/' ga yo'naltiradi) | hech kim | yo'q | ✅ |
| 14 | `/omborxona` | R | ListToolbar, StockModals (Label) | warehouse.read | **ha** (kirim/chiqim) | ✅ |
| 15 | `/omborxona/zakazlar` | R | OrdersClient, FilterBar | warehouse.read | **ha** | ✅ |
| 16 | `/omborxona/prognoz` | D | ListToolbar, PageHeader titleTip (Tip) | warehouse.read | yo'q | ✅ |
| 17 | `/katalog` | R | ListToolbar, ProductManager, Tip (tannarx) | catalog.read | yo'q | ✅ |
| 18 | `/katalog/[id]` | T | RemnantsSection, ProductFormModal | catalog.read | **ha** | ✅ |
| 19 | `/katalog/[id]/recipe` | E | RecipeEditor | catalog.write | yo'q | ✅ |
| 20 | `/filiallar` | R | TransferButton (RequiredMark) | warehouse.read | **ha** (ko'chirish) | ✅ |
| 21 | `/filiallar/[id]` | T | ListToolbar | warehouse.read | yo'q | ✅ |
| 22 | `/moliya` | D | (yo'naltirish: tranzaksiyalar) | finance.read | yo'q | ✅ |
| 23 | `/moliya/tranzaksiyalar` | R | FinanceFilters (FilterBar, FilterDateRange), TransactionsTable, ExportCsvButton | finance.read | **ha** | ✅ |
| 24 | `/moliya/hisoblar` | R | AccountsManager, ListToolbar | finance.read | **ha** | ✅ |
| 25 | `/moliya/hisoblar/[id]` | T | TransactionsTable | finance.read | yo'q | ✅ |
| 26 | `/moliya/kategoriyalar` | R | CategoriesManager (FilterBar) | finance.read | yo'q | ✅ |
| 27 | `/moliya/bolimlar` | R | DepartmentsManager (FilterBar) | finance.read | yo'q | ✅ |
| 28 | `/moliya/takroriy` | R | RecurringManager (FilterBar), Tip | finance.read | **ha** | ✅ |
| 29 | `/moliya/byudjet` | D | BudgetEditor, Tip | finance.read | yo'q | ✅ |
| 30 | `/moliya/prognoz` | D | ForecastView, Tip, IconButton (PDF) | finance.read | yo'q | ✅ |
| 31 | `/moliya/qarzdorliklar` | R | ListToolbar | finance.read | yo'q | ✅ |
| 32 | `/moliya/korzina` | R | ListToolbar | finance.read | **ha** (qaytarish) | ✅ |
| 33 | `/vazifalar` | R | TasksPage (FilterBar), TaskForm, TaskSheet | tasks.read | yo'q | ✅ |
| 34 | `/xodimlar` | R | ListToolbar | employees.read | yo'q | ✅ |
| 35 | `/xodimlar/[id]` | T |  | employees.read | yo'q | ✅ |
| 36 | `/xodimlar/davomat` | R | ListToolbar | employees.read | yo'q | ✅ |
| 37 | `/xodimlar/oylik` | R | ListToolbar, PaySalaryButton (RequiredMark) | payroll.read | **ha** | ✅ |
| 38 | `/hisobotlar` | D |  | reports.read | yo'q | ✅ |
| 39 | `/hisobotlar/mijoz-marja` | D | ListToolbar, Tip (marja, tannarx) | reports.read | yo'q | ✅ |
| 40 | `/xabarnomalar` | R | ListToolbar | hamma | yo'q | ✅ |
| 41 | `/sozlamalar` | S | SettingsTabs, UsersManager, WarehousesManager, CategoriesManager, ExchangeRateManager (Tip kurs) | hamma (tizim qismi settings.read) | **ha** (kurs) | ✅ |
| 42 | `/sozlamalar/ruxsatlar` | S | AccessPage (CRM qatori yashirilgan) | settings.read | yo'q | ✅ |
| 43 | `/sozlamalar/xavfsizlik` | S | SecuritySettings | security.manage (faqat rahbar) | yo'q | ✅ |
| 44 | `/sozlamalar/xavfsizlik/qurilmalar` | S | DevicesCard (xodim, qurilma, joy, vaqt, holat, Tasdiqlash/Bloklash) | security.manage | yo'q | ✅ |
| 45 | `/sozlamalar/xavfsizlik/jurnal` | R | SecurityJournal (FilterDateRange) | security.manage yoki history.view (faqat o'qish) | yo'q | ✅ |

## Umumiy komponentlar (shu modul qo'shdi / tuzatdi)

| Komponent | Fayl | Vazifasi |
|---|---|---|
| `HelpTip`, `Tip` | `components/help-tip.tsx`, `tip.tsx`, `lib/help-tips.ts` | "!" izoh belgisi (matnlar bitta joyda) |
| `HelpButton` | `components/help-button.tsx` | "?" yordam paneli: bo'limlar, qidiruv, savol yuborish (`/api/help/ask`) |
| `Field`, `Label`, `RequiredMark` | `components/field.tsx` | majburiy maydon belgisi (qizil *); `FormField` va `finance/ui Field` ham shuni ishlatadi |
| `IconButton`, `IconLink` | `components/icon-button.tsx` | matnsiz ikonkali tugma (aria-label + title majburiy) |
| `FilterBar`, `AddFilterMenu`, `RemovableFilter`, `FilterDateRange` | `components/filters.tsx`, `lib/date-presets.ts` | ixcham qidiruv+filtr, "Filtr qo'shish", kvartal/yil |
| `ListToolbar` | `components/list-toolbar.tsx` | URL asosidagi filtr paneli (19 sahifa) |

## Modal va oynalar
Modal/Dialog (`components/modal.tsx`, `entity`-modallar sahifa komponentlari ichida): katalog mahsulot formasi, kirim/chiqim (`omborxona/stock-modals.tsx`), to'lov (`finance/payment-modal.tsx`), ko'chirish, oylik to'lash, mijoz qo'shish, kontragent, vazifa formasi/oynasi, yordam paneli. To'liq modal ro'yxati va qator amallari (Tahrirlash/Arxiv) "sweep" bosqichida to'ldiriladi.

## Eslatma
- API marshrutlari (`src/app/api/**/route.ts`, 120 ta) ruxsat tekshiruvi bu modulda qayta tekshirilmadi; faqat yangi `POST /api/help/ask` qo'shildi (`requireApiSession`, 10 daqiqada 5 ta chegarasi).
- "Holat" ustuni: ✅ = sahifa mavjud va shu modul tekshirgan sinflar (layout, izoh, majburiy belgi, ikonka, filtr) bo'yicha matritsada ko'rilgan (`todo/matrix/FU-layout-filtr.md`).
| 46 | `/yetkazishlar` | R | EmptyState, kartochkalar (summasiz) | delivery.read (kuryer; faqat o'ziga biriktirilgan) | yo'q | ✅ |
