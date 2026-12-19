// Uzbek labels for enums.  Central place so translations live in one file.

import type {
  OrderStatus,
  OrderType,
  OrderPriority,
  OrderChannel,
  FulfillmentType,
  PaymentType,
  PaymentTxType,
  PaymentSource,
  PaymentStatus,
  PaymentMethod,
  RollStatus,
  UnitType,
  MovementType,
  CounterpartyType,
  AccountType,
  Currency,
  Role,
  NotificationType,
  CustomerKind,
  CrmFunnel,
} from "@prisma/client";

export const orderStatusLabel: Record<OrderStatus, string> = {
  YANGI_SOROV: "Yangi so'rov",
  MASLAHAT_BERILDI: "Maslahat berildi",
  NARX_KELISHILDI: "Narx kelishildi",
  BUYURTMA_OLINDI: "Buyurtma olindi",
  YETKAZILMOQDA: "Yetkazilmoqda",
  YAKUNLANDI: "Yakunlandi",
  PROPOSAL: "Taklif",
  NEW: "Yangi",
  PROCESSING: "Ishlanmoqda",
  READY: "Tayyor",
  DELIVERED: "Yetkazildi",
  CANCELLED: "Bekor bo'ldi",
};

export const orderStatusColor: Record<OrderStatus, string> = {
  YANGI_SOROV: "bg-slate-100 text-slate-700",
  MASLAHAT_BERILDI: "bg-slate-100 text-slate-700",
  NARX_KELISHILDI: "bg-blue-100 text-blue-700",
  BUYURTMA_OLINDI: "bg-amber-100 text-amber-700",
  YETKAZILMOQDA: "bg-blue-100 text-blue-700",
  YAKUNLANDI: "bg-emerald-100 text-emerald-700",
  PROPOSAL: "bg-slate-100 text-slate-700",
  NEW: "bg-slate-100 text-slate-700",
  PROCESSING: "bg-amber-100 text-amber-700",
  READY: "bg-blue-100 text-blue-700",
  DELIVERED: "bg-emerald-100 text-emerald-700",
  CANCELLED: "bg-rose-100 text-rose-700",
};

export const orderTypeLabel: Record<OrderType, string> = {
  RETAIL: "Chakana",
  WHOLESALE: "Ulgurji",
  MANUFACTURING: "Ishlab chiqarish",
  POS: "Kassa",
};

export const orderPriorityLabel: Record<OrderPriority, string> = {
  NORMAL: "Odatiy",
  HIGH: "Yuqori",
  VIP: "VIP",
  URGENT_1D: "1 kun ichida",
  URGENT_3D: "3 kun ichida",
  URGENT_7D: "7 kun ichida",
};

export const orderPriorityColor: Record<OrderPriority, string> = {
  NORMAL: "bg-slate-100 text-slate-700",
  HIGH: "bg-amber-100 text-amber-700",
  VIP: "bg-amber-100 text-amber-700",
  URGENT_1D: "bg-rose-100 text-rose-700",
  URGENT_3D: "bg-amber-100 text-amber-700",
  URGENT_7D: "bg-blue-100 text-blue-700",
};

export const orderChannelLabel: Record<OrderChannel, string> = {
  INSTAGRAM: "Instagram",
  TELEGRAM: "Telegram",
  PHONE: "Telefon",
  WALK_IN: "Do'kondan",
  WEBSITE: "Sayt",
  OTHER: "Boshqa",
};

export const fulfillmentLabel: Record<FulfillmentType, string> = {
  DELIVERY: "Yetkazish",
  PICKUP: "O'zi olib ketadi",
};

export const paymentTypeLabel: Record<PaymentType, string> = {
  FULL: "To'liq to'lov",
  PARTIAL: "Qisman to'lov",
  DEFERRED: "Kechiktirilgan",
  INSTALLMENT: "Bo'lib to'lash",
  NOT_CONFIRMED: "Tasdiqlanmagan",
};

export const paymentTxLabel: Record<PaymentTxType, string> = {
  CASH_IN: "Kassa kirim",
  CASH_OUT: "Kassa chiqim",
  BANK_IN: "Bank kirim",
  BANK_OUT: "Bank chiqim",
  TRANSFER: "Ko'chirish",
};

export const paymentStatusLabel: Record<PaymentStatus, string> = {
  CONFIRMED: "Tasdiqlangan",
  PENDING: "Kutilmoqda",
  CANCELLED: "Bekor qilingan",
};

export const paymentStatusColor: Record<PaymentStatus, string> = {
  CONFIRMED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  CANCELLED: "bg-rose-50 text-rose-700 border-rose-200",
};

export const paymentMethodLabel: Record<PaymentMethod, string> = {
  CASH: "Naqd",
  CARD: "Karta",
  BANK: "Bank o'tkazmasi",
  PAYME: "Payme",
  CLICK: "Click",
};

export const paymentDirLabel: Record<"IN" | "OUT" | "TRANSFER", string> = {
  IN: "Kirim",
  OUT: "Chiqim",
  TRANSFER: "Ko'chirish",
};

export const paymentSourceLabel: Record<PaymentSource, string> = {
  ADJUSTMENT: "Balansni to'g'rilash",
  ORDER: "Buyurtma",
  EXPENSE: "Xarajat",
  PAYROLL: "Oylik",
  SUPPLIER_DEBT_PAYMENT: "Ta'minotchi qarzi",
  SHIPMENT: "Konteyner",
  BATCH_RECEIVE: "Partiya qabuli",
  PAYMENT_SCHEDULE: "Bo'lib to'lash",
  LOAN: "Kredit",
  FOUNDER_TX: "Ta'sischi",
  MANUAL: "Qo'lda",
};

export const rollStatusLabel: Record<RollStatus, string> = {
  AVAILABLE: "Mavjud",
  RESERVED: "Bandlangan",
  IN_USE: "Ishlatilmoqda",
  DEPLETED: "Tugagan",
};

export const unitTypeLabel: Record<UnitType, string> = {
  DONA: "dona",
  METR: "metr",
  M2: "m²",
  MM: "mm",
  KG: "kg",
  LITR: "litr",
};

export const movementTypeLabel: Record<MovementType, string> = {
  IN: "Kirim",
  OUT: "Chiqim",
  ADJUST: "Sozlash",
  WASTE: "Chiqindi",
};

export const counterpartyTypeLabel: Record<CounterpartyType, string> = {
  CLIENT: "Mijoz",
  SUPPLIER: "Ta'minotchi",
  EMPLOYEE: "Xodim",
  FOUNDER: "Ta'sischi",
  LENDER: "Kreditor",
  OTHER: "Boshqa",
};

export const accountTypeLabel: Record<AccountType, string> = {
  CASH: "Kassa",
  BANK: "Bank",
};

export const currencyLabel: Record<Currency, string> = {
  UZS: "so'm",
  USD: "$",
  EUR: "€",
  RUB: "₽",
};

export const roleLabel: Record<Role, string> = {
  SUPER_ADMIN: "Bosh administrator",
  ADMIN: "Administrator",
  MANAGER: "Menejer",
  USER: "Foydalanuvchi",
  RAHBAR: "Rahbar",
  SOTUVCHI: "Sotuvchi",
  SEX_MUDIRI: "Sex mudiri",
  OMBORCHI: "Omborchi",
  BUXGALTER: "Buxgalter",
  TAMINOTCHI: "Ta'minotchi (Telegram)",
  MIJOZ: "Mijoz (Telegram)",
  HAYDOVCHI: "Haydovchi (Telegram)",
  SELLER: "Sotuvchi (eski)",
  WAREHOUSE: "Omborchi (eski)",
  ACCOUNTANT: "Buxgalter (eski)",
};

export const notifTypeLabel: Record<NotificationType, string> = {
  INFO: "Xabar",
  SUCCESS: "Muvaffaqiyat",
  WARNING: "Ogohlantirish",
  DANGER: "Xato",
};

export const customerKindLabel: Record<CustomerKind, string> = {
  RESELLER: "Qayta sotuvchi",
  RETAIL: "Chakana",
  WHOLESALE: "Ulgurji",
};

export const crmFunnelLabel: Record<CrmFunnel, string> = {
  LEAD: "Lead",
  BUYER: "Xaridor",
};
