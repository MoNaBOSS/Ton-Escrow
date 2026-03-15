import { useState, useCallback, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { WalletData, NFTData, WalletBalance, CachedAsset } from "@/components/wallets/types";
import { toBounceableAddress } from "@/lib/ton/address";
import { toTonApiAccount } from "@/lib/ton/tonApiAddress";
import { useAdminSettings } from "@/hooks/useAdminSettings";

/** Bounceable form of the Teddie Ultimate on-chain collection address */
const TEDDIE_ULTIMATE_COLLECTION_ADDRESS = toBounceableAddress("EQA-6lNbJCoOt4s3fKL7lhQCX2IndvCDY5BnrOIbqOJl5VSo");

const TON_API_KEY = import.meta.env.VITE_TONAPI_KEY;

/** Resolve TonAPI base URL from the admin network_mode setting */
function getTonApiBase(networkMode: string): string {
  return networkMode === "mainnet"
    ? "https://tonapi.io/v2"
    : "https://testnet.tonapi.io/v2";
}

// Delay between API calls to avoid rate limiting
const API_CALL_DELAY_MS = 500;

// Max retries for rate-limited requests
const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 2000;

interface TonApiNFT {
  address: string;
  metadata?: {
    name?: string;
    image?: string;
  };
  previews?: Array<{
    resolution: string;
    url: string;
  }>;
  collection?: {
    name?: string;
    address?: string;
  };
  trust?: string;
}

interface TonPrice {
  usd: number;
  lastUpdated: number;
}

interface TonApiBalance {
  balance: string;
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Bulk-fetch account info (interfaces + status) for up to 100 NFT addresses */
async function fetchNftAccountInfoBulk(
  nftAddresses: string[],
  tonApiBase: string
): Promise<Map<string, { interfaces: string[]; status: string }>> {
  const result = new Map<string, { interfaces: string[]; status: string }>();
  if (nftAddresses.length === 0) return result;

  try {
    const headers: HeadersInit = { "Content-Type": "application/json" };
    if (TON_API_KEY) headers["Authorization"] = `Bearer ${TON_API_KEY}`;

    const response = await fetch(`${tonApiBase}/accounts/_bulk`, {
      method: "POST",
      headers,
      body: JSON.stringify({ account_ids: nftAddresses }),
    });

    if (!response.ok) {
      console.warn(`Bulk account info fetch failed: ${response.status}`);
      return result;
    }

    const data = await response.json();
    const accounts: Array<{
      address: string;
      interfaces?: string[];
      status?: string;
    }> = data.accounts || [];

    for (const acc of accounts) {
      result.set(acc.address, {
        interfaces: acc.interfaces || [],
        status: acc.status || "active",
      });
    }
  } catch (error) {
    console.error("Error fetching bulk account info:", error);
  }
  return result;
}

function getHeaders(includeAuth = true): HeadersInit {
  const headers: HeadersInit = {};
  if (includeAuth && TON_API_KEY) {
    headers["Authorization"] = `Bearer ${TON_API_KEY}`;
  }
  return headers;
}

async function fetchWithRetry(url: string, retries = MAX_RETRIES, includeAuth = true): Promise<Response> {
  const headers = getHeaders(includeAuth);
  for (let attempt = 0; attempt <= retries; attempt++) {
    const response = await fetch(url, { headers });
    if (response.status === 429 && attempt < retries) {
      console.log(`Rate limited on ${url}, retrying in ${RETRY_DELAY_MS * (attempt + 1)}ms...`);
      await delay(RETRY_DELAY_MS * (attempt + 1));
      continue;
    }
    return response;
  }
  // Should never reach here, but just in case
  return fetch(url, { headers: getHeaders(includeAuth) });
}

async function fetchTonApi(url: string, retries = MAX_RETRIES): Promise<Response> {
  const authedResponse = await fetchWithRetry(url, retries, true);

  if (authedResponse.status === 401 && TON_API_KEY) {
    const errorText = await authedResponse
      .clone()
      .text()
      .catch(() => "");

    if (errorText.toLowerCase().includes("illegal base32 data")) {
      console.warn("TonAPI rejected API key format, retrying request without Authorization header");
      return fetchWithRetry(url, retries, false);
    }
  }

  return authedResponse;
}
// Module-level cache — persists wallet asset data across page navigations
const _assetsCacheByUser: Record<string, {
  walletBalances: Map<string, WalletBalance>;
  nfts: NFTData[];
  tonPrice: TonPrice | null;
  hasCachedData: boolean;
  lastSyncTimestamp: number;
  networkMode: string;
}> = {};

function _getAssetsCache(uid: string) {
  if (!_assetsCacheByUser[uid]) {
    _assetsCacheByUser[uid] = {
      walletBalances: new Map(),
      nfts: [],
      tonPrice: null,
      hasCachedData: false,
      lastSyncTimestamp: 0,
      networkMode: "",
    };
  }
  return _assetsCacheByUser[uid];
}

export function useWalletAssets(userId: string | undefined, networkModeOverride?: string) {
  const { settings } = useAdminSettings();
  const networkMode = networkModeOverride || settings.network_mode || "testnet";
  const tonApiBase = getTonApiBase(networkMode);

  const cache = userId ? _getAssetsCache(userId) : null;

  // Invalidate cache when network mode changes
  if (cache && cache.networkMode && cache.networkMode !== networkMode) {
    cache.walletBalances = new Map();
    cache.nfts = [];
    cache.tonPrice = null;
    cache.hasCachedData = false;
    cache.lastSyncTimestamp = 0;
    cache.networkMode = networkMode;
  }
  if (cache && !cache.networkMode) {
    cache.networkMode = networkMode;
  }

  const [isLoading, setIsLoading] = useState(false);
  const [walletBalances, setWalletBalances] = useState<Map<string, WalletBalance>>(
    () => cache?.walletBalances ?? new Map()
  );
  const [nfts, setNfts] = useState<NFTData[]>(() => cache?.nfts ?? []);
  const [tonPrice, setTonPrice] = useState<TonPrice | null>(() => cache?.tonPrice ?? null);
  const [hasCachedData, setHasCachedData] = useState(() => cache?.hasCachedData ?? false);
  const loadedFromCache = useRef(cache?.hasCachedData ?? false);
  const syncInProgress = useRef(false);
  const syncAbortRef = useRef(0);
  const prevNetworkModeRef = useRef(networkMode);
  const walletBalancesRef = useRef(walletBalances);
  walletBalancesRef.current = walletBalances;

  // Reset React state immediately when network mode changes so stale assets don't flash
  useEffect(() => {
    if (prevNetworkModeRef.current !== networkMode) {
      prevNetworkModeRef.current = networkMode;
      setWalletBalances(new Map());
      setNfts([]);
      setHasCachedData(false);
      loadedFromCache.current = false;
      syncInProgress.current = false;
    }
  }, [networkMode]);

  // Fetch TON price on mount and every 5 minutes
  useEffect(() => {
    const fetchTonPrice = async () => {
      try {
        const response = await fetchTonApi(`${tonApiBase}/rates?tokens=ton&currencies=usd`);
        if (response.ok) {
          const data = await response.json();
          const price = data.rates?.TON?.prices?.USD;
          if (price) {
            setTonPrice({ usd: price, lastUpdated: Date.now() });
          }
        }
      } catch (error) {
        console.error("Error fetching TON price:", error);
      }
    };

    fetchTonPrice();
    const interval = setInterval(fetchTonPrice, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [tonApiBase]);

  // Sync state back to module-level cache for cross-navigation persistence
  useEffect(() => {
    if (!userId) return;
    const c = _getAssetsCache(userId);
    c.walletBalances = walletBalances;
    c.nfts = nfts;
    c.tonPrice = tonPrice;
    c.hasCachedData = hasCachedData;
    c.networkMode = networkMode;
  }, [userId, walletBalances, nfts, tonPrice, hasCachedData, networkMode]);

  // Load cached data from DB immediately when wallets are available
  const loadCachedAssets = useCallback(async (wallets: WalletData[]) => {
    if (!userId || wallets.length === 0 || loadedFromCache.current) return;
    
    try {
      const walletIds = wallets.map(w => w.id);
      const { data: cachedAssets } = await supabase
        .from("cached_assets")
        .select("*")
        .in("wallet_id", walletIds);

      if (!cachedAssets || cachedAssets.length === 0) return;

      const hasNetworkTaggedCache = cachedAssets.some((asset) => {
        const metadata = (asset.asset_metadata as Record<string, unknown> | null) ?? null;
        return metadata?.networkMode === networkMode;
      });
      if (!hasNetworkTaggedCache) return;

      const newBalances = new Map<string, WalletBalance>();
      const cachedNfts: NFTData[] = [];

      for (const wallet of wallets) {
        const walletAssets = cachedAssets.filter((a) => {
          if (a.wallet_id !== wallet.id) return false;
          const metadata = (a.asset_metadata as Record<string, unknown> | null) ?? null;
          return metadata?.networkMode === networkMode;
        });

        const tonAsset = walletAssets.find(a => a.asset_type === "ton");
        const nftAssets = walletAssets.filter(a => a.asset_type === "nft");

        for (const asset of nftAssets) {
          const metadata = asset.asset_metadata as Record<string, unknown> | null;
          const trust = (metadata?.trust as string | undefined) ?? undefined;
          // Skip blacklisted (scam), graylist (spam), SBT, or broken contract NFTs from cache
          if (trust === "blacklist" || trust === "graylist") continue;
          const isSbt = metadata?.isSbt === true;
          const contractBroken = metadata?.contractBroken === true;
          if (isSbt || contractBroken) continue;
          cachedNfts.push({
            id: asset.asset_address || asset.id,
            name: asset.asset_name || `NFT ${(asset.asset_address || "").slice(0, 8)}`,
            image: asset.asset_image_url || null,
            walletId: wallet.id,
            address: asset.asset_address || "",
            collection: metadata?.collection as string | undefined,
            collectionAddress: (() => {
              const addr = metadata?.collectionAddress as string | undefined;
              return addr ? toBounceableAddress(addr) : undefined;
            })(),
            addedAt: asset.last_synced_at,
            trust,
          });
        }
      }

      // Set nftCount from filtered cached NFTs per wallet
      for (const wallet of wallets) {
        const filteredCount = cachedNfts.filter(n => n.walletId === wallet.id).length;
        const existing = newBalances.get(wallet.id);
        if (existing) {
          newBalances.set(wallet.id, { ...existing, nftCount: filteredCount });
        } else {
          const tonAsset = cachedAssets?.filter(a => a.wallet_id === wallet.id).find(a => a.asset_type === "ton");
          newBalances.set(wallet.id, { walletId: wallet.id, balance: tonAsset?.balance ?? 0, nftCount: filteredCount });
        }
      }

      setWalletBalances(newBalances);
      setNfts(cachedNfts);
      setHasCachedData(cachedNfts.length > 0 || Array.from(newBalances.values()).some((b) => b.balance > 0));
      loadedFromCache.current = true;
    } catch (error) {
      console.error("Error loading cached assets:", error);
    }
  }, [userId, networkMode]);

  const fetchWalletBalance = async (walletAddress: string): Promise<{ balance: number } | null> => {
    try {
      const accountId = encodeURIComponent(toTonApiAccount(walletAddress));
      const response = await fetchTonApi(`${tonApiBase}/accounts/${accountId}`);
      if (!response.ok) {
        console.warn(`Failed to fetch balance for ${walletAddress}: ${response.status}`);
        return null; // Return null so caller preserves previous balance
      }
      const data: TonApiBalance = await response.json();
      return { balance: parseInt(data.balance || "0") / 1e9 };
    } catch (error) {
      console.error("Error fetching balance:", error);
      return null; // Return null so caller preserves previous balance
    }
  };

  const NFT_PAGE_SIZE = 100;
  const BULK_CHUNK_SIZE = 100;

  const fetchWalletNFTs = async (walletId: string, walletAddress: string): Promise<NFTData[] | null> => {
    try {
      const accountId = encodeURIComponent(toTonApiAccount(walletAddress));
      const allItems: TonApiNFT[] = [];
      let offset = 0;

      // Paginate through all NFTs
      while (true) {
        const response = await fetchTonApi(
          `${tonApiBase}/accounts/${accountId}/nfts?limit=${NFT_PAGE_SIZE}&offset=${offset}`
        );
        if (!response.ok) {
          console.warn(`Failed to fetch NFTs for ${walletAddress}: ${response.status}`);
          // If first page fails return null; if we already have some data, use what we have
          if (allItems.length === 0) return null;
          break;
        }
        const data = await response.json();
        const items: TonApiNFT[] = data.nft_items || [];
        allItems.push(...items);

        // If we got fewer than the page size, we've reached the end
        if (items.length < NFT_PAGE_SIZE) break;

        offset += NFT_PAGE_SIZE;
        await delay(API_CALL_DELAY_MS);
      }

      // Filter out scam-flagged and spam NFTs
      const trusted = allItems.filter((nft) => nft.trust !== "blacklist" && nft.trust !== "graylist");

      if (trusted.length === 0) return [];

      // Bulk-fetch account info in chunks of 100 to detect SBTs and broken contracts
      await delay(API_CALL_DELAY_MS);
      const allAddresses = trusted.map((nft) => nft.address);
      const accountInfoMap = new Map<string, { interfaces: string[]; status: string }>();

      for (let i = 0; i < allAddresses.length; i += BULK_CHUNK_SIZE) {
        const chunk = allAddresses.slice(i, i + BULK_CHUNK_SIZE);
        const chunkResult = await fetchNftAccountInfoBulk(chunk, tonApiBase);
        for (const [addr, info] of chunkResult) {
          accountInfoMap.set(addr, info);
        }
        if (i + BULK_CHUNK_SIZE < allAddresses.length) {
          await delay(API_CALL_DELAY_MS);
        }
      }

      return trusted
        .filter((nft) => {
          const info = accountInfoMap.get(nft.address);
          if (!info) return true;
          const isSbt = info.interfaces.some((i) => i.toLowerCase().includes("sbt"));
          const isBroken = info.status === "uninit" || info.status === "frozen";
          return !isSbt && !isBroken;
        })
        .map((nft) => {
          const preview = nft.previews?.find(p => p.resolution === "500x500") || nft.previews?.[0];
          const info = accountInfoMap.get(nft.address);
          const isSbt = info?.interfaces.some((i) => i.toLowerCase().includes("sbt")) ?? false;
          const isBroken = info ? (info.status === "uninit" || info.status === "frozen") : false;
          return {
            id: nft.address,
            name: nft.metadata?.name || `NFT ${nft.address.slice(0, 8)}`,
            image: preview?.url || nft.metadata?.image || null,
            walletId,
            address: nft.address,
            collection: nft.collection?.name,
            collectionAddress: nft.collection?.address ? toBounceableAddress(nft.collection.address) : undefined,
            addedAt: undefined,
            trust: nft.trust,
            isSbt,
            contractBroken: isBroken,
          };
        });
    } catch (error) {
      console.error("Error fetching NFTs:", error);
      return null;
    }
  };

  // Minimum interval between full syncs (2 minutes)
  const MIN_SYNC_INTERVAL_MS = 2 * 60 * 1000;

  const syncWalletAssets = useCallback(async (wallets: WalletData[], force = false) => {
    if (!userId || wallets.length === 0) return;

    // Prevent concurrent syncs
    if (syncInProgress.current) {
      console.log("Sync already in progress, skipping duplicate call");
      return;
    }

    // Throttle: skip if last sync was too recent (unless forced)
    const now = Date.now();
    if (!force && userId && now - _getAssetsCache(userId).lastSyncTimestamp < MIN_SYNC_INTERVAL_MS) {
      console.log("Sync skipped — last sync was less than 2 minutes ago");
      // Still load from cache if we haven't yet
      await loadCachedAssets(wallets);
      return;
    }
    
    // Load cached data first for instant display
    await loadCachedAssets(wallets);

    syncInProgress.current = true;
    if (userId) _getAssetsCache(userId).lastSyncTimestamp = Date.now();
    const syncId = ++syncAbortRef.current;
    
    setIsLoading(true);
    // Start from current state so existing data stays visible during re-sync
    const newBalances = new Map<string, WalletBalance>(walletBalancesRef.current);
    const syncedWalletIds = new Set<string>();

    try {
      // Fetch cached assets to get addedAt timestamps
      const { data: cachedAssets } = await supabase
        .from("cached_assets")
        .select("*")
        .in("wallet_id", wallets.map(w => w.id));

      const cachedMap = new Map<string, CachedAsset>();
      (cachedAssets || []).forEach((asset) => {
        if (asset.asset_address) {
          // Key by wallet_id:asset_address to avoid collisions between wallets
          cachedMap.set(`${asset.wallet_id}:${asset.asset_address}`, asset as unknown as CachedAsset);
        }
      });

      // Fetch wallets SEQUENTIALLY with delay to avoid rate limiting
      for (let i = 0; i < wallets.length; i++) {
        // Check if this sync was superseded
        if (syncAbortRef.current !== syncId) {
          console.log("Sync aborted, newer sync started");
          return;
        }

        const wallet = wallets[i];
        
        // Add delay between wallets (not before the first one)
        if (i > 0) {
          await delay(API_CALL_DELAY_MS);
        }

        // Fetch balance first, then NFTs with a delay between
        const balanceData = await fetchWalletBalance(wallet.wallet_address);
        
        // Check abort again before next API call
        if (syncAbortRef.current !== syncId) return;
        
        await delay(API_CALL_DELAY_MS);
        const walletNfts = await fetchWalletNFTs(wallet.id, wallet.wallet_address);

        if (syncAbortRef.current !== syncId) return;

        // Update balances map — preserve previous balance if fetch failed (null)
        const prevBalance = newBalances.get(wallet.id);
        newBalances.set(wallet.id, {
          walletId: wallet.id,
          balance: balanceData?.balance ?? prevBalance?.balance ?? 0,
          nftCount: walletNfts?.length ?? prevBalance?.nftCount ?? 0,
        });

        // Only update NFTs if fetch succeeded (non-null); preserve previous on failure
        if (walletNfts !== null) {
          // Enrich NFTs with addedAt from cache (use composite key to avoid cross-wallet collisions)
          // For new NFTs not in cache, set addedAt to NOW so the "New" badge shows for 1 hour
          const now = new Date().toISOString();
          const enrichedNfts = walletNfts.map((nft) => {
            const cached = cachedMap.get(`${wallet.id}:${nft.address}`);
            return {
              ...nft,
              addedAt: cached?.last_synced_at || now,
            };
          });
          
          syncedWalletIds.add(wallet.id);

          // Merge into existing NFTs: replace this wallet's NFTs, keep others
          setNfts((prev) => {
            const otherNfts = prev.filter((n) => n.walletId !== wallet.id);
            return [...otherNfts, ...enrichedNfts];
          });
        }

        // Update state progressively as each wallet completes
        setWalletBalances(new Map(newBalances));

        // Upsert to cached_assets for tracking new additions (only if NFT fetch succeeded)
        if (walletNfts !== null) {
          const assetsToUpsert = walletNfts.map((nft) => {
            const existing = cachedMap.get(`${wallet.id}:${nft.address}`);
            return {
              wallet_id: wallet.id,
              asset_type: "nft" as const,
              asset_address: nft.address,
              asset_name: nft.name,
              asset_image_url: nft.image,
              asset_metadata: {
                collection: nft.collection,
                collectionAddress: nft.collectionAddress || null,
                networkMode,
                trust: nft.trust || null,
                isSbt: nft.isSbt || false,
                contractBroken: nft.contractBroken || false,
              },
              last_synced_at: existing?.last_synced_at || new Date().toISOString(),
            };
          });

          if (assetsToUpsert.length > 0) {
            await supabase
              .from("cached_assets")
              .upsert(assetsToUpsert, { 
                onConflict: "wallet_id,asset_address",
                ignoreDuplicates: false,
              });
          }
        }

        // Cache the TON balance (only if balance fetch succeeded)
        if (balanceData !== null) {
          const { data: existingTon } = await supabase
            .from("cached_assets")
            .select("id")
            .eq("wallet_id", wallet.id)
            .eq("asset_type", "ton")
            .is("asset_address", null)
            .maybeSingle();

          if (existingTon) {
            await supabase
              .from("cached_assets")
              .update({
                balance: balanceData.balance,
                asset_metadata: { networkMode },
                last_synced_at: new Date().toISOString(),
              })
              .eq("id", existingTon.id);
          } else {
            await supabase.from("cached_assets").insert({
              wallet_id: wallet.id,
              asset_type: "ton",
              asset_address: null,
              asset_name: "TON",
              asset_symbol: "TON",
              asset_metadata: { networkMode },
              balance: balanceData.balance,
              last_synced_at: new Date().toISOString(),
            });
          }

          // Record balance history snapshot (one per wallet per day)
          const today = new Date().toISOString().split('T')[0];
          const { data: existingSnapshots } = await supabase
            .from("wallet_balance_history")
            .select("id")
            .eq("wallet_id", wallet.id)
            .gte("recorded_at", `${today}T00:00:00.000Z`)
            .limit(1);

          if (!existingSnapshots || existingSnapshots.length === 0) {
            await supabase.from("wallet_balance_history").insert({
              user_id: userId,
              wallet_id: wallet.id,
              balance_ton: balanceData.balance,
              network_mode: networkMode,
            });
          }
        }
      }

      // Final reconciliation: remove NFTs from wallets that were synced but returned empty
      setNfts((prev) => prev.filter((n) => !syncedWalletIds.has(n.walletId) || wallets.some(w => w.id === n.walletId)));
      setWalletBalances(new Map(newBalances));

      // Teddie Ultimate detection: check linked wallets only
      const linkedWalletIds = new Set(wallets.filter(w => w.connection_type === "linked").map(w => w.id));
      const allSyncedNfts: NFTData[] = [];
      setNfts((prev) => { allSyncedNfts.push(...prev); return prev; });
      const hasTeddie = allSyncedNfts.some(
        (nft) => linkedWalletIds.has(nft.walletId) && nft.collectionAddress === TEDDIE_ULTIMATE_COLLECTION_ADDRESS
      );
      if (hasTeddie) {
        // Found locally — set flag immediately
        supabase
          .from("profiles")
          .update({ has_teddie_ultimate: true } as any)
          .eq("user_id", userId)
          .then(() => {});
      } else {
        // Not found in wallets — ask server to do comprehensive check (wallets + Goodies).
        // Server will reset the flag to false if not found anywhere.
        supabase.functions
          .invoke("verify-subscription-payment", {
            body: { action: "check_teddie_discount" },
          })
          .then(() => {})
          .catch(() => {});
      }
    } catch (error) {
      console.error("Error syncing wallet assets:", error);
      toast.error("Failed to sync some wallet data");
    } finally {
      if (syncAbortRef.current === syncId) {
        syncInProgress.current = false;
        setIsLoading(false);
      }
    }
  }, [userId, loadCachedAssets, tonApiBase, networkMode]);

  const getWalletBalance = (walletId: string): WalletBalance | undefined => {
    return walletBalances.get(walletId);
  };

  const getWalletNfts = (walletId: string): NFTData[] => {
    return nfts.filter(nft => nft.walletId === walletId);
  };

  const isNftNew = (nft: NFTData): boolean => {
    if (!nft.addedAt) return true;
    const addedTime = new Date(nft.addedAt).getTime();
    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    return addedTime > oneHourAgo;
  };

  const getTonPriceUsd = (): number | null => {
    return tonPrice?.usd ?? null;
  };

  const formatUsdValue = (tonAmount: number): string | null => {
    if (!tonPrice) return null;
    const usdValue = tonAmount * tonPrice.usd;
    if (usdValue >= 1000) {
      return `$${(usdValue / 1000).toFixed(2)}K`;
    }
    return `$${usdValue.toFixed(2)}`;
  };

  /**
   * Optimistically remove NFTs from local state and DB cache immediately
   * (e.g. after depositing into escrow). The next full sync will reconcile.
   */
  const removeNftsOptimistically = useCallback(
    (nftAddresses: string[]) => {
      if (nftAddresses.length === 0) return;
      const lowerSet = new Set(nftAddresses.map((a) => a.toLowerCase()));

      setNfts((prev) => prev.filter((n) => !lowerSet.has(n.address.toLowerCase())));

      // Update nft counts in balances
      setWalletBalances((prev) => {
        const next = new Map(prev);
        for (const [wId, bal] of next) {
          const removed = nfts.filter(
            (n) => n.walletId === wId && lowerSet.has(n.address.toLowerCase())
          ).length;
          if (removed > 0) {
            next.set(wId, { ...bal, nftCount: Math.max(0, bal.nftCount - removed) });
          }
        }
        return next;
      });

      // Remove from DB cache (fire-and-forget)
      for (const addr of nftAddresses) {
        supabase
          .from("cached_assets")
          .delete()
          .eq("asset_type", "nft")
          .eq("asset_address", addr)
          .then(() => {});
      }
    },
    [nfts]
  );

  return {
    isLoading,
    hasCachedData,
    walletBalances,
    nfts,
    tonPrice,
    syncWalletAssets,
    getWalletBalance,
    getWalletNfts,
    isNftNew,
    getTonPriceUsd,
    formatUsdValue,
    removeNftsOptimistically,
  };
}
