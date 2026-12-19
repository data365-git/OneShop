import { HeaderSkeleton, PanelSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div>
      <HeaderSkeleton actions={0} />
      <PanelSkeleton rows={8} />
    </div>
  );
}
