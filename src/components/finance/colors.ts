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
export const COLOR_GRADIENT: Record<string, string> = {
  slate: "from-slate-500 to-slate-700",
  emerald: "from-emerald-500 to-teal-600",
  teal: "from-teal-500 to-cyan-600",
  sky: "from-cyan-500 to-sky-600",
  indigo: "from-blue-500 to-indigo-600",
  violet: "from-violet-500 to-purple-600",
  pink: "from-pink-500 to-fuchsia-600",
  rose: "from-rose-500 to-pink-600",
  orange: "from-orange-500 to-red-500",
  amber: "from-amber-500 to-orange-600",
};
