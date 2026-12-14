import { PageSkeleton } from "@/components/skeletons";

// Umumiy yuklanish holati: o'z loading.tsx'i bo'lmagan bo'limlar uchun.
// Menyu va yuqori panel joyida qoladi, faqat sahifa mazmuni skelet bo'ladi.
export default function Loading() {
  return <PageSkeleton />;
}
