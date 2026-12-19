import { CardsSkeleton, HeaderSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={0} />
      <CardsSkeleton cards={4} charts />
    </div>
  );
}
