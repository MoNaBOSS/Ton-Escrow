import { Button } from "@/components/ui/button";
import { Crown } from "lucide-react";

interface GracePeriodOverlayProps {
  gracePeriodEndsAt: string | null;
  onRenew?: () => void;
}

export function GracePeriodOverlay({ gracePeriodEndsAt, onRenew }: GracePeriodOverlayProps) {
  const daysLeft = gracePeriodEndsAt
    ? Math.max(0, Math.ceil((new Date(gracePeriodEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : 0;

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl overflow-hidden pointer-events-auto">
      {/* Semi-transparent backdrop — actual content blur is applied on the content elements */}
      <div className="absolute inset-0 bg-background/50" />
      {/* CTA content — horizontal compact layout */}
      <div className="relative z-20 flex items-center gap-2 px-3 py-1.5 max-w-[90%]">
        <Crown className="h-4 w-4 flex-shrink-0 text-primary" />
        <p className="text-xs font-semibold whitespace-nowrap">Pro Expired</p>
        <span className="text-[10px] text-muted-foreground whitespace-nowrap hidden sm:inline">
          {daysLeft > 0
            ? `${daysLeft}d left`
            : "Renew now"}
        </span>
        <Button
          size="sm"
          className="h-6 text-[11px] px-3 flex-shrink-0 ml-1"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            onRenew?.();
          }}
        >
          Renew Pro
        </Button>
      </div>
    </div>
  );
}
