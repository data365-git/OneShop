import {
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
      { label: "Buyurtmalar", href: "/buyurtmalar", icon: ShoppingCart },
      { label: "Kassa (POS)", href: "/pos", icon: Receipt },
      { label: "Mijozlar", href: "/mijozlar", icon: Users, matchHrefs: ["/kontragentlar", "/crm"] },
    ],
  },
  {
    title: "Boshqaruv",
    items: [
      { label: "Omborxona", href: "/omborxona", icon: Package, matchHrefs: ["/katalog"] },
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
      { label: "Xodimlar", href: "/xodimlar", icon: UserCog },
    ],
  },
  {
    title: "Tizim",
    items: [
      { label: "Hisobotlar", href: "/hisobotlar", icon: BarChart3 },
      { label: "Sozlamalar", href: "/sozlamalar", icon: Settings, matchHrefs: ["/filiallar"] },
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
  "/moliya/qarzdorliklar": "Qarzdorliklar",
  "/moliya/takroriy": "Takroriy to'lovlar",
  "/moliya/tranzaksiyalar": "Tranzaksiyalar",
  "/sozlamalar/ruxsatlar": "Ruxsatlar",
  "/sozlamalar/xavfsizlik": "Xavfsizlik",
  "/sozlamalar/xavfsizlik/qurilmalar": "Qurilmalar",
  "/sozlamalar/xavfsizlik/jurnal": "Jurnal",
  "/xabarnomalar": "Bildirishnomalar",
  "/xodimlar/davomad": "Davomat",
  "/xodimlar/oylik": "Oylik",
};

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
  if (detail) out.push("Kartochka");
  return out.length ? out : ["OneShop"];
}
