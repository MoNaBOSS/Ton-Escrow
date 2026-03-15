import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Globe, ArrowRight } from "lucide-react";

interface TmaGoodiesLimitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TmaGoodiesLimitDialog({ open, onOpenChange }: TmaGoodiesLimitDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="glass-card border-border">
        <AlertDialogHeader>
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <Globe className="h-6 w-6 text-primary" />
          </div>
          <AlertDialogTitle className="font-display text-center">
            Browser Required
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center space-y-3">
            <p>
              Due to Telegram app limitations, linking additional Goodies accounts is only possible through the browser.
            </p>
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-left text-sm space-y-2">
              <p className="font-medium text-foreground">To link another account:</p>
              <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
                <li className="flex items-start gap-1">
                  <span className="shrink-0">1.</span>
                  <span>Open NexusFlow in your browser and log in</span>
                </li>
                <li className="flex items-start gap-1">
                  <span className="shrink-0">2.</span>
                  <span>In Telegram, switch to the account where your other Goodies account is registered</span>
                </li>
                <li className="flex items-start gap-1">
                  <span className="shrink-0">3.</span>
                  <span>Link the Goodies account from the browser</span>
                </li>
              </ol>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction className="w-full">
            Got it
            <ArrowRight className="h-4 w-4 ml-2" />
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
