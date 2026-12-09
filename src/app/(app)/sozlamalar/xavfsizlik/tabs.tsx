import SectionTabs from "@/components/section-tabs";

export const SECURITY_TABS = [
  { label: "Sozlamalar", href: "/sozlamalar/xavfsizlik" },
  { label: "Qurilmalar", href: "/sozlamalar/xavfsizlik/qurilmalar" },
  { label: "Jurnal", href: "/sozlamalar/xavfsizlik/jurnal" },
];

export default function SecurityTabs() {
  return <SectionTabs tabs={SECURITY_TABS} />;
}
