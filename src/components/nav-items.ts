import { CRM_ENABLED } from "@/lib/features";
import {
  ClipboardList,
  Home,
  ShoppingCart,
  Package,
  Users,
  UserCog,
  Wallet,
  BarChart3,
  Settings,
  Receipt,
  ListTodo,
  ArrowLeftRight,
  Landmark,
  Tags,
  Building2,
  Repeat,
  PiggyBank,
  TrendingUp,
  HandCoins,
  Trash2,
  Kanban,
  Boxes,
  BookOpen,
  GitBranch,
  ShieldCheck,
  MonitorSmartphone,
  ScrollText,
  Settings2,
  Contact,
  CalendarCheck,
  Banknote,
  Truck,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  // Shu href'dan tashqari, boshqa qaysi yo'llarda ham bu band "faol"
  // ko'rinishi kerak (masalan Katalog - Omborxona bo'limining ichki tab'i).
  matchHrefs?: string[];
  /** Ichki bandlar - menyuda bo'lim ostida ochiladi */
  children?: NavItem[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Savdo",
    items: [
      { label: "Bosh sahifa", href: "/", icon: Home },
      { label: "Mening yetkazishlarim", href: "/yetkazishlar", icon: Truck },
      { label: "Buyurtmalar", href: "/buyurtmalar", icon: ShoppingCart },
      { label: "Kassa (POS)", href: "/pos", icon: Receipt },
      {
        label: "Mijozlar",
        href: "/mijozlar",
        icon: Users,
        matchHrefs: ["/kontragentlar"],
        children: [
          { label: "Mijozlar ro'yxati", href: "/mijozlar", icon: Users },
          { label: "Kontragentlar", href: "/kontragentlar", icon: Contact },
        ],
      },
      ...(CRM_ENABLED ? [{ label: "CRM (lidlar)", href: "/crm", icon: Kanban }] : []),
    ],
  },
  {
    title: "Boshqaruv",
    items: [
      {
        label: "Ombor",
        href: "/omborxona",
        icon: Package,
        matchHrefs: ["/katalog", "/filiallar"],
        children: [
          { label: "Qoldiqlar", href: "/omborxona", icon: Boxes },
          { label: "Zakazlar", href: "/omborxona/zakazlar", icon: ClipboardList },
          { label: "Prognoz", href: "/omborxona/prognoz", icon: TrendingUp },
          { label: "Katalog", href: "/katalog", icon: BookOpen },
          { label: "Filiallar (ko'chirish)", href: "/filiallar", icon: GitBranch },
        ],
      },
      {
        label: "Moliya",
        href: "/moliya/tranzaksiyalar",
        icon: Wallet,
        matchHrefs: ["/moliya"],
        children: [
          { label: "Tranzaksiyalar", href: "/moliya/tranzaksiyalar", icon: ArrowLeftRight },
          { label: "Hisoblar", href: "/moliya/hisoblar", icon: Landmark },
          { label: "Kategoriyalar", href: "/moliya/kategoriyalar", icon: Tags },
          { label: "Bo'limlar", href: "/moliya/bolimlar", icon: Building2 },
          { label: "Takroriy to'lovlar", href: "/moliya/takroriy", icon: Repeat },
          { label: "Byudjet", href: "/moliya/byudjet", icon: PiggyBank },
          { label: "Prognoz", href: "/moliya/prognoz", icon: TrendingUp },
          { label: "Qarzdorliklar", href: "/moliya/qarzdorliklar", icon: HandCoins },
          { label: "Korzina", href: "/moliya/korzina", icon: Trash2 },
        ],
      },
      { label: "Vazifalar", href: "/vazifalar", icon: ListTodo },
      {
        label: "Xodimlar",
        href: "/xodimlar",
        icon: UserCog,
        children: [
          { label: "Ro'yxat", href: "/xodimlar", icon: UserCog },
          { label: "Davomat", href: "/xodimlar/davomat", icon: CalendarCheck },
          { label: "Oyliklar", href: "/xodimlar/oylik", icon: Banknote },
        ],
      },
    ],
  },
  {
    title: "Tizim",
    items: [
      { label: "Hisobotlar", href: "/hisobotlar", icon: BarChart3 },
      {
        label: "Sozlamalar",
        href: "/sozlamalar",
        icon: Settings,
        children: [
          { label: "Umumiy", href: "/sozlamalar", icon: Settings2 },
          { label: "Xavfsizlik", href: "/sozlamalar/xavfsizlik", icon: ShieldCheck },
          { label: "Qurilmalar", href: "/sozlamalar/xavfsizlik/qurilmalar", icon: MonitorSmartphone },
          { label: "Jurnal", href: "/sozlamalar/xavfsizlik/jurnal", icon: ScrollText },
        ],
      },
    ],
  },
];

export function pathMatches(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

export function isNavActive(pathname: string, item: NavItem): boolean {
  return pathMatches(pathname, item.href) || (item.matchHrefs?.some((h) => pathMatches(pathname, h)) ?? false);
}

// Yuqori paneldagi non yo'li: bo'lim nomi / sahifa nomi
const PAGE_LABELS: Record<string, string> = {
  "/buyurtmalar/yangi": "Yangi buyurtma",
  "/crm": "CRM",
  "/filiallar": "Filiallar",
  "/hisobotlar/mijoz-marja": "Mijoz marjasi",
  "/katalog": "Katalog",
  "/kontragentlar": "Kontragentlar",
  "/moliya/bolimlar": "Bo'limlar",
  "/moliya/byudjet": "Byudjet",
  "/moliya/hisoblar": "Hisoblar",
  "/moliya/kategoriyalar": "Kategoriyalar",
  "/moliya/korzina": "Korzina",
  "/moliya/prognoz": "Prognoz",
  "/omborxona/prognoz": "Prognoz",
  "/omborxona/zakazlar": "Zakazlar",
  "/moliya/qarzdorliklar": "Qarzdorliklar",
  "/moliya/takroriy": "Takroriy to'lovlar",
  "/moliya/tranzaksiyalar": "Tranzaksiyalar",
  "/sozlamalar/ruxsatlar": "Ruxsatlar",
  "/sozlamalar/xavfsizlik": "Xavfsizlik",
  "/sozlamalar/xavfsizlik/qurilmalar": "Qurilmalar",
  "/sozlamalar/xavfsizlik/jurnal": "Jurnal",
  "/xabarnomalar": "Bildirishnomalar",
  "/xodimlar/davomat": "Davomat",
  "/xodimlar/oylik": "Oylik",
  "/yetkazishlar": "Mening yetkazishlarim",
};

/** Kartochka (ichki sahifa) belgisi - sahifa o'z nomini bersa almashtiriladi (BreadcrumbLabel) */
export const DETAIL_CRUMB = "Kartochka";
const SUB_PAGE_LABELS: Record<string, string> = {
  recipe: "Retsept",
};

/**
 * Yuqori darajadagi sahifa (menyu bandi yoki bo'lim tabi) - bunday
 * sahifalarda «Orqaga» tugmasi ko'rsatilmaydi (PageHeader).
 */
export function isTopLevelPath(pathname: string): boolean {
  if (TOP_LEVEL_EXTRA.has(pathname)) return true;
  return NAV_GROUPS.some((g) =>
    g.items.some(
      (i) => i.href === pathname || i.matchHrefs?.includes(pathname) || i.children?.some((c) => c.href === pathname)
    )
  );
}
const TOP_LEVEL_EXTRA = new Set(["/moliya", "/xabarnomalar", "/xodimlar/davomat", "/xodimlar/oylik"]);

export function breadcrumbFor(pathname: string): string[] {
  if (pathname === "/") return ["Bosh sahifa"];
  const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => isNavActive(pathname, i));
  let page = PAGE_LABELS[pathname];
  let detail = false;
  if (!page) {
    // Ichki sahifa (kartochka): eng yaqin ma'lum ota sahifa
    const parent = Object.keys(PAGE_LABELS)
      .filter((p) => pathname.startsWith(p + "/"))
      .sort((a, b) => b.length - a.length)[0];
    if (parent) page = PAGE_LABELS[parent];
    detail = !!parent || (!!item && pathname.startsWith(item.href + "/"));
  }
  const crumbs = [item?.label, page].filter((x): x is string => !!x);
  const out = crumbs.filter((c, i) => crumbs.indexOf(c) === i);
  if (detail) out.push(DETAIL_CRUMB);
  // Ichki sahifaning ichki bo'limi (mahsulot -> retsept)
  const sub = SUB_PAGE_LABELS[pathname.split("/").pop() ?? ""];
  if (detail && sub) out.push(sub);
  return out.length ? out : ["OneShop"];
}
