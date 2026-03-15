import { useState, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

export interface GoodiesWallet {
  telegramAccountId: string;
  telegramId: string;
  telegramUsername: string | null;
  telegramFirstName: string | null;
  address: string | null;
  rawAddress: string | null;
  balance: number;
  error: string | null;
}

// Module-level cache — survives component unmounts during navigation
// Also persisted to localStorage to survive full page refreshes
const GOODIES_STORAGE_KEY = "goodies_wallets_cache";

function loadFromStorage(): GoodiesWallet[] | null {
  try {
    const raw = localStorage.getItem(GOODIES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Expire after 10 minutes to avoid very stale data
    if (parsed.ts && Date.now() - parsed.ts < 10 * 60 * 1000) {
      return parsed.wallets as GoodiesWallet[];
    }
    return null;
  } catch {
    return null;
  }
}

function saveToStorage(wallets: GoodiesWallet[]) {
  try {
    localStorage.setItem(GOODIES_STORAGE_KEY, JSON.stringify({ wallets, ts: Date.now() }));
  } catch { /* quota exceeded — ignore */ }
}

let _goodiesCache: GoodiesWallet[] | null = loadFromStorage();
let _goodiesHasLoaded = _goodiesCache !== null;
let _lastResumeRefreshAt = 0;

export function useGoodiesWallets() {
  const [wallets, setWallets] = useState<GoodiesWallet[]>(() => _goodiesCache ?? []);
  const [isLoading, setIsLoading] = useState(() => !_goodiesHasLoaded);
  const [hasLoaded, setHasLoaded] = useState(() => _goodiesHasLoaded);
  const [fetchError, setFetchError] = useState(false);

  const walletsNeedingOauth = wallets.filter((w) => w.error === "oauth_required");

  const startOauth = useCallback(async (telegramAccountId?: string): Promise<string | null> => {
    const isTMA = !!(window.Telegram?.WebApp?.initData);
    const { data, error } = await supabase.functions.invoke("goodies-oauth", {
      body: { action: "start_oauth", ...(telegramAccountId ? { telegramAccountId } : {}), ...(isTMA ? { isTMA: true } : {}) },
    });
    if (error || data?.error) {
      const msg = data?.error || (error instanceof Error ? error.message : String(error));
      console.error("Start OAuth error:", msg);
      toast({ variant: "destructive", title: "Connection failed", description: msg || "Failed to start account linking. Please try again." });
      return null;
    }
    return data?.url as string | null;
  }, []);

  const openOauthPopup = useCallback(
    async (telegramAccountId?: string, onComplete?: () => void) => {
      const url = await startOauth(telegramAccountId);
      if (!url) return;

      // In Telegram Mini App, open natively within Telegram
      const isTMA = !!(window.Telegram?.WebApp?.initData);
      if (isTMA) {
        const wa = window.Telegram?.WebApp as any;
        try {
          if (url.includes("t.me/")) {
            wa?.openTelegramLink?.(url);
          } else {
            wa?.openLink?.(url);
          }
        } catch {
          window.open(url, "_blank");
        }

        // Poll backend every 3s to detect when OAuth completes
        let completionFired = false;

        // Snapshot current state to detect OAuth resolution robustly
        const pendingIds = new Set(
          wallets.filter((w) => w.error === "oauth_required").map((w) => w.telegramAccountId)
        );
        const initialOauthRequiredCount = wallets.filter((w) => w.error === "oauth_required").length;
        const initialConnectedCount = wallets.filter((w) => w.error !== "oauth_required").length;

        const hasResolvedOauth = (fresh: GoodiesWallet[]) => {
          if (telegramAccountId) {
            const target = fresh.find((w) => w.telegramAccountId === telegramAccountId);
            if (target && target.error !== "oauth_required") return true;
          }

          if (
            pendingIds.size > 0 &&
            fresh.some((w) => pendingIds.has(w.telegramAccountId) && w.error !== "oauth_required")
          ) {
            return true;
          }

          const freshOauthRequiredCount = fresh.filter((w) => w.error === "oauth_required").length;
          if (freshOauthRequiredCount < initialOauthRequiredCount) return true;

          const freshConnectedCount = fresh.filter((w) => w.error !== "oauth_required").length;
          return freshConnectedCount > initialConnectedCount;
        };

        const doPoll = async () => {
          if (completionFired) return;
          try {
            const { data, error } = await supabase.functions.invoke("goodies-api", {
              body: { action: "fetch_wallets" },
            });
            if (error || !data?.wallets) return;
            const fresh = data.wallets as GoodiesWallet[];
            if (hasResolvedOauth(fresh)) {
              _goodiesCache = fresh;
              saveToStorage(fresh);
              void fireCompletion();
            }
          } catch { /* ignore polling errors */ }
        };

        const resumePoll = () => {
          if (completionFired) return;
          void doPoll();
        };

        const visibilityHandler = () => {
          if (document.visibilityState === "visible") {
            resumePoll();
          }
        };
        const focusHandler = () => resumePoll();
        const pageShowHandler = () => resumePoll();

        const fireCompletion = async () => {
          if (completionFired) return;
          completionFired = true;
          if (pollInterval) clearInterval(pollInterval);
          if (safetyTimeout) clearTimeout(safetyTimeout);
          document.removeEventListener("visibilitychange", visibilityHandler);
          window.removeEventListener("focus", focusHandler);
          window.removeEventListener("pageshow", pageShowHandler);
          wa?.offEvent?.("viewportChanged", focusHandler);
          wa?.offEvent?.("activated", focusHandler);
          _goodiesCache = null;
          localStorage.removeItem(GOODIES_STORAGE_KEY);
          // Fetch fresh data before notifying caller
          try {
            await fetchGoodiesWallets();
          } catch { /* ignore — caller will refetch too */ }

          await Promise.resolve(onComplete?.());
        };

        const pollInterval = setInterval(doPoll, 3000);

        // Trigger immediate checks when the app returns to foreground
        document.addEventListener("visibilitychange", visibilityHandler);
        window.addEventListener("focus", focusHandler);
        window.addEventListener("pageshow", pageShowHandler);
        wa?.onEvent?.("viewportChanged", focusHandler);
        wa?.onEvent?.("activated", focusHandler);

        // Safety timeout: stop polling after 5 minutes
        const safetyTimeout = setTimeout(() => {
          if (!completionFired) {
            clearInterval(pollInterval);
            document.removeEventListener("visibilitychange", visibilityHandler);
            window.removeEventListener("focus", focusHandler);
            window.removeEventListener("pageshow", pageShowHandler);
            wa?.offEvent?.("viewportChanged", focusHandler);
            wa?.offEvent?.("activated", focusHandler);
          }
        }, 5 * 60 * 1000);

        return;
      }

      // Standard browser: detect Telegram deep links and open directly
      const isTelegramLink = url.includes("t.me/");

      let completionFired = false;
      const fireCompletion = () => {
        if (completionFired) return;
        completionFired = true;
        window.removeEventListener("message", messageHandler);
        window.removeEventListener("storage", storageHandler);
        _goodiesCache = null;
        localStorage.removeItem(GOODIES_STORAGE_KEY);
        onComplete?.();
      };

      const messageHandler = (e: MessageEvent) => {
        if (e.data?.type === "goodies_oauth_complete") {
          fireCompletion();
        }
      };

      const storageHandler = (e: StorageEvent) => {
        if (e.key === "goodies_oauth_complete" && e.newValue) {
          fireCompletion();
        }
      };

      window.addEventListener("message", messageHandler);
      window.addEventListener("storage", storageHandler);

      if (isTelegramLink) {
        // Open Telegram directly — triggers OS universal links on mobile,
        // Telegram Desktop or Telegram Web on desktop
        window.open(url, "_blank");

        // No popup to track closure — use safety timeout like TMA mode
        setTimeout(() => {
          window.removeEventListener("message", messageHandler);
          window.removeEventListener("storage", storageHandler);
        }, 5 * 60 * 1000);
      } else {
        // Fallback: sized popup for non-Telegram URLs
        const w = 600;
        const h = 700;
        const left = (screen.width - w) / 2;
        const top = (screen.height - h) / 2;
        const popup = window.open(
          url,
          "goodies_oauth",
          `width=${w},height=${h},left=${left},top=${top},toolbar=no,menubar=no`
        );

        if (!popup) {
          console.error("Popup blocked");
          toast({ variant: "destructive", title: "Popup blocked", description: "Please allow popups for this site and try again." });
          return;
        }

        const interval = setInterval(() => {
          if (popup.closed) {
            clearInterval(interval);
            setTimeout(() => fireCompletion(), 500);
          }
        }, 500);
      }
    },
    [startOauth, wallets]
  );

  const fetchGoodiesWallets = useCallback(async (): Promise<GoodiesWallet[]> => {
    // Only show loading spinner if we have NO cached data at all
    const hasCachedData = _goodiesCache && _goodiesCache.length > 0;
    if (!hasCachedData) setIsLoading(true);
    setFetchError(false);
    try {
      const { data, error } = await supabase.functions.invoke("goodies-api", {
        body: { action: "fetch_wallets" },
      });

      if (error) {
        console.error("Goodies API error:", error);
        // Only show error state if we had no prior data (otherwise keep stale data visible)
        if (!_goodiesCache || _goodiesCache.length === 0) {
          setFetchError(true);
        }
        return _goodiesCache ?? [];
      }

      const result = data?.wallets || [];
      _goodiesCache = result;
      saveToStorage(result);
      setWallets(result);
      setFetchError(false);
      return result;
    } catch (err) {
      console.error("Failed to fetch goodies wallets:", err);
      if (!_goodiesCache || _goodiesCache.length === 0) {
        setFetchError(true);
      }
      return _goodiesCache ?? [];
    } finally {
      setIsLoading(false);
      setHasLoaded(true);
      _goodiesHasLoaded = true;
    }
  }, []);

  // Ensure the list refreshes when returning from external browser/Telegram context
  useEffect(() => {
    const refreshOnResume = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - _lastResumeRefreshAt < 2500) return;
      _lastResumeRefreshAt = now;
      void fetchGoodiesWallets();
    };

    document.addEventListener("visibilitychange", refreshOnResume);
    window.addEventListener("focus", refreshOnResume);
    window.addEventListener("pageshow", refreshOnResume);

    return () => {
      document.removeEventListener("visibilitychange", refreshOnResume);
      window.removeEventListener("focus", refreshOnResume);
      window.removeEventListener("pageshow", refreshOnResume);
    };
  }, [fetchGoodiesWallets]);

  return {
    wallets,
    isLoading,
    hasLoaded,
    fetchError,
    walletsNeedingOauth,
    fetchGoodiesWallets,
    openOauthPopup,
  };
}
