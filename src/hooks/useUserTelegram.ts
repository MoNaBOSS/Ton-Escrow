import { useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface TelegramAccountData {
  id: string;
  telegram_id: string;
  telegram_username: string | null;
  telegram_first_name: string | null;
  telegram_photo_url?: string | null;
  is_primary: boolean;
  display_order: number;
}

// Module-level cache shared across pages
let _cache: { userId: string; accounts: TelegramAccountData[] } | null = null;

export function useUserTelegram(userId: string | undefined) {
  const [accounts, setAccountsRaw] = useState<TelegramAccountData[]>(() =>
    _cache && _cache.userId === userId ? _cache.accounts : []
  );
  const [isLoading, setIsLoading] = useState(
    () => !_cache || _cache.userId !== userId
  );

  const setAccounts = useCallback(
    (updater: TelegramAccountData[] | ((prev: TelegramAccountData[]) => TelegramAccountData[])) => {
      setAccountsRaw((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (userId) _cache = { userId, accounts: next };
        return next;
      });
    },
    [userId]
  );

  const fetchAccounts = useCallback(async (): Promise<TelegramAccountData[]> => {
    if (!userId) return [];
    const hasCached = _cache?.userId === userId && _cache.accounts.length > 0;
    if (!hasCached) setIsLoading(true);

    const { data } = await supabase
      .from("telegram_accounts")
      .select("id, telegram_id, telegram_username, telegram_first_name, telegram_photo_url, is_primary, display_order")
      .eq("user_id", userId)
      .order("display_order", { ascending: true });

    const list = (data || []) as TelegramAccountData[];
    _cache = { userId, accounts: list };
    setAccountsRaw(list);
    setIsLoading(false);
    return list;
  }, [userId]);

  return { accounts, isLoading, setAccounts, fetchAccounts };
}
