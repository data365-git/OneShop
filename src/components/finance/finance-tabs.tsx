import SectionTabs from "@/components/section-tabs";

// Moliya bo'limining tablari - hamma moliya sahifalarida bir xil
export default function FinanceTabs({ trashCount }: { trashCount?: number }) {
  return (
    <SectionTabs
      tabs={[
        { label: "Tranzaksiyalar", href: "/moliya/tranzaksiyalar" },
        { label: trashCount ? `Korzina (${trashCount})` : "Korzina", href: "/moliya/korzina" },
        { label: "Hisoblar", href: "/moliya/hisoblar" },
        { label: "Kategoriyalar", href: "/moliya/kategoriyalar" },
        { label: "Bo'limlar", href: "/moliya/bolimlar" },
        { label: "Takroriy to'lovlar", href: "/moliya/takroriy" },
        { label: "Byudjet", href: "/moliya/byudjet" },
        { label: "Prognoz", href: "/moliya/prognoz" },
        { label: "Qarzdorliklar", href: "/moliya/qarzdorliklar" },
      ]}
    />
  );
}
