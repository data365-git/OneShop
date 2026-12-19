"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, LogOut, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_GROUPS, isNavActive, pathMatches, type NavItem } from "@/components/nav-items";
import ThemeToggle from "@/components/theme-toggle";
import { lockScroll, useFocusTrap } from "@/components/use-focus-trap";

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

// Menyuning yig'ilgan/yoyilgan holati shu brauzerda eslab qolinadi
const COLLAPSE_KEY = "oneshop:sidebar:collapsed";
const collapseListeners = new Set<() => void>();
function subscribeCollapsed(cb: () => void) {
  collapseListeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === COLLAPSE_KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    collapseListeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}
function writeCollapsed(v: boolean) {
  try {
    localStorage.setItem(COLLAPSE_KEY, v ? "1" : "0");
  } catch {
    // saqlanmasa ham joriy oynada ishlaydi
  }
  collapseListeners.forEach((l) => l());
}

// Telefon kengligi (md dan kichik) - menyu chiquvchi oyna bo'ladi
const MOBILE_Q = "(max-width: 767px)";
function subscribeMobile(cb: () => void) {
  const mq = window.matchMedia(MOBILE_Q);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const readMobile = () => window.matchMedia(MOBILE_Q).matches;

// Chap menyu: to'q ko'k-qora, ekran chetiga yopishgan (desktop'da sticky,
// telefonda chapdan chiqadigan oyna). Faol band - to'q ko'k fon va chapda
// 3px ko'k chiziq.
export default function Sidebar({
  allowedHrefs,
  user,
}: {
  allowedHrefs: string[];
  /** Foydalanuvchi bloki (ism, rol, chiqish) menyu pastida */
  user?: { name: string; roleLabel: string };
}) {
  const allowed = new Set(allowedHrefs);
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items
      .filter((i) => allowed.has(i.href))
      .map((i) => (i.children ? { ...i, children: i.children.filter((c) => allowed.has(c.href)) } : i))
      // Bitta ichki band qolsa - ochiladigan bo'lim emas, oddiy havola
      .map((i) => (i.children && i.children.length < 2 ? { ...i, children: undefined } : i)),
  })).filter((g) => g.items.length > 0);
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const setCollapsed = writeCollapsed;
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

  const isMobile = useSyncExternalStore(subscribeMobile, readMobile, () => false);
  const drawer = isMobile && mobileOpen;
  const asideRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Ochilganda fokus menyuga o'tadi, Tab ichida aylanadi, yopilganda
  // fokus «Menyu» tugmasiga qaytadi
  useFocusTrap(asideRef, drawer, { initialFocus: closeRef });

  useEffect(() => {
    if (!drawer) return;
    const unlock = lockScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unlock();
      window.removeEventListener("keydown", onKey);
    };
  }, [drawer]);

  return (
    <>
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="md:hidden fixed top-[calc(11px+env(safe-area-inset-top))] left-3 z-30 w-[42px] h-[42px] grid place-items-center rounded-xl bg-panel border border-border text-ink print:hidden"
        aria-label="Menyu"
        title="Menyu"
        aria-expanded={mobileOpen}
        aria-controls="app-sidebar"
      >
        <Menu size={18} />
      </button>

      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="md:hidden fixed inset-0 z-40 bg-scrim backdrop-blur-xs animate-fadeIn overscroll-contain"
          aria-hidden
        />
      )}

      <aside
        ref={asideRef}
        id="app-sidebar"
        tabIndex={-1}
        // Telefonda yopiq menyu ekrandan tashqarida - Tab unga kirmasin
        inert={isMobile && !mobileOpen}
        role={drawer ? "dialog" : undefined}
        aria-modal={drawer || undefined}
        aria-label={drawer ? "Menyu" : undefined}
        className={cn(
          "outline-none",
          "fixed md:sticky left-0 top-0 h-dvh shrink-0 bg-sidebar border-r border-sidebar-border flex flex-col z-50 transition-[width,translate] duration-200 ease-out print:hidden",
          collapsed ? "md:w-[76px] w-[270px]" : "w-[270px]",
          mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        )}
      >
        <div className={cn("flex items-center h-[72px] shrink-0 gap-2", collapsed ? "md:justify-center px-4 md:px-0" : "px-4 justify-between")}>
          <Link href="/" className="flex items-center gap-3 min-w-0 rounded-[13px] outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60" aria-label="OneShop ERP">
            <span className="w-[42px] h-[42px] shrink-0 rounded-[13px] bg-gradient-to-br from-sidebar-accent to-primary text-white grid place-items-center text-lg font-extrabold">
              O
            </span>
            <span className={cn("min-w-0", collapsed && "md:hidden")}>
              <span className="block text-[15px] font-bold text-white leading-tight">OneShop</span>
              <span className="block text-[11px] text-slate-400 leading-tight mt-0.5">ERP tizimi</span>
            </span>
          </Link>
          <button
            ref={closeRef}
            type="button"
            onClick={() => setMobileOpen(false)}
            className="md:hidden w-9 h-9 grid place-items-center rounded-lg text-sidebar-ink hover:bg-sidebar-hover hover:text-white"
            aria-label="Yopish"
            title="Yopish"
          >
            <X size={16} />
          </button>
        </div>

        <nav aria-label="Asosiy menyu" className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 pb-3 [scrollbar-color:var(--sidebar-border)_transparent]">
          {groups.map((g) => (
            <div key={g.title} className="mb-2">
              {collapsed ? (
                <div className="hidden md:block mx-3 my-2 border-t border-sidebar-border" />
              ) : null}
              <div className={cn("text-[11px] uppercase tracking-widest font-bold text-sidebar-muted px-2.5 pt-2 pb-1", collapsed && "md:hidden")}>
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
                          on ? "text-white font-semibold bg-sidebar-hover/60" : "text-sidebar-ink font-medium hover:bg-sidebar-hover hover:text-white"
                        )}
                      >
                        <item.icon size={18} className="shrink-0" />
                        <span className="flex-1 text-left truncate">{item.label}</span>
                        <ChevronDown size={15} className={cn("shrink-0 opacity-60 transition-transform duration-200", open && "rotate-180")} />
                      </button>
                      {open && (
                        <div className={cn("ml-[21px] pl-2.5 border-l border-sidebar-border space-y-0.5 py-0.5", collapsed && "md:hidden")}>
                          {(() => {
                            // Faqat eng aniq mos keladigan band yonadi
                            // (/omborxona/prognoz'da «Qoldiqlar» emas, «Prognoz»)
                            const best = item.children
                              .filter((c) => pathMatches(pathname, c.href))
                              .sort((a, b) => b.href.length - a.href.length)[0]?.href;
                            return item.children.map((c) => (
                              <NavLink key={c.href} item={c} on={c.href === best} collapsed={false} small />
                            ));
                          })()}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Menyu pasti: foydalanuvchi bloki, kun/tun tugmasi, versiya va yig'ish tugmasi */}
        <div className="shrink-0 border-t border-sidebar-border px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3 space-y-2.5" data-sidebar-footer>
          {user && (
            <div className={cn("flex items-center gap-2", collapsed && "md:flex-col")} data-user-block>
              <Link
                href="/sozlamalar"
                title={`Profil: ${user.name}`}
                aria-label={`Profil: ${user.name}`}
                className={cn(
                  "flex items-center gap-2.5 min-w-0 flex-1 rounded-[11px] p-1.5 hover:bg-sidebar-hover outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60",
                  collapsed && "md:flex-none md:p-0"
                )}
              >
                <span className="w-9 h-9 shrink-0 rounded-xl bg-blue-50 text-blue-700 grid place-items-center text-[13px] font-bold">
                  {initialsOf(user.name)}
                </span>
                <span className={cn("leading-tight min-w-0", collapsed && "md:hidden")}>
                  <span className="block text-[13px] font-bold text-white truncate">{user.name}</span>
                  <span className="block text-[11px] text-sidebar-muted truncate">{user.roleLabel}</span>
                </span>
              </Link>
              <form action="/api/auth/logout" method="POST" className="shrink-0">
                <button
                  type="submit"
                  aria-label="Chiqish"
                  title="Chiqish"
                  className="w-9 h-9 grid place-items-center rounded-[10px] border border-sidebar-border text-sidebar-ink hover:bg-sidebar-hover hover:text-white transition-colors"
                >
                  <LogOut size={16} />
                </button>
              </form>
            </div>
          )}
          <div className={cn("flex items-center", collapsed ? "md:flex-col md:gap-2 justify-between" : "justify-between")}>
            <ThemeToggle className="w-9 h-9 border-sidebar-border bg-transparent text-sidebar-ink hover:bg-sidebar-hover hover:text-white" />
            {!collapsed && (
              <span className="text-[11px] text-sidebar-muted tabular-nums truncate px-2" title="Joriy versiya">
                Versiya {BUILD_ID.split("-").pop()}
              </span>
            )}
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              className="hidden md:grid w-9 h-9 place-items-center rounded-lg text-sidebar-ink hover:bg-sidebar-hover hover:text-white transition-colors"
              aria-label={collapsed ? "Menyuni kengaytirish" : "Menyuni yig'ish"}
              title={collapsed ? "Menyuni kengaytirish" : "Menyuni yig'ish"}
            >
              {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?"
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
