import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import { buildPaymentWhere } from "@/lib/finance";

// Moliya bo'limining hamma sahifasida: kursi kiritilmagan operatsiyalar ogohlantirishi
// (dollar hisobiga kirmaydi). Bosilganda aynan shu operatsiyalar ro'yxatiga olib boradi.
export default async function MoliyaLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  let noRate = 0;
  let first: { id: string } | null = null;
  if (hasPermission(session, "finance.read")) {
    const where = buildPaymentWhere({ norate: "1" });
    [noRate, first] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findFirst({ where, select: { id: true } }),
    ]);
  }
  return (
    <>
      {noRate > 0 && (
        <div className="mb-4" role="region" aria-label="Kurs ogohlantirishi">
          <div className="alert-strip">
            <span className="shrink-0"><AlertTriangle size={16} /></span>
            <p className="flex-1 min-w-[200px]">
              <span className="font-bold">{noRate} ta operatsiyada kurs kiritilmagan</span>
              <span className="opacity-80"> - Ular dollar hisobiga kirmaydi - qatorni bosib, kursini yozing</span>
            </p>
            <Link
              href={noRate === 1 && first ? `/moliya/tranzaksiyalar?norate=1&open=${first.id}` : "/moliya/tranzaksiyalar?norate=1"}
              className="text-xs font-bold underline underline-offset-2 whitespace-nowrap"
            >
              {noRate === 1 ? "Operatsiyani ochish" : "Shu operatsiyalarni ko'rsatish"}
            </Link>
          </div>
        </div>
      )}
      {children}
    </>
  );
}
