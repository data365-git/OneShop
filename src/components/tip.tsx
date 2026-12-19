import HelpTip from "@/components/help-tip";
import { HELP_TIPS, type HelpTipKey } from "@/lib/help-tips";

/** Tayyor matnli "!" belgisi: `<Tip k="tannarx" />` */
export default function Tip({ k, side, className }: { k: HelpTipKey; side?: "bottom" | "top"; className?: string }) {
  return (
    <HelpTip side={side} className={className}>
      {HELP_TIPS[k]}
    </HelpTip>
  );
}
