"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_GROUPS, isNavActive, pathMatches, type NavItem } from "@/components/nav-items";

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

// Chap menyu: to'q ko'k-qora, ekran chetiga yopishgan (desktop'da sticky,
// telefonda chapdan chiqadigan oyna). Faol band - to'q ko'k fon va chapda
// 3px ko'k chiziq.
export default function Sidebar({ allowedHrefs }: { allowedHrefs: string[] }) {
  const allowed = new Set(allowedHrefs);
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items
      .filter((i) => allowed.has(i.href))
      .map((i) => (i.children ? { ...i, children: i.children.filter((c) => allowed.has(c.href)) } : i)),
  })).filter((g) => g.items.length > 0);
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Ichki bandli bo'limlar: foydalanuvchi o'zi ochib-yopgan holat; tanlanmagan
  // bo'lsa - shu bo'lim ichida turgan bo'lsak ochiq
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // Sahifa o'zgarganda telefondagi menyu yopiladi (render paytida - effektsiz)
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  return (
    <>
      <button
        onClick={() => setMobileOpen(true)}
        className="md:hidden fixed top-[11px] left-3 z-30 w-[42px] h-[42px] grid place-items-center rounded-xl bg-panel border border-border text-ink"
        aria-label="Menyu"
        title="Menyu"
      >
        <Menu size={18} />
      </button>

      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="md:hidden fixed inset-0 z-40 bg-[#0f172a]/60 backdrop-blur-xs animate-fadeIn"
          aria-hidden
        />
      )}

      <aside
        className={cn(
          "fixed md:sticky left-0 top-0 h-dvh shrink-0 bg-sidebar border-r border-sidebar-border flex flex-col z-50 transition-[width,translate] duration-200 ease-out print:hidden",
          collapsed ? "md:w-[76px] w-[270px]" : "w-[270px]",
          mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        )}
      >
        <div className={cn("flex items-center h-[72px] shrink-0 gap-2", collapsed ? "md:justify-center px-4 md:px-0" : "px-4 justify-between")}>
          <Link href="/" className="flex items-center gap-3 min-w-0 rounded-[13px] outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60" aria-label="OneShop ERP">
            <span className="w-[42px] h-[42px] shrink-0 rounded-[13px] bg-gradient-to-br from-[#60a5fa] to-[#2563eb] text-white grid place-items-center text-lg font-extrabold">
              O
            </span>
            <span className={cn("min-w-0", collapsed && "md:hidden")}>
              <span className="block text-[15px] font-bold text-white leading-tight">OneShop</span>
              <span className="block text-[11px] text-slate-400 leading-tight mt-0.5">ERP tizimi</span>
            </span>
          </Link>
          <button
            onClick={() => setMobileOpen(false)}
            className="md:hidden w-8 h-8 grid place-items-center rounded-lg text-sidebar-ink hover:bg-sidebar-hover hover:text-white"
            aria-label="Yopish"
            title="Yopish"
          >
            <X size={16} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 [scrollbar-color:#1e293b_transparent]">
          {groups.map((g) => (
            <div key={g.title} className="mb-2">
              {collapsed ? (
                <div className="hidden md:block mx-3 my-2 border-t border-sidebar-border" />
              ) : null}
              <div className={cn("text-[10px] uppercase tracking-widest font-bold text-sidebar-muted px-2.5 pt-2 pb-1", collapsed && "md:hidden")}>
                {g.title}
              </div>
              <div className="space-y-0.5">
                {g.items.map((item) => {
                  const on = isNavActive(pathname, item);
                  if (!item.children?.length) {
                    return <NavLink key={item.href} item={item} on={on} collapsed={collapsed} />;
                  }
                  const open = expanded[item.href] ?? on;
                  return (
                    <div key={item.href}>
                      {/* Yig'ilgan menyuda - oddiy havola (bo'limning birinchi sahifasi) */}
                      {collapsed && <NavLink item={item} on={on} collapsed className="hidden md:flex" />}
                      <button
                        type="button"
                        onClick={() => setExpanded((e) => ({ ...e, [item.href]: !open }))}
                        aria-expanded={open}
                        className={cn(
                          "w-full flex items-center gap-2.5 rounded-[11px] px-3 py-2.5 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60",
                          collapsed && "md:hidden",
                          on ? "text-white font-semibold" : "text-sidebar-ink font-medium hover:bg-sidebar-hover hover:text-white"
                        )}
                      >
                        <item.icon size={18} className="shrink-0" />
                        <span className="flex-1 text-left truncate">{item.label}</span>
                        <ChevronDown size={15} className={cn("shrink-0 opacity-60 transition-transform duration-200", open && "rotate-180")} />
                      </button>
                      {open && (
                        <div className={cn("ml-[21px] pl-2.5 border-l border-sidebar-border space-y-0.5 py-0.5", collapsed && "md:hidden")}>
                          {item.children.map((c) => (
                            <NavLink key={c.href} item={c} on={pathMatches(pathname, c.href)} collapsed={false} small />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className={cn("hidden md:flex items-center shrink-0 border-t border-sidebar-border h-12 px-3", collapsed ? "justify-center" : "justify-between")}>
          {!collapsed && (
            <span className="text-[11px] text-sidebar-muted tabular-nums truncate pl-1" title="Joriy versiya">
              Versiya {BUILD_ID.split("-").pop()}
            </span>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="w-8 h-8 grid place-items-center rounded-lg text-sidebar-ink hover:bg-sidebar-hover hover:text-white transition-colors"
            aria-label={collapsed ? "Menyuni kengaytirish" : "Menyuni yig'ish"}
            title={collapsed ? "Menyuni kengaytirish" : "Menyuni yig'ish"}
          >
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
        </div>
      </aside>
    </>
  );
}

function NavLink({
  item,
  on,
  collapsed,
  small,
  className,
}: {
  item: NavItem;
  on: boolean;
  collapsed: boolean;
  small?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={item.href}
      title={collapsed ? item.label : undefined}
      aria-current={on ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-[11px] text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60",
        small ? "px-2.5 py-2" : "px-3 py-2.5",
        collapsed && "md:justify-center md:px-0",
        on
          ? "bg-sidebar-active text-white font-semibold shadow-[inset_3px_0_0_var(--sidebar-accent)]"
          : "text-sidebar-ink font-medium hover:bg-sidebar-hover hover:text-white",
        className
      )}
    >
      <item.icon size={small ? 16 : 18} className="shrink-0" />
      <span className={cn("truncate", collapsed && "md:hidden")}>{item.label}</span>
    </Link>
  );
}
