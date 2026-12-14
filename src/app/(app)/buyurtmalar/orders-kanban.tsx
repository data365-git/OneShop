"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { startNavProgress } from "@/components/nav-progress";
import type { DragEvent } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ClipboardList,
  MessageCircle,
  Tag,
  ShoppingCart,
  Truck,
  CheckCircle2,
  FileText,
  Sparkles,
  Loader,
  PackageCheck,
  CheckCheck,
  XCircle,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import type { OrderStatus, OrderType, Currency } from "@prisma/client";
import { orderStatusLabel, orderTypeLabel } from "@/lib/labels";
import { allowedTransitions, canTransition } from "@/lib/state-machine";
import { formatMoney } from "@/lib/utils";
import { useOrderTransition } from "./transition-ui";
import CardMenu from "./card-menu";

// Referens dizayn (isell)dagi kabi - har bir bosqich to'liq rangli sarlavha
// panelida, o'ziga xos ikonka bilan.
const STAGE_STYLE: Record<OrderStatus, { bg: string; icon: LucideIcon }> = {
  YANGI_SOROV: { bg: "border-l-slate-400", icon: ClipboardList },
  MASLAHAT_BERILDI: { bg: "border-l-slate-400", icon: MessageCircle },
  NARX_KELISHILDI: { bg: "border-l-blue-500", icon: Tag },
  BUYURTMA_OLINDI: { bg: "border-l-amber-500", icon: ShoppingCart },
  YETKAZILMOQDA: { bg: "border-l-blue-500", icon: Truck },
  YAKUNLANDI: { bg: "border-l-emerald-500", icon: CheckCircle2 },
  PROPOSAL: { bg: "border-l-slate-400", icon: FileText },
  NEW: { bg: "border-l-slate-400", icon: Sparkles },
  PROCESSING: { bg: "border-l-amber-500", icon: Loader },
  READY: { bg: "border-l-blue-500", icon: PackageCheck },
  DELIVERED: { bg: "border-l-emerald-500", icon: CheckCheck },
  CANCELLED: { bg: "border-l-rose-500", icon: XCircle },
};

export interface KanbanOrder {
  id: string;
  orderNumber: string;
  type: OrderType;
  status: OrderStatus;
  clientId: string | null;
  clientName: string;
  total: number;
  paidAmount: number;
  currency: Currency;
  // Serverda tayyor formatlangan matn — mijoz tomonida qayta
  // formatlash Intl/ICU farqidan hydration xatosiga olib kelishi mumkin
  // (server va brauzerning "uz-UZ" locale ma'lumotlari mos kelmasligi).
  createdAtLabel: string;
  // Bosqich bo'yicha saralash uchun — eng oxirgi o'zgargan (ko'chirilgan)
  // buyurtma ustunning tepasida chiqishi kerak.
  updatedAt: string;
}

// Buyurtmalarni bosqich (status) bo'yicha ustunlarga ajratib, qo'lda
// ushlab boshqa ustunga tashlash orqali holatini o'zgartiradigan kanban.
// Ruxsat etilmagan o'tish (state-machine.ts) bo'lsa — serverga so'rov
// yuborilmasdan, darhol xato ko'rsatiladi.
export default function OrdersKanban({
  orders,
  stages,
}: {
  orders: KanbanOrder[];
  // Aralash pipeline (chakana/ulgurji vs ishlab chiqarish)larni bitta
  // kanban'da 12 ta ustunga cho'zib yubormaslik uchun — server "Turi"
  // filteriga qarab tegishli bosqichlar ro'yxatini hisoblab beradi.
  stages: OrderStatus[];
}) {
  const router = useRouter();
  const [items, setItems] = useState(orders);
  // Qidiruv/filtr o'zgarib, server yangi `orders` prop yuborsa — mahalliy
  // holatni shu bilan sinxronlaymiz (aks holda eski ro'yxat qolib ketardi).
  const [prevOrders, setPrevOrders] = useState(orders);
  if (prevOrders !== orders) {
    setPrevOrders(orders);
    setItems(orders);
  }
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<OrderStatus | null>(null);
  const [, startTransition] = useTransition();
  const { ask, send, alert, Dialogs } = useOrderTransition();
  // So'rov ketayotgan kartalar: kartani xira qilamiz va ikkinchi marta ko'chirishga yo'l qo'ymaymiz
  const [pending, setPending] = useState<Set<string>>(() => new Set());

  // Kartani chetga olib borganda ustunlar qatori o'zi surilib turishi —
  // Bitrix24'dagi kabi, ko'rinmayotgan ustunga (masalan "Bekor qilindi")
  // qo'lda scroll qilmasdan yetib borish uchun.
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollDirRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const AUTO_SCROLL_EDGE = 90;
  const AUTO_SCROLL_SPEED = 14;

  function stopAutoScroll() {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    scrollDirRef.current = 0;
  }

  function startAutoScroll() {
    if (rafRef.current != null) return;
    const step = () => {
      const el = scrollRef.current;
      if (el && scrollDirRef.current !== 0) {
        el.scrollLeft += scrollDirRef.current;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }

  function handleContainerDragOver(e: DragEvent<HTMLDivElement>) {
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX;
    if (x - rect.left < AUTO_SCROLL_EDGE) {
      scrollDirRef.current = -AUTO_SCROLL_SPEED;
      startAutoScroll();
    } else if (rect.right - x < AUTO_SCROLL_EDGE) {
      scrollDirRef.current = AUTO_SCROLL_SPEED;
      startAutoScroll();
    } else {
      scrollDirRef.current = 0;
    }
  }

  // Qayerda tugashidan qat'i nazar (bekor qilinsa, ruxsatsiz joyga
  // tashlansa ham) — surilish albatta to'xtasin.
  useEffect(() => {
    window.addEventListener("dragend", stopAutoScroll);
    return () => {
      window.removeEventListener("dragend", stopAutoScroll);
      stopAutoScroll();
    };
  }, []);

  // Bitrix24'dagi kabi — chap/o'ng chetda strelka tugmalari, sichqonchani
  // ustiga olib borib turilsa qator o'zi suriladi (sudrab yurmasa ham).
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  function updateScrollEdges() {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }

  useEffect(() => {
    updateScrollEdges();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateScrollEdges);
    window.addEventListener("resize", updateScrollEdges);
    return () => {
      el.removeEventListener("scroll", updateScrollEdges);
      window.removeEventListener("resize", updateScrollEdges);
    };
     
  }, [stages.length, items.length]);

  function hoverScroll(dir: -1 | 1) {
    scrollDirRef.current = dir * AUTO_SCROLL_SPEED;
    startAutoScroll();
  }

  const columns = stages.map((status) => ({
    status,
    // Tartib serverdan (Sozlamalar -> Saralash); hozir ko'chirilgan buyurtma
    // `items` boshiga qo'yiladi va ustun tepasida chiqadi.
    orders: items.filter((o) => o.status === status),
  }));

  async function move(id: string, targetStatus: OrderStatus) {
    const order = items.find((o) => o.id === id);
    if (!order || order.status === targetStatus) return;

    if (!canTransition(order.type, order.status, targetStatus)) {
      alert(
        `"${orderStatusLabel[order.status]}" holatidan "${orderStatusLabel[targetStatus]}" holatiga to'g'ridan-to'g'ri o'tib bo'lmaydi.`
      );
      return;
    }

    if (pending.has(id)) return;
    const answer = await ask(
      {
        id,
        orderNumber: order.orderNumber,
        status: order.status,
        type: order.type,
        paidAmount: order.paidAmount,
        currency: order.currency,
      },
      targetStatus
    );
    if (!answer) return;

    const prev = items;
    const now = new Date().toISOString();
    setItems((cur) => [
      { ...order, status: targetStatus, updatedAt: now },
      ...cur.filter((o) => o.id !== id),
    ]);

    setPending((p) => new Set(p).add(id));
    try {
      if (
        await send(id, targetStatus, answer.reason, {
          from: order.status,
          type: order.type,
          onUndone: () => {
            setItems((cur) => cur.map((o) => (o.id === id ? { ...o, status: order.status } : o)));
            startTransition(() => router.refresh());
          },
        })
      ) {
        startTransition(() => router.refresh());
      } else {
        // Rad etilsa - orqaga qaytaramiz
        setItems(prev);
      }
    } finally {
      setPending((p) => {
        const n = new Set(p);
        n.delete(id);
        return n;
      });
    }
  }

  function handleDrop(targetStatus: OrderStatus) {
    stopAutoScroll();
    setDragOverStatus(null);
    const id = draggingId;
    setDraggingId(null);
    if (id) void move(id, targetStatus);
  }

  /** Ustun sarlavhasidagi summa: valyuta bo'yicha alohida (so'm va $ qo'shilmaydi) */
  function columnTotals(list: KanbanOrder[]): string {
    const by: Partial<Record<Currency, number>> = {};
    for (const o of list) by[o.currency] = (by[o.currency] ?? 0) + o.total;
    const parts = Object.entries(by).map(([c, v]) => formatMoney(v!, c));
    return parts.length ? parts.join(" + ") : formatMoney(0, "UZS");
  }

  return (
    <div className="relative">
      {Dialogs}
      {canScrollLeft && (
        <button
          type="button"
          onMouseEnter={() => hoverScroll(-1)}
          onMouseLeave={stopAutoScroll}
          onClick={() => scrollRef.current?.scrollBy({ left: -240, behavior: "smooth" })}
          className="absolute left-1 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-xl bg-panel border border-border shadow-pop grid place-items-center text-ink-soft hover:text-ink hover:bg-panel-2 transition-colors"
          aria-label="Chapga surish"
        >
          <ChevronLeft size={18} />
        </button>
      )}
      {canScrollRight && (
        <button
          type="button"
          onMouseEnter={() => hoverScroll(1)}
          onMouseLeave={stopAutoScroll}
          onClick={() => scrollRef.current?.scrollBy({ left: 240, behavior: "smooth" })}
          className="absolute right-1 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-xl bg-panel border border-border shadow-pop grid place-items-center text-ink-soft hover:text-ink hover:bg-panel-2 transition-colors"
          aria-label="O'ngga surish"
        >
          <ChevronRight size={18} />
        </button>
      )}
      <div
        ref={scrollRef}
        onDragOver={handleContainerDragOver}
        className="overflow-x-auto pb-4"
      >
      {/* Ustunlar ekranga sig'sa - teng bo'lib to'ladi, sig'masa - yonga suriladi */}
      <div className="flex gap-3">
        {columns.map((col) => {
          const style = STAGE_STYLE[col.status];
          const StageIcon = style.icon;
          return (
            <div
              key={col.status}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverStatus(col.status);
              }}
              onDragLeave={() => setDragOverStatus((s) => (s === col.status ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                handleDrop(col.status);
              }}
              className={`flex-1 basis-0 min-w-[260px] max-w-[380px] flex flex-col rounded-2xl bg-panel border border-border overflow-hidden ${
                dragOverStatus === col.status ? "ring-2 ring-primary" : ""
              }`}
            >
              <div className={`${style.bg} border-l-[3px] border-b border-b-border px-4 py-3`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <StageIcon size={15} className="text-ink-soft shrink-0" />
                    <span className="font-bold text-[13px] text-ink truncate">
                      {orderStatusLabel[col.status]}
                    </span>
                  </div>
                  <span className="chip bg-slate-100 text-slate-700 shrink-0 tabular-nums">
                    {col.orders.length}
                  </span>
                </div>
                <p className="text-xs font-semibold mt-1 text-ink-soft tabular-nums">
                  {columnTotals(col.orders)}
                </p>
              </div>
              <div className="flex-1 space-y-2.5 p-3 bg-panel-2 max-h-[65vh] overflow-y-auto">
                {col.orders.map((o) => {
                  const debt = o.total - o.paidAmount;
                  const moves = allowedTransitions(o.type, o.status);
                  const busy = pending.has(o.id);
                  return (
                    <div
                      key={o.id}
                      draggable={!busy}
                      aria-busy={busy || undefined}
                      onDragStart={() => setDraggingId(o.id)}
                      onDragEnd={() => setDraggingId(null)}
                      className={`relative p-3 rounded-xl bg-panel border border-border hover:border-blue-300 focus-within:border-primary cursor-grab active:cursor-grabbing transition ${
                        draggingId === o.id || busy ? "opacity-40" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        {/* Haqiqiy havola: Ctrl/o'rta tugma yangi tabda ochadi; kartaning butun yuzasiga yoyilgan */}
                        <Link
                          href={`/buyurtmalar/${o.id}`}
                          draggable={false}
                          onClick={() => startNavProgress()}
                          className="text-[12px] font-bold text-primary hover:underline after:absolute after:inset-0 after:content-['']"
                        >
                          {o.orderNumber}
                        </Link>
                        {moves.length > 0 && (
                          <CardMenu
                            label="Bosqichni o'zgartirish"
                            className="relative z-10 -mt-2 -mr-2"
                            items={moves.map((to) => ({
                              key: to,
                              label:
                                o.status === "CANCELLED"
                                  ? `Qayta tiklash: ${orderStatusLabel[to]}`
                                  : to === "CANCELLED"
                                    ? "Buyurtmani bekor qilish"
                                    : orderStatusLabel[to],
                              icon: o.status === "CANCELLED" ? <RotateCcw size={13} aria-hidden /> : undefined,
                              danger: to === "CANCELLED",
                              separatorBefore: to === "CANCELLED",
                              onSelect: () => void move(o.id, to),
                            }))}
                          />
                        )}
                      </div>
                      {o.clientId ? (
                        <Link
                          href={`/mijozlar/${o.clientId}`}
                          onClick={(e) => e.stopPropagation()}
                          draggable={false}
                          className="relative z-10 block text-sm font-semibold mt-0.5 truncate hover:text-primary"
                        >
                          {o.clientName}
                        </Link>
                      ) : (
                        <p className="text-sm font-semibold mt-0.5 truncate">{o.clientName}</p>
                      )}
                      <div className="flex items-center justify-between mt-1.5">
                        <span className="text-xs text-ink-soft">{o.createdAtLabel}</span>
                        <span className="text-sm font-bold whitespace-nowrap tabular-nums">
                          {formatMoney(o.total, o.currency)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        <span className="chip bg-slate-100 text-slate-700">{orderTypeLabel[o.type]}</span>
                        {o.status !== "CANCELLED" && debt > 0.009 && (
                          <span className="chip bg-rose-50 text-rose-700 tabular-nums">
                            Qarz: {formatMoney(debt, o.currency)}
                          </span>
                        )}
                        {o.status !== "CANCELLED" && debt <= 0.009 && o.total > 0 && (
                          <span className="chip bg-emerald-50 text-emerald-700">To&apos;langan</span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {col.orders.length === 0 && (
                  <p className="text-xs text-ink-soft text-center py-3">Bo&apos;sh</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}
