// Server va client komponentlar uchun umumiy (oddiy modul - "use client" emas)

/** Kategoriya, bo'lim va hisob ranglari - Tailwind sinflari to'liq yozilishi shart */
export const COLOR_NAMES = ["slate", "emerald", "teal", "sky", "indigo", "violet", "pink", "rose", "orange", "amber"] as const;
export const COLOR_DOT: Record<string, string> = {
  slate: "bg-slate-400",
  emerald: "bg-emerald-500",
  teal: "bg-teal-500",
  sky: "bg-sky-500",
  indigo: "bg-indigo-500",
  violet: "bg-violet-500",
  pink: "bg-pink-500",
  rose: "bg-rose-500",
  orange: "bg-orange-500",
  amber: "bg-amber-500",
};

/** Rang nomlari (o'zbekcha): tanlagich tugmalarida sarlavha va ekran o'quvchi uchun */
export const COLOR_LABEL: Record<string, string> = {
  slate: "Kulrang",
  emerald: "Zumrad yashil",
  teal: "Yashil-moviy",
  sky: "Osmon rang",
  indigo: "To'q ko'k",
  violet: "Binafsha",
  pink: "Pushti",
  rose: "Qizil-pushti",
  orange: "To'q sariq",
  amber: "Sariq",
};
