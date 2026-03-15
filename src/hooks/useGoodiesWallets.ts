import { useState, useCallback } from "react";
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

export function useGoodiesWallets() {
  const [wallets, setWallets] = useState<GoodiesWallet[]>(() => _goodiesCache ?? []);
  const [isLoading, setIsLoading] = useState(() => !_goodiesHasLoaded);
  const [hasLoaded, setHasLoaded] = useState(() => _goodiesHasLoaded);
  const [fetchError, setFetchError] = useState(false);

  const walletsNeedingOauth = wallets.filter((w) => w.error === "oauth_required");

  const startOauth = useCallback(async (telegramAccountId?: string): Promise<string | null> => {
    const { data, error } = await supabase.functions.invoke("goodies-oauth", {
      body: { action: "start_oauth", ...(telegramAccountId ? { telegramAccountId } : {}) },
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

      const interval = setInterval(() => {
        if (popup.closed) {
          clearInterval(interval);
          setTimeout(() => fireCompletion(), 500);
        }
      }, 500);
    },
    [startOauth]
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
