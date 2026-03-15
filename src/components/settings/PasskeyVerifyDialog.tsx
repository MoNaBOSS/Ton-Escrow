import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";

interface PasskeyVerifyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onVerify: (passkey: string) => Promise<boolean>;
  title?: string;
  description?: string;
}

export function PasskeyVerifyDialog({
  open,
  onOpenChange,
  onVerify,
  title = "Enter Pass-Key",
  description = "Please enter your pass-key to confirm this action.",
}: PasskeyVerifyDialogProps) {
  const [passkey, setPasskey] = useState("");
  const [showPasskey, setShowPasskey] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState("");

  // CRITICAL: Always clear sensitive fields when dialog opens or closes
  useEffect(() => {
    setPasskey("");
    setError("");
    setShowPasskey(false);
  }, [open]);

  const handleVerify = async () => {
    if (!passkey) {
      setError("Please enter your pass-key");
      return;
    }
    setError("");
    setIsVerifying(true);
    const success = await onVerify(passkey);
    setIsVerifying(false);
    if (!success) {
      setError("Incorrect pass-key");
      setPasskey("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-2">
            <Label htmlFor="verify-passkey">Pass-Key</Label>
            <div className="relative">
              <Input
                id="verify-passkey"
                type={showPasskey ? "text" : "password"}
                value={passkey}
                onChange={(e) => {
                  setPasskey(e.target.value);
                  setError("");
                }}
                onKeyDown={(e) => e.key === "Enter" && handleVerify()}
                placeholder="Enter your pass-key"
                className="bg-input pr-10"
                autoComplete="new-password"
                autoCorrect="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                autoFocus
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                onClick={() => setShowPasskey(!showPasskey)}
              >
                {showPasskey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleVerify} disabled={isVerifying}>
            {isVerifying ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Lock className="h-4 w-4 mr-2" />
            )}
            Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
