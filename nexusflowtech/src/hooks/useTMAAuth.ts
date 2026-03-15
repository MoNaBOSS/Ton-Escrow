import { useState, useEffect, useCallback } from "react";
import { useTMA } from "@/hooks/useTMA";
import { supabase } from "@/integrations/supabase/client";

type TMAAuthStatus = "idle" | "authenticating" | "authenticated" | "failed" | "not_tma";

/**
 * Handles automatic authentication inside Telegram Mini App.
 * Validates initData server-side and sets the Supabase session via magic link.
 */
export function useTMAAuth() {
  const { isTMA, isReady } = useTMA();
  const [status, setStatus] = useState<TMAAuthStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  const authenticate = useCallback(async () => {
    // Always read directly from the SDK — it's loaded synchronously via script tag
    const initDataToUse = window.Telegram?.WebApp?.initData;

    if (!initDataToUse) {
      setStatus("failed");
      setError("No initData available");
      return;
    }

    setStatus("authenticating");
    setError(null);

    try {
      const { data, error: fnError } = await supabase.functions.invoke("tma-auth", {
        body: { init_data: initDataToUse },
      });

      if (fnError) {
        throw new Error(fnError.message || "Auth function failed");
      }

      if (!data?.success || !data?.redirect_url) {
        throw new Error(data?.error || "Authentication failed");
      }

      const url = new URL(data.redirect_url);
      const tokenHash = url.searchParams.get("token_hash") || url.hash?.match(/token_hash=([^&]+)/)?.[1];
      const type = url.searchParams.get("type") || url.hash?.match(/type=([^&]+)/)?.[1];

      if (tokenHash && type) {
        const { error: verifyError } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: type as "magiclink",
        });

        if (verifyError) {
          throw verifyError;
        }

        setStatus("authenticated");
      } else {
        window.location.href = data.redirect_url;
      }
    } catch (err) {
      console.error("[TMA Auth] Failed:", err);
      setStatus("failed");
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  }, []);

  // Auto-authenticate when TMA is detected
  useEffect(() => {
    if (!isReady) return;

    if (!isTMA) {
      setStatus("not_tma");
      return;
    }

    if (!window.Telegram?.WebApp?.initData) {
      setStatus("failed");
      setError("No Telegram data available");
      return;
    }

    // Check if already logged in
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setStatus("authenticated");
      } else {
        authenticate();
      }
    });
  }, [isReady, isTMA, authenticate]);

  return { status, error, authenticate, isTMA };
}
