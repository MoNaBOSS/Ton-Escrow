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
import { AlertCircle, Clock } from "lucide-react";

interface CancelOfferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  isUndeployed: boolean;
  hasDepositedNfts: boolean;
}

export function CancelOfferDialog({
  open,
  onOpenChange,
  onConfirm,
  isUndeployed,
  hasDepositedNfts,
}: CancelOfferDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="glass-card max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-destructive" />
            Cancel Trade
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              {isUndeployed ? (
                <p className="text-sm text-muted-foreground">
                  This trade was never deployed on-chain, so no wallet signature is needed. It will simply be removed.
                </p>
              ) : hasDepositedNfts ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    This will mark the trade as cancelled so no one can accept it.
                  </p>
                  <div className="rounded-lg bg-accent/50 border border-accent p-3 flex items-start gap-2">
                    <Clock className="h-4 w-4 text-accent-foreground shrink-0 mt-0.5" />
                    <p className="text-xs text-muted-foreground">
                      NFTs deposited in the escrow contract are <strong>locked until the trade expires</strong>. 
                      Once expired, you can use <strong>"Claim NFTs"</strong> to recover them. 
                      No wallet transaction is needed to cancel.
                    </p>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This trade hasn't had NFTs deposited yet. It will be removed from the system. No wallet signature is needed.
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go Back</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            Cancel Trade
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
