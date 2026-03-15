import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

let _cachedKey: { userId: string; key: string } | null = null;

export function useEscrowKey(userId: string | undefined) {
  const [escrowKey, setEscrowKey] = useState<string | null>(
    () => (_cachedKey && _cachedKey.userId === userId ? _cachedKey.key : null)
  );

  useEffect(() => {
    if (!userId) return;
    if (_cachedKey?.userId === userId) {
      setEscrowKey(_cachedKey.key);
      return;
    }

    const fetch = async () => {
      const { data } = await supabase
        .from("profiles")
        .select("escrow_key")
        .eq("user_id", userId)
        .maybeSingle();

      if (data?.escrow_key) {
        _cachedKey = { userId, key: data.escrow_key };
        setEscrowKey(data.escrow_key);
      }
    };
    fetch();
  }, [userId]);

  return escrowKey;
}
