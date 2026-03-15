import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Crown, AlertTriangle } from "lucide-react";

interface CancelSubscriptionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  expiresAt: string | null;
  onConfirm: () => void;
  isLoading: boolean;
}

export function CancelSubscriptionDialog({
  open,
  onOpenChange,
  expiresAt,
  onConfirm,
  isLoading,
}: CancelSubscriptionDialogProps) {
  const expiryFormatted = expiresAt
    ? new Date(expiresAt).toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "N/A";

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="glass-card border-border">
        <AlertDialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-destructive/10 flex items-center justify-center">
              <AlertTriangle className="h-5 w-5 text-destructive" />
            </div>
            <AlertDialogTitle className="font-display text-lg">
              Cancel Pro Subscription?
            </AlertDialogTitle>
          </div>
          <AlertDialogDescription asChild>
            <div className="space-y-4">
              <p>
                Your Pro subscription will remain active until{" "}
                <span className="text-foreground font-semibold">{expiryFormatted}</span>.
                After that, you'll lose access to:
              </p>
              <ul className="space-y-2 text-sm">
                {[
                  "Unlimited wallet connections",
                  "Unlimited tracked wallets",
                  "Batch NFT transfers",
                  "Unlimited Telegram accounts",
                  "Batch Goodies actions queue",
                  "NFT portfolio value calculation",
                  "Pass-key security protection",
                  "Reduced service fees",
                  "Advanced analytics",
                ].map((feature) => (
                  <li key={feature} className="flex items-center gap-2">
                    <Crown className="h-3.5 w-3.5 text-destructive shrink-0" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted-foreground">
                Excess wallets and Telegram accounts beyond free-tier limits will be removed after expiration.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isLoading}>Keep Pro</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
            disabled={isLoading}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {isLoading ? "Cancelling..." : "Yes, Cancel Subscription"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
