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
  Pencil,
  EyeOff,
  Settings2,
  Check,
  X,
  Palette,
} from "lucide-react";
import type { OrderStatus, OrderType, Currency } from "@prisma/client";
import { orderStatusLabel, orderTypeLabel } from "@/lib/labels";
import { allowedTransitions, canTransition, suggestPrepare } from "@/lib/state-machine";
import { formatMoney } from "@/lib/utils";
import { ORDER_STAGE_COLOR_STYLE, stageColor } from "@/lib/order-stage-palette";
import { toast } from "@/components/toast";
import { useOrderTransition } from "./transition-ui";
import CardMenu from "./card-menu";
import StageEditModal, { type EditableStage } from "./stage-edit-modal";

// Har bir holatning ikonkasi; rang va nom - Sozlamalar -> Buyurtma bosqichlari.
const STAGE_ICON: Record<OrderStatus, LucideIcon> = {
  YANGI_SOROV: ClipboardList,
  MASLAHAT_BERILDI: MessageCircle,
  NARX_KELISHILDI: Tag,
  BUYURTMA_OLINDI: ShoppingCart,
  YETKAZILMOQDA: Truck,
  YAKUNLANDI: CheckCircle2,
  PROPOSAL: FileText,
  NEW: Sparkles,
  PROCESSING: Loader,
  READY: PackageCheck,
  DELIVERED: CheckCheck,
  CANCELLED: XCircle,
};

export interface KanbanColumn {
  id: string;
  status: OrderStatus;
  name: string;
  color: string;
  isSystem: boolean;
  description?: string | null;
}

export interface KanbanOrder {
  id: string;
  orderNumber: string;
  type: OrderType;
  status: OrderStatus;
  /** Kanban ustuni; null - holatning tizim ustuni */
  stageId: string | null;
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
  columns,
  systemIds,
  statusNames,
  hiddenColumns,
  canManageStages,
}: {
  orders: KanbanOrder[];
  // Server "Turi" filteriga qarab tegishli ustunlarni (sozlamadagi tartib va
  // nomlar bilan, yashirilganlarsiz) hisoblab beradi.
  columns: KanbanColumn[];
  /** Holat -> tizim ustuni id'si (stageId null bo'lgan buyurtmalar shu ustunga tushadi) */
  systemIds: Partial<Record<OrderStatus, string>>;
  /** Holat -> tizim ustuni nomi (menyu va xabarlarda) */
  statusNames: Partial<Record<OrderStatus, string>>;
  hiddenColumns: number;
  canManageStages: boolean;
}) {
  const nameOf = (st: OrderStatus) => statusNames[st] ?? orderStatusLabel[st];
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [stageBusy, setStageBusy] = useState(false);
  const [editStage, setEditStage] = useState<EditableStage | null>(null);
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
  const [dragOverId, setDragOverId] = useState<string | null>(null);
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
     
  }, [columns.length, items.length]);

  function hoverScroll(dir: -1 | 1) {
    scrollDirRef.current = dir * AUTO_SCROLL_SPEED;
    startAutoScroll();
  }

  // Buyurtma ustuni: stageId ko'rinadigan ustun bo'lsa - o'sha; aks holda
  // (null yoki yashirilgan/arxivdagi ustun) - holatining tizim ustuni.
  const visibleIds = new Set(columns.map((c) => c.id));
  function columnIdOf(o: KanbanOrder): string | undefined {
    if (o.stageId && visibleIds.has(o.stageId)) return o.stageId;
    return systemIds[o.status];
  }
  const boardColumns = columns.map((col) => ({
    col,
    // Tartib serverdan (Sozlamalar -> Saralash); hozir ko'chirilgan buyurtma
    // `items` boshiga qo'yiladi va ustun tepasida chiqadi.
    orders: items.filter((o) => columnIdOf(o) === col.id),
  }));

  // OS-162: yashirin bosqichlardagi (eski CRM/Taklif) buyurtmalar doskada chiqmaydi - sonini aytamiz
  const unseen = items.filter((o) => {
    const id = columnIdOf(o);
    return !id || !visibleIds.has(id);
  }).length;

  async function renameColumn(col: KanbanColumn) {
    const name = renameVal.trim();
    if (!name || name === col.name) return setRenamingId(null);
    setStageBusy(true);
    try {
      const res = await fetch(`/api/order-stages/${col.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) return void toast.error(d?.error?.message ?? "Nomni o'zgartirib bo'lmadi");
      setRenamingId(null);
      startTransition(() => router.refresh());
    } catch {
      toast.error("Server bilan ulanib bo'lmadi");
    } finally {
      setStageBusy(false);
    }
  }

  async function hideColumn(col: KanbanColumn) {
    setStageBusy(true);
    try {
      const res = await fetch(`/api/order-stages/${col.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden: true }),
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) return void toast.error(d?.error?.message ?? "Yashirib bo'lmadi");
      toast.success(`"${col.name}" ustuni yashirildi. Qaytarish: Sozlamalar - Buyurtma bosqichlari`);
      startTransition(() => router.refresh());
    } catch {
      toast.error("Server bilan ulanib bo'lmadi");
    } finally {
      setStageBusy(false);
    }
  }

  async function move(id: string, target: KanbanColumn) {
    const order = items.find((o) => o.id === id);
    if (!order) return;
    const targetStatus = target.status;
    const targetStageId = target.isSystem ? null : target.id;
    if (pending.has(id)) return;

    // Holat o'zgarmaydi - faqat ustun almashadi (ombor/bildirishnoma ta'siri yo'q)
    if (order.status === targetStatus) {
      if (columnIdOf(order) === target.id) return;
      const prev = items;
      const now = new Date().toISOString();
      setItems((cur) => [{ ...order, stageId: targetStageId, updatedAt: now }, ...cur.filter((o) => o.id !== id)]);
      setPending((p) => new Set(p).add(id));
      try {
        const res = await fetch(`/api/orders/${id}/stage`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stageId: targetStageId }),
        });
        const d = await res.json().catch(() => null);
        if (!d?.ok) {
          setItems(prev);
          alert(d?.error?.message ?? "Ustunni o'zgartirib bo'lmadi");
        } else {
          startTransition(() => router.refresh());
        }
      } catch {
        setItems(prev);
        alert("Server bilan ulanib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.");
      } finally {
        setPending((p) => {
          const n = new Set(p);
          n.delete(id);
          return n;
        });
      }
      return;
    }

    if (!canTransition(order.type, order.status, targetStatus)) {
      alert(
        `"${nameOf(order.status)}" holatidan "${nameOf(targetStatus)}" holatiga to'g'ridan-to'g'ri o'tib bo'lmaydi.`
      );
      return;
    }

    const answer = await ask(
      {
        id,
        orderNumber: order.orderNumber,
        status: order.status,
        type: order.type,
        paidAmount: order.paidAmount,
        currency: order.currency,
        total: order.total,
      },
      targetStatus
    );
    if (!answer) return;

    const prev = items;
    const now = new Date().toISOString();
    setItems((cur) => [
      { ...order, status: targetStatus, stageId: targetStageId, updatedAt: now },
      ...cur.filter((o) => o.id !== id),
    ]);

    setPending((p) => new Set(p).add(id));
    try {
      if (
        await send(
          id,
          targetStatus,
          answer.reason,
          {
            from: order.status,
            fromStageId: order.stageId,
            type: order.type,
            onUndone: () => {
              setItems((cur) => cur.map((o) => (o.id === id ? { ...o, status: order.status, stageId: order.stageId } : o)));
              startTransition(() => router.refresh());
            },
          },
          targetStageId,
          answer.acknowledgeDebt
        )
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

  function handleDrop(target: KanbanColumn) {
    stopAutoScroll();
    setDragOverId(null);
    const id = draggingId;
    setDraggingId(null);
    if (id) void move(id, target);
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
      <StageEditModal
        stage={editStage}
        onClose={() => setEditStage(null)}
        onSaved={() => {
          setEditStage(null);
          startTransition(() => router.refresh());
        }}
      />
      {unseen > 0 && (
        <p className="mb-2 text-xs text-ink-soft">
          {unseen} ta buyurtma yashirin bosqichlarda (eski so&apos;rov/taklif). Ularni{" "}
          <Link href="/buyurtmalar?view=table" className="font-semibold text-primary hover:underline">
            Jadval
          </Link>{" "}
          ko&apos;rinishida ko&apos;rasiz.
        </p>
      )}
      {hiddenColumns > 0 && (
        <p className="mb-2 text-xs text-ink-soft">
          {hiddenColumns} ta ustun yashirilgan.{" "}
          {canManageStages && (
            <Link href="/sozlamalar#buyurtma-bosqichlari" className="font-semibold text-primary hover:underline">
              Sozlamalar - Buyurtma bosqichlari
            </Link>
          )}
        </p>
      )}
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
        {boardColumns.map(({ col, orders: colOrders }) => {
          const colorStyle = ORDER_STAGE_COLOR_STYLE[stageColor(col.color)];
          const StageIcon = STAGE_ICON[col.status];
          return (
            <div
              key={col.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverId(col.id);
              }}
              onDragLeave={() => setDragOverId((s) => (s === col.id ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                handleDrop(col);
              }}
              className={`flex-1 basis-0 min-w-[260px] max-w-[380px] flex flex-col rounded-2xl bg-panel border border-border overflow-hidden ${
                dragOverId === col.id ? "ring-2 ring-primary" : ""
              }`}
            >
              <div
                className={`${colorStyle.top} ${colorStyle.tint} border-t-4 border-b border-b-border px-4 py-3`}
                title={col.description || undefined}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <StageIcon size={15} className="text-ink-soft shrink-0" />
                    {renamingId === col.id ? (
                      <form
                        className="flex items-center gap-1 min-w-0 flex-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void renameColumn(col);
                        }}
                      >
                        <input
                          autoFocus
                          value={renameVal}
                          maxLength={60}
                          onChange={(e) => setRenameVal(e.target.value)}
                          onKeyDown={(e) => e.key === "Escape" && setRenamingId(null)}
                          aria-label="Ustun nomi"
                          className="min-w-0 flex-1 h-7 px-2 rounded-lg border border-border bg-panel text-[13px] font-bold"
                        />
                        <button type="submit" disabled={stageBusy} aria-label="Saqlash" className="size-7 grid place-items-center rounded-lg hover:bg-panel-2 text-primary">
                          <Check size={14} aria-hidden />
                        </button>
                        <button type="button" onClick={() => setRenamingId(null)} aria-label="Bekor qilish" className="size-7 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft">
                          <X size={14} aria-hidden />
                        </button>
                      </form>
                    ) : (
                      <span className="font-bold text-[13px] text-ink truncate">{col.name}</span>
                    )}
                  </div>
                  <span className="chip bg-panel text-ink border border-border shrink-0 tabular-nums">
                    {colOrders.length}
                  </span>
                  {canManageStages && renamingId !== col.id && (
                    <CardMenu
                      label={`${col.name}: ustun amallari`}
                      className="shrink-0"
                      items={[
                        {
                          key: "rename",
                          label: "Nomini o'zgartirish",
                          icon: <Pencil size={13} aria-hidden />,
                          onSelect: () => {
                            setRenameVal(col.name);
                            setRenamingId(col.id);
                          },
                        },
                        {
                          key: "edit",
                          label: "Rang, tavsif, o'chirish",
                          icon: <Palette size={13} aria-hidden />,
                          onSelect: () =>
                            setEditStage({ id: col.id, name: col.name, color: col.color, description: col.description ?? null, isSystem: col.isSystem }),
                        },
                        {
                          key: "hide",
                          label: "Yashirish",
                          icon: <EyeOff size={13} aria-hidden />,
                          onSelect: () => void hideColumn(col),
                        },
                        {
                          key: "settings",
                          label: "Barcha bosqichlar",
                          icon: <Settings2 size={13} aria-hidden />,
                          separatorBefore: true,
                          onSelect: () => router.push("/sozlamalar#buyurtma-bosqichlari"),
                        },
                      ]}
                    />
                  )}
                </div>
                {col.description && <p className="text-[11px] mt-0.5 text-ink-soft line-clamp-2">{col.description}</p>}
                <p className="text-xs font-semibold mt-1 text-ink-soft tabular-nums">
                  {columnTotals(colOrders)}
                </p>
              </div>
              <div className="flex-1 space-y-2.5 p-3 bg-panel-2 max-h-[65vh] overflow-y-auto">
                {colOrders.map((o) => {
                  const debt = o.total - o.paidAmount;
                  const moves = allowedTransitions(o.type, o.status);
                  const busy = pending.has(o.id);
                  // OS-209: to'langan, lekin tayyorlashga o'tmagan - taklif tugmasi (avto-o'tish yo'q)
                  const prepareTo = suggestPrepare(o.type, o.status, { total: o.total, paid: o.paidAmount });
                  const prepareCol = prepareTo
                    ? (columns.find((c) => c.status === prepareTo && c.isSystem) ?? columns.find((c) => c.status === prepareTo))
                    : undefined;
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
                            items={[
                              // Shu holatning boshqa ustunlari (holat o'zgarmaydi)
                              ...columns
                                .filter((c) => c.status === o.status && c.id !== columnIdOf(o))
                                .map((c) => ({ key: `col-${c.id}`, label: c.name, onSelect: () => void move(o.id, c) })),
                              ...moves.flatMap((to) => {
                                const cols = columns.filter((c) => c.status === to);
                                const sysId = systemIds[to];
                                // Ustunlar yashirilgan bo'lsa ham o'tish mumkin - tizim ustuniga
                                const targets: KanbanColumn[] = cols.length
                                  ? cols
                                  : [{ id: sysId ?? to, status: to, name: nameOf(to), color: "slate", isSystem: true }];
                                return targets.map((c) => ({
                                  key: `${to}-${c.id}`,
                                  label:
                                    o.status === "CANCELLED"
                                      ? `Qayta tiklash: ${c.name}`
                                      : to === "CANCELLED"
                                        ? "Buyurtmani bekor qilish"
                                        : c.name,
                                  icon: o.status === "CANCELLED" ? <RotateCcw size={13} aria-hidden /> : undefined,
                                  danger: to === "CANCELLED",
                                  separatorBefore: to === "CANCELLED",
                                  onSelect: () => void move(o.id, c),
                                }));
                              }),
                            ]}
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
                      {prepareTo && (
                        <button
                          type="button"
                          disabled={busy}
                          draggable={false}
                          onClick={() =>
                            void move(
                              o.id,
                              prepareCol ?? { id: systemIds[prepareTo] ?? prepareTo, status: prepareTo, name: nameOf(prepareTo), color: "slate", isSystem: true }
                            )
                          }
                          className="relative z-10 mt-2 w-full btn-primary h-8 text-[12px] justify-center"
                          title="Buyurtma to'liq to'langan - tayyorlashga o'tkazish mumkin"
                        >
                          <PackageCheck size={13} aria-hidden /> Tayyorlashga o&apos;tkazish
                        </button>
                      )}
                    </div>
                  );
                })}
                {colOrders.length === 0 && (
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
