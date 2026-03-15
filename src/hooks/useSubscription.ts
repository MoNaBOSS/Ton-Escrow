import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { SubscriptionTier } from "@/lib/ton/serviceFee";

interface SubscriptionState {
  tier: SubscriptionTier;
  expiresAt: string | null;
  isLoading: boolean;
  /** True when Pro expired but within the 3-day grace window */
  isInGracePeriod: boolean;
  /** ISO string of when the grace period ends (3 days after expiration) */
  gracePeriodEndsAt: string | null;
  /** True when Pro expires within 24 hours (renewal reminder) */
  isRenewalDue: boolean;
  /** True when user has lifetime zero service fees (10 Pro referrals) */
  lifetimeZeroFees: boolean;
  /** True when user has lifetime Pro (25 Pro referrals) */
  lifetimePro: boolean;
  /** Remaining service fee credit in TON */
  serviceFeeCreditTon: number;
  /** True when user is on a referral trial Pro (no confirmed payments) */
  isTrial: boolean;
  /** True when user has cancelled their Pro subscription (won't auto-renew) */
  isCancelled: boolean;
}

const DEFAULT_STATE: SubscriptionState = {
  tier: "free",
  expiresAt: null,
  isLoading: false,
  isInGracePeriod: false,
  gracePeriodEndsAt: null,
  isRenewalDue: false,
  lifetimeZeroFees: false,
  lifetimePro: false,
  serviceFeeCreditTon: 0,
  isTrial: false,
  isCancelled: false,
};

const MAX_FREE_LINKED = 1;
const MAX_FREE_TRACKED = 1;
const MAX_FREE_TELEGRAM = 1;
const GRACE_PERIOD_DAYS = 3;

/**
 * When Pro expires AND the grace period is over, trim extra wallets/tracked/telegram accounts
 * back to free-tier limits. Keeps oldest by connected_at for wallets
 * and primary for telegram.
 */
async function cleanupAfterExpiration(userId: string) {
  try {
    // 1. Trim linked wallets to MAX_FREE_LINKED — always keep the primary wallet
    const { data: linkedWallets } = await supabase
      .from("wallets")
      .select("id, connected_at, is_primary")
      .eq("user_id", userId)
      .eq("connection_type", "linked")
      .order("is_primary", { ascending: false })
      .order("connected_at", { ascending: true });

    if (linkedWallets && linkedWallets.length > MAX_FREE_LINKED) {
      const nonPrimary = linkedWallets.filter((w) => !w.is_primary);
      const keepCount = MAX_FREE_LINKED - (linkedWallets.some((w) => w.is_primary) ? 1 : 0);
      const idsToRemove = nonPrimary.slice(keepCount).map((w) => w.id);
      if (idsToRemove.length > 0) {
        await supabase.from("wallets").delete().in("id", idsToRemove);
      }
    }

    // 2. Trim tracked wallets to MAX_FREE_TRACKED (keep oldest)
    const { data: trackedWallets } = await supabase
      .from("wallets")
      .select("id, connected_at")
      .eq("user_id", userId)
      .eq("connection_type", "tracked")
      .order("connected_at", { ascending: true });

    if (trackedWallets && trackedWallets.length > MAX_FREE_TRACKED) {
      const idsToRemove = trackedWallets.slice(MAX_FREE_TRACKED).map((w) => w.id);
      await supabase.from("wallets").delete().in("id", idsToRemove);
    }

    // 3. Trim telegram accounts — always keep the primary account
    const { data: telegramAccounts } = await supabase
      .from("telegram_accounts")
      .select("id, is_primary, linked_at")
      .eq("user_id", userId)
      .order("is_primary", { ascending: false })
      .order("linked_at", { ascending: true });

    if (telegramAccounts && telegramAccounts.length > MAX_FREE_TELEGRAM) {
      const nonPrimary = telegramAccounts.filter((a) => !a.is_primary);
      const keepCount = MAX_FREE_TELEGRAM - (telegramAccounts.some((a) => a.is_primary) ? 1 : 0);
      const idsToRemove = nonPrimary.slice(keepCount).map((a) => a.id);
      if (idsToRemove.length > 0) {
        await supabase.from("telegram_accounts").delete().in("id", idsToRemove);
      }
    }

    // 4. Disable pass-key (Pro-only feature)
    await supabase
      .from("user_security_settings")
      .update({ passkey_enabled: false })
      .eq("user_id", userId);

    // 5. Update profile tier to free
    await supabase
      .from("profiles")
      .update({ subscription_tier: "free" })
      .eq("user_id", userId);

    console.log("Pro expiration cleanup completed for user:", userId);
  } catch (error) {
    console.error("Error during Pro expiration cleanup:", error);
  }
}

// Module-level cache for subscription state
let _subCache: { userId: string; state: SubscriptionState } | null = null;

export function useSubscription() {
  const { user } = useAuth();
  const cleanupRanRef = useRef(false);
  const cachedForUser = !!user?.id && _subCache?.userId === user.id;
  // Always perform one fresh fetch per mount/user to avoid stale tier flashes.
  const hasFetchedRef = useRef(false);
  const lastUserIdRef = useRef<string | null>(null);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [state, setState] = useState<SubscriptionState>(() =>
    cachedForUser
      ? { ..._subCache!.state, isLoading: true }
      : { ...DEFAULT_STATE, isLoading: true }
  );

  // Sync to module cache for cross-navigation persistence
  useEffect(() => {
    if (user && !state.isLoading) {
      _subCache = { userId: user.id, state };
    }
  }, [user, state]);

  const refetch = useCallback(() => {
    setRefreshCounter((c) => c + 1);
  }, []);

  useEffect(() => {
    if (!user) {
      setState(DEFAULT_STATE);
      cleanupRanRef.current = false;
      return;
    }

    const fetchSubscription = async () => {
      setState((prev) => ({ ...prev, isLoading: true }));

      // Skip duplicate fetches for the same user unless explicitly refreshed
      const isNewUser = lastUserIdRef.current !== user.id;
      if (hasFetchedRef.current && !isNewUser && refreshCounter === 0) return;
      hasFetchedRef.current = true;
      lastUserIdRef.current = user.id;
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("subscription_tier, subscription_expires_at, lifetime_zero_fees, lifetime_pro, service_fee_credit_ton, subscription_cancelled")
          .eq("user_id", user.id)
          .single();

        if (error) {
          console.error("Error fetching subscription:", error);
          setState(DEFAULT_STATE);
          return;
        }

        const tier = data.subscription_tier as SubscriptionTier;
        const expiresAt = data.subscription_expires_at;
        const lifetimeZeroFees = !!(data as any).lifetime_zero_fees;
        const lifetimePro = !!(data as any).lifetime_pro;
        const serviceFeeCreditTon = Number((data as any).service_fee_credit_ton || 0);
        const isCancelled = !!(data as any).subscription_cancelled;

        // Check if user has any confirmed subscription payments (to distinguish trial from paid)
        let isTrial = false;
        if (tier === "pro" && !lifetimePro) {
          const { count } = await supabase
            .from("subscription_payments")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("status", "confirmed");

          isTrial = (count ?? 0) === 0;
        }

        // Lifetime Pro overrides everything
        if (lifetimePro) {
          setState({
            ...DEFAULT_STATE,
            tier: "pro",
            isLoading: false,
            lifetimeZeroFees,
            lifetimePro,
            serviceFeeCreditTon,
            isTrial: false,
          });
          return;
        }

        // Check grace period for expired Pro subscriptions
        if (expiresAt) {
          const expiryDate = new Date(expiresAt);
          const now = new Date();

          if (expiryDate < now) {
            // Calculate grace period end (3 days after expiration)
            const graceEnd = new Date(expiryDate);
            graceEnd.setDate(graceEnd.getDate() + GRACE_PERIOD_DAYS);
            const gracePeriodEndsAt = graceEnd.toISOString();

            if (now < graceEnd) {
              // Within grace period — treat as free but flag grace period
              setState({
                ...DEFAULT_STATE,
                expiresAt,
                isLoading: false,
                isInGracePeriod: true,
                gracePeriodEndsAt,
                lifetimeZeroFees,
                lifetimePro,
                serviceFeeCreditTon,
              });
              return;
            }

            // Grace period over — run cleanup once
            setState({
              ...DEFAULT_STATE,
              expiresAt,
              isLoading: false,
              lifetimeZeroFees,
              lifetimePro,
              serviceFeeCreditTon,
            });

            if (!cleanupRanRef.current) {
              cleanupRanRef.current = true;
              await cleanupAfterExpiration(user.id);
            }
            return;
          }
        }

        // Active Pro or free user with no expiration history
        // Check if renewal is due (Pro expires within 24h) — but not if cancelled
        const isRenewalDue =
          tier === "pro" && expiresAt && !isCancelled
            ? new Date(expiresAt).getTime() - Date.now() < 24 * 60 * 60 * 1000
            : false;

        setState({
          ...DEFAULT_STATE,
          tier: tier === "pro" ? "pro" : "free",
          expiresAt,
          isLoading: false,
          isRenewalDue,
          lifetimeZeroFees,
          lifetimePro,
          serviceFeeCreditTon,
          isTrial,
          isCancelled,
        });
      } catch (error) {
        console.error("Error fetching subscription:", error);
        setState(DEFAULT_STATE);
      }
    };

    fetchSubscription();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, refreshCounter]);

  return { ...state, refetch };
}
