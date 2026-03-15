import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export interface ReferredUser {
  id: string;
  displayName: string;
  joinedAt: string;
  purchasedPro: boolean;
  proPurchaseAt: string | null;
}

export interface ReferralProfile {
  referralCodeUsed: string | null;
  serviceFeeCreditTon: number;
  lifetimeZeroFees: boolean;
  lifetimePro: boolean;
  firstProDiscountUsed: boolean;
  hasTeddieUltimate: boolean;
}

export interface ReferralData {
  code: string | null;
  codeCreatedAt: string | null;
  referredUsers: ReferredUser[];
  totalReferrals: number;
  proReferralCount: number;
  rewards: Array<{
    id: string;
    reward_type: string;
    amount: number;
    created_at: string;
  }>;
  profile: ReferralProfile;
  completedTasks: string[];
  taskEligibility: Record<string, boolean>;
}

export function useReferral() {
  const { user } = useAuth();
  const [data, setData] = useState<ReferralData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    setError(null);

    try {
      const { data: result, error: fnError } = await supabase.functions.invoke(
        "referral-api",
        { body: { action: "get_referral_data" } }
      );

      if (fnError) throw fnError;
      setData(result as ReferralData);
    } catch (err) {
      console.error("Failed to fetch referral data:", err);
      setError("Failed to load referral data");
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const setCode = useCallback(
    async (code: string) => {
      const { data: result, error: fnError } = await supabase.functions.invoke(
        "referral-api",
        { body: { action: "set_code", code } }
      );

      if (fnError) throw fnError;
      if (result?.error) throw new Error(result.error);
      await fetchData();
      return result;
    },
    [fetchData]
  );

  const validateCode = useCallback(async (code: string) => {
    const { data: result, error: fnError } = await supabase.functions.invoke(
      "referral-api",
      { body: { action: "validate_code", code } }
    );

    if (fnError) throw fnError;
    return result as { valid: boolean; code: string | null };
  }, []);

  const applyCode = useCallback(
    async (code: string) => {
      const { data: result, error: fnError } = await supabase.functions.invoke(
        "referral-api",
        { body: { action: "apply_code", code } }
      );

      if (fnError) throw fnError;
      if (result?.error) throw new Error(result.error);
      await fetchData();
      return result;
    },
    [fetchData]
  );

  const completeTask = useCallback(
    async (taskType: string) => {
      const { data: result, error: fnError } = await supabase.functions.invoke(
        "referral-api",
        { body: { action: "complete_task", task_type: taskType } }
      );

      if (fnError) throw fnError;
      if (result?.error) throw new Error(result.error);
      await fetchData();
      return result;
    },
    [fetchData]
  );

  return {
    data,
    isLoading,
    error,
    refetch: fetchData,
    setCode,
    validateCode,
    applyCode,
    completeTask,
  };
}
