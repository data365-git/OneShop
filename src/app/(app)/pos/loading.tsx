import { Bone } from "@/components/skeletons";

// Kassa: kategoriyalar | mahsulotlar | savat
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="grid grid-cols-1 lg:grid-cols-[200px_1fr_360px] gap-4 items-start">
      <span className="sr-only">Yuklanmoqda</span>
      <div className="panel p-2 flex lg:flex-col gap-1 overflow-hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <Bone key={i} className="h-10 w-28 lg:w-full rounded-xl shrink-0" />
        ))}
      </div>
      <div className="panel p-4 md:p-5 space-y-2">
        <div className="flex gap-2 mb-2">
          <Bone className="h-11 flex-1 rounded-xl" />
          <Bone className="h-11 w-44 rounded-xl hidden sm:block" />
        </div>
        {Array.from({ length: 8 }, (_, i) => (
          <Bone key={i} className="h-14 rounded-xl" />
        ))}
      </div>
      <div className="panel p-4 md:p-5 space-y-3">
        <Bone className="h-5 w-32" />
        <Bone className="h-11 rounded-xl" />
        <Bone className="h-24 rounded-xl" />
        <Bone className="h-10 rounded-xl" />
        <Bone className="h-20 rounded-xl" />
        <Bone className="h-11 rounded-xl" />
      </div>
    </div>
  );
}
