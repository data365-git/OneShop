// Web-kuryer (HAYDOVCHI roli): faqat o'ziga biriktirilgan yetkazishlar -
// mijoz, telefon, manzil va xarita havolasi. Summa, to'lov, foyda va
// buyurtma tarkibi chiqmaydi (select'da yo'q: API javobiga ham tushmaydi).

import { prisma } from "@/lib/prisma";
import { orderStatusLabel } from "@/lib/labels";

export interface DeliveryRow {
  id: string;
  orderNumber: string;
  statusLabel: string;
  done: boolean;
  clientName: string;
  phone: string | null;
  address: string | null;
  mapUrl: string | null;
  expectedAt: string | null;
  note: string | null;
}

const ACTIVE = ["READY", "YETKAZILMOQDA"] as const;
const DONE = ["DELIVERED", "YAKUNLANDI"] as const;
const DONE_DAYS = 3;

/** Xarita havolasi: mijoz lokatsiyasi (lat/lng) bo'lsa - nuqta, bo'lmasa manzil bo'yicha qidiruv */
export function mapLink(lat: number | null | undefined, lng: number | null | undefined, address: string | null | undefined): string | null {
  if (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps?q=${lat},${lng}`;
  }
  const a = address?.trim();
  return a ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}` : null;
}

export async function listCourierDeliveries(userId: string, now = new Date()): Promise<DeliveryRow[]> {
  const since = new Date(now.getTime() - DONE_DAYS * 24 * 60 * 60 * 1000);
  const orders = await prisma.order.findMany({
    where: {
      assignedEmployee: { is: { employee: { is: { userId } } } },
      OR: [{ status: { in: [...ACTIVE] } }, { status: { in: [...DONE] }, updatedAt: { gte: since } }],
    },
    orderBy: [{ expectedDeliveryDate: "asc" }, { createdAt: "desc" }],
    take: 100,
    select: {
      id: true,
      orderNumber: true,
      status: true,
      deliveryAddress: true,
      expectedDeliveryDate: true,
      note: true,
      receiverName: true,
      receiverPhone: true,
      clientNameSnapshot: true,
      clientPhoneSnapshot: true,
      client: { select: { name: true, phone: true, address: true, locationLat: true, locationLng: true } },
    },
  });
  return orders
    .map((o) => {
      const address = o.deliveryAddress?.trim() || o.client?.address?.trim() || null;
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        statusLabel: orderStatusLabel[o.status],
        done: (DONE as readonly string[]).includes(o.status),
        clientName: o.receiverName?.trim() || o.client?.name || o.clientNameSnapshot || "Mijoz",
        phone: o.receiverPhone?.trim() || o.client?.phone || o.clientPhoneSnapshot || null,
        address,
        mapUrl: mapLink(o.client?.locationLat, o.client?.locationLng, address),
        expectedAt: o.expectedDeliveryDate?.toISOString() ?? null,
        note: o.note?.trim() || null,
      };
    })
    .sort((a, b) => Number(a.done) - Number(b.done));
}
