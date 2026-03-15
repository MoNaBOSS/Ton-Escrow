import { useState, useEffect, useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Mail, RefreshCw } from "lucide-react";

interface EmailVerificationModalProps {
  open: boolean;
  email: string;
  onVerified: () => void;
}

export function EmailVerificationModal({
  open,
  email,
  onVerified,
}: EmailVerificationModalProps) {
  const [code, setCode] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [codeSent, setCodeSent] = useState(false);

  // Countdown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const sendCode = useCallback(async () => {
    setIsSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-email", {
        body: { action: "send_code" },
      });

      if (error) throw error;

      if (data?.already_verified) {
        onVerified();
        return;
      }

      if (data?.cooldown_seconds) {
        setCooldown(data.cooldown_seconds);
        toast.error(`Please wait ${Math.ceil(data.cooldown_seconds / 60)} minute(s) before resending.`);
        return;
      }

      if (data?.error) {
        if (data.cooldown_seconds) {
          setCooldown(data.cooldown_seconds);
        }
        toast.error(data.error);
        return;
      }

      setCooldown(300);
      setCodeSent(true);
      toast.success("Verification code sent to your email!");
    } catch (err) {
      console.error("Failed to send verification code:", err);
      toast.error("Failed to send verification code. Please try again.");
    } finally {
      setIsSending(false);
    }
  }, [onVerified]);

  // Send code on first open
  useEffect(() => {
    if (open && !codeSent) {
      sendCode();
    }
  }, [open, codeSent, sendCode]);

  const handleVerify = async () => {
    if (code.length !== 6) return;
    setIsVerifying(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-email", {
        body: { action: "verify_code", code: code.toUpperCase() },
      });

      if (error) throw error;

      if (data?.error) {
        toast.error(data.error);
        setCode("");
        return;
      }

      if (data?.verified) {
        toast.success("Email verified successfully!");
        onVerified();
      }
    } catch (err) {
      console.error("Failed to verify code:", err);
      toast.error("Verification failed. Please try again.");
      setCode("");
    } finally {
      setIsVerifying(false);
    }
  };

  const formatCooldown = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent
        className="sm:max-w-md"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-display">
            <Mail className="h-5 w-5 text-primary" />
            Verify Your Email
          </DialogTitle>
          <DialogDescription>
            Enter the 6-character code sent to{" "}
            <span className="font-medium text-foreground">{email}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          <div className="flex justify-center">
            <InputOTP
              maxLength={6}
              value={code}
              onChange={setCode}
              onComplete={handleVerify}
            >
              <InputOTPGroup>
                <InputOTPSlot index={0} />
                <InputOTPSlot index={1} />
                <InputOTPSlot index={2} />
                <InputOTPSlot index={3} />
                <InputOTPSlot index={4} />
                <InputOTPSlot index={5} />
              </InputOTPGroup>
            </InputOTP>
          </div>

          <Button
            className="w-full glow-effect"
            disabled={code.length !== 6 || isVerifying}
            onClick={handleVerify}
          >
            {isVerifying ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : null}
            Verify
          </Button>

          <div className="text-center">
            <p className="text-xs text-muted-foreground mb-2">
              Check your inbox and spam folder for the code.
            </p>
            <Button
              variant="ghost"
              size="sm"
              disabled={cooldown > 0 || isSending}
              onClick={sendCode}
              className="text-muted-foreground"
            >
              {isSending ? (
                <Loader2 className="h-3 w-3 animate-spin mr-1" />
              ) : (
                <RefreshCw className="h-3 w-3 mr-1" />
              )}
              {cooldown > 0
                ? `Resend in ${formatCooldown(cooldown)}`
                : "Resend code"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
