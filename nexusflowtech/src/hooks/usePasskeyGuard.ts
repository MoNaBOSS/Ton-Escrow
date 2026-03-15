import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

interface PasskeyGuardState {
  /** Whether pass-key protection is enabled and a hash exists */
  isProtected: boolean;
  /** Whether the dialog is currently open */
  isDialogOpen: boolean;
  /** Open the verification dialog; calls onSuccess after correct entry */
  requestAccess: (onSuccess: () => void) => void;
  /** Close the dialog */
  closeDialog: () => void;
  /** Handler to pass to PasskeyVerifyDialog's onVerify */
  handleVerify: (enteredPasskey: string) => Promise<boolean>;
}

export function usePasskeyGuard(): PasskeyGuardState {
  const { user } = useAuth();
  const [isProtected, setIsProtected] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const onSuccessRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!user?.id) return;

    const fetchStatus = async () => {
      // Use edge function to check status — never fetch the hash to client
      const { data, error } = await supabase.functions.invoke("passkey-api", {
        body: { action: "check_status" },
      });

      if (error) {
        console.error("[usePasskeyGuard] Failed to check status:", error);
        setIsProtected(false);
        return;
      }

      setIsProtected(!!data?.isProtected);
    };

    fetchStatus();
  }, [user?.id]);

  const requestAccess = useCallback(
    (onSuccess: () => void) => {
      if (!isProtected) {
        // No pass-key set — proceed immediately
        onSuccess();
        return;
      }
      onSuccessRef.current = onSuccess;
      setIsDialogOpen(true);
    },
    [isProtected],
  );

  const closeDialog = useCallback(() => {
    setIsDialogOpen(false);
    onSuccessRef.current = null;
  }, []);

  const handleVerify = useCallback(
    async (enteredPasskey: string): Promise<boolean> => {
      // Verify server-side via edge function — no hash comparison in client
      const { data, error } = await supabase.functions.invoke("passkey-api", {
        body: { action: "verify_passkey", passkey: enteredPasskey },
      });

      if (error) {
        console.error("[usePasskeyGuard] Verification error:", error);
        return false;
      }

      if (data?.verified) {
        setIsDialogOpen(false);
        onSuccessRef.current?.();
        onSuccessRef.current = null;
        return true;
      }

      return false;
    },
    [],
  );

  return {
    isProtected,
    isDialogOpen,
    requestAccess,
    closeDialog,
    handleVerify,
  };
}
