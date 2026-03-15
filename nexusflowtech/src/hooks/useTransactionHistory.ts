import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export interface TransactionRecord {
  id: string;
  user_id: string;
  wallet_id: string | null;
  telegram_account_id: string | null;
  transaction_type: string;
  amount_ton: number | null;
  nft_count: number | null;
  gas_fee_ton: number;
  service_fee_ton: number;
  from_address: string;
  to_address: string;
  transaction_boc: string | null;
  status: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface TransactionSummary {
  totalTonTransfers: number;
  totalNftTransfers: number;
  totalTonSent: number;
  totalNftsSent: number;
  totalGasFees: number;
  totalServiceFees: number;
}

export function useTransactionHistory() {
  const { user } = useAuth();
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const hasFetched = useRef(false);

  const fetchTransactions = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from("transaction_history")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching transaction history:", error);
      } else {
        setTransactions((data || []) as unknown as TransactionRecord[]);
      }
    } catch (err) {
      console.error("Failed to fetch transaction history:", err);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (hasFetched.current) return;
    hasFetched.current = true;
    fetchTransactions();
  }, [fetchTransactions]);

  const summary = useMemo((): TransactionSummary => {
    const tonTransfers = transactions.filter((t) => t.transaction_type === "ton_transfer");
    const nftTransfers = transactions.filter((t) => t.transaction_type === "nft_transfer");

    return {
      totalTonTransfers: tonTransfers.length,
      totalNftTransfers: nftTransfers.length,
      totalTonSent: tonTransfers.reduce((sum, t) => sum + (t.amount_ton || 0), 0),
      totalNftsSent: nftTransfers.reduce((sum, t) => sum + (t.nft_count || 0), 0),
      totalGasFees: transactions.reduce((sum, t) => sum + t.gas_fee_ton, 0),
      totalServiceFees: transactions.reduce((sum, t) => sum + t.service_fee_ton, 0),
    };
  }, [transactions]);

  // Group by wallet
  const byWallet = useMemo(() => {
    const map = new Map<string, TransactionRecord[]>();
    transactions.forEach((t) => {
      if (t.wallet_id) {
        const existing = map.get(t.wallet_id) || [];
        existing.push(t);
        map.set(t.wallet_id, existing);
      }
    });
    return map;
  }, [transactions]);

  // Group by telegram account
  const byTelegram = useMemo(() => {
    const map = new Map<string, TransactionRecord[]>();
    transactions.forEach((t) => {
      if (t.telegram_account_id) {
        const existing = map.get(t.telegram_account_id) || [];
        existing.push(t);
        map.set(t.telegram_account_id, existing);
      }
    });
    return map;
  }, [transactions]);

  return {
    transactions,
    isLoading,
    summary,
    byWallet,
    byTelegram,
    fetchTransactions,
  };
}
