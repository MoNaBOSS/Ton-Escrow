import { useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { WalletData } from "@/components/wallets/types";

// Module-level cache shared across pages — survives component unmounts
let _cache: { userId: string; wallets: WalletData[] } | null = null;

export function useUserWallets(userId: string | undefined) {
  const [wallets, setWalletsRaw] = useState<WalletData[]>(() =>
    _cache && _cache.userId === userId ? _cache.wallets : []
  );
  const [isLoading, setIsLoading] = useState(
    () => !_cache || _cache.userId !== userId
  );

  const setWallets = useCallback(
    (updater: WalletData[] | ((prev: WalletData[]) => WalletData[])) => {
      setWalletsRaw((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (userId) _cache = { userId, wallets: next };
        return next;
      });
    },
    [userId]
  );

  const fetchWallets = useCallback(async (): Promise<WalletData[]> => {
    if (!userId) return [];
    const hasCached = _cache?.userId === userId && _cache.wallets.length > 0;
    if (!hasCached) setIsLoading(true);

    const { data } = await supabase
      .from("wallets")
      .select("*")
      .eq("user_id", userId)
      .order("display_order", { ascending: true });

    const list = (data || []) as WalletData[];
    _cache = { userId, wallets: list };
    setWalletsRaw(list);
    setIsLoading(false);
    return list;
  }, [userId]);

  return { wallets, isLoading, setWallets, fetchWallets };
}
