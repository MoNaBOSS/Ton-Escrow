import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Address } from "https://esm.sh/@ton/core@0.63.0";

const PUBLISHED_ORIGIN = "https://nexusflowtech.lovable.app";
const CUSTOM_DOMAIN = "https://nexusflowtech.pro";

function isAllowedOrigin(origin: string): boolean {
  if (origin === PUBLISHED_ORIGIN || origin === CUSTOM_DOMAIN) return true;
  if (/^https:\/\/[a-z0-9-]+\.lovable\.app$/.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.lovableproject\.com$/.test(origin)) return true;
  return false;
}

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowed = isAllowedOrigin(origin) ? origin : PUBLISHED_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  };
}

const GETGEMS_API_BASE = "https://api.getgems.io/public-api/v1";
const TONAPI_BASE = "https://tonapi.io/v2";

/**
 * Retry-aware fetch with exponential backoff for 429 rate limits.
 */
async function fetchWithRetry(
  url: string,
  options: RequestInit,
  maxRetries = 3
): Promise<Response> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, options);
    if (res.status === 429 && attempt < maxRetries) {
      const delay = Math.pow(2, attempt + 1) * 1000;
      console.warn(`Rate limited on ${url.slice(0, 80)}, retry in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
      continue;
    }
    return res;
  }
  return fetch(url, options);
}

/**
 * Fetch floor price for a single collection using the GetGems Public API.
 * Falls back to TonAPI only for the collection name if GetGems doesn't provide one.
 */
async function fetchCollectionFloorPrice(
  collectionAddress: string,
  getgemsApiKey: string,
  tonapiKey: string
): Promise<{
  floorPriceTon: number;
  collectionName: string | null;
  marketplaceName: string | null;
  itemsCount: number | null;
  holdersCount: number | null;
  totalVolumeSoldTon: number | null;
} | null> {
  try {
    // Primary: GetGems Public API for accurate floor price
    const getgemsRes = await fetchWithRetry(
      `${GETGEMS_API_BASE}/collection/stats/${collectionAddress}`,
      {
        headers: {
          "Authorization": getgemsApiKey,
          "accept": "application/json",
        },
      }
    );

    if (!getgemsRes.ok) {
      const errText = await getgemsRes.text();
      console.error(`GetGems API failed for ${collectionAddress}: ${getgemsRes.status} - ${errText.slice(0, 200)}`);
      return null;
    }

    const getgemsData = await getgemsRes.json();
    const stats = getgemsData.response || getgemsData;

    let floorPriceTon = 0;
    if (stats.floorPriceNano) {
      floorPriceTon = parseFloat(stats.floorPriceNano) / 1e9;
    } else if (typeof stats.floorPrice === "number") {
      floorPriceTon = stats.floorPrice;
    }

    let collectionName: string | null = stats.name || stats.collectionName || null;
    const marketplaceName: string | null = stats.marketplace?.name || stats.marketplaceName || stats.marketplace_name || null;

    // Extract additional stats
    const itemsCount: number | null = typeof stats.itemsCount === "number" ? stats.itemsCount : null;
    const holdersCount: number | null = typeof stats.holders === "number" ? stats.holders : (typeof stats.holdersCount === "number" ? stats.holdersCount : null);
    let totalVolumeSoldTon: number | null = null;
    if (stats.totalVolumeSoldNano) {
      totalVolumeSoldTon = parseFloat(stats.totalVolumeSoldNano) / 1e9;
    } else if (typeof stats.totalVolumeSold === "number") {
      totalVolumeSoldTon = stats.totalVolumeSold;
    }

    // Fallback: fetch collection name from TonAPI if GetGems didn't return one
    if (!collectionName && tonapiKey) {
      try {
        const tonapiHeaders: HeadersInit = { accept: "application/json" };
        if (tonapiKey) tonapiHeaders["Authorization"] = `Bearer ${tonapiKey}`;

        const colRes = await fetchWithRetry(
          `${TONAPI_BASE}/nfts/collections/${collectionAddress}`,
          { headers: tonapiHeaders }
        );
        if (colRes.ok) {
          const colData = await colRes.json();
          collectionName = colData.metadata?.name || null;
        } else {
          await colRes.text();
        }
      } catch {
        // Ignore TonAPI fallback errors
      }
    }

    console.log(
      `${collectionAddress} (${collectionName}): floor=${floorPriceTon} TON, items=${itemsCount}, holders=${holdersCount}, volume=${totalVolumeSoldTon}, marketplace=${marketplaceName} (via GetGems API)`
    );

    return { floorPriceTon, collectionName, marketplaceName, itemsCount, holdersCount, totalVolumeSoldTon };
  } catch (error) {
    console.error(`Error for ${collectionAddress}:`, error);
    return null;
  }
}

/**
 * Normalize TON addresses to url-safe bounceable format so API/DB address formats match.
 */
function normalizeTonAddress(address?: string | null): string | null {
  if (!address || typeof address !== "string") return null;
  const trimmed = address.trim();
  if (!trimmed) return null;
  try {
    return Address.parse(trimmed).toString({
      urlSafe: true,
      bounceable: true,
      testOnly: false,
    });
  } catch {
    return trimmed;
  }
}

type StickerPage = {
  items: any[];
  nextAfterRaw: unknown;
  nextCursorRaw: unknown;
};

function getAddressLookupKeys(address?: string | null): string[] {
  if (!address || typeof address !== "string") return [];

  const trimmed = address.trim();
  if (!trimmed) return [];

  const keys = new Set<string>([trimmed, trimmed.toLowerCase()]);
  const normalized = normalizeTonAddress(trimmed);
  if (normalized) {
    keys.add(normalized);
    keys.add(normalized.toLowerCase());
  }

  return Array.from(keys);
}

function normalizeCollectionNameKey(name?: string | null): string | null {
  if (!name || typeof name !== "string") return null;
  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized || null;
}

function extractStickerPage(payload: any): StickerPage {
  const responseObj = payload?.response ?? payload ?? {};

  const items = Array.isArray(responseObj?.items)
    ? responseObj.items
    : Array.isArray(responseObj?.collections)
      ? responseObj.collections
      : Array.isArray(responseObj)
        ? responseObj
        : [];

  return {
    items,
    nextAfterRaw:
      responseObj?.after ??
      responseObj?.pagination?.after ??
      responseObj?.nextAfter ??
      responseObj?.next_after ??
      null,
    nextCursorRaw:
      responseObj?.cursor ??
      responseObj?.nextCursor ??
      responseObj?.next_cursor ??
      responseObj?.pagination?.cursor ??
      responseObj?.pagination?.nextCursor ??
      responseObj?.pagination?.next_cursor ??
      null,
  };
}

function serializePaginationToken(raw: unknown): string | null {
  if (raw == null) return null;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed || null;
  }

  if (typeof raw === "number" || typeof raw === "bigint") {
    return String(raw);
  }

  if (typeof raw === "object") {
    try {
      const json = JSON.stringify(raw);
      return json && json !== "{}" ? json : null;
    } catch {
      return null;
    }
  }

  return null;
}

async function requestStickerPage(
  getgemsApiKey: string,
  limit: number,
  afterToken?: string
): Promise<{ ok: boolean; page?: StickerPage; status?: number; errorText?: string }> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (afterToken) params.set("after", afterToken);

  const res = await fetchWithRetry(
    `${GETGEMS_API_BASE}/stickers/collections?${params.toString()}`,
    {
      headers: {
        "Authorization": getgemsApiKey,
        "accept": "application/json",
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, errorText: errText.slice(0, 200) };
  }

  const data = await res.json();
  return { ok: true, page: extractStickerPage(data) };
}

/**
 * Fetch ALL sticker collections from GetGems with explicit `after` pagination.
 * Token source can be `after` or `cursor` in response, but request param is always `after`.
 */
async function fetchAllStickerCollections(getgemsApiKey: string): Promise<any[]> {
  const PAGE_LIMIT = 100;
  const MAX_PAGES = 300;
  const PAGE_DELAY_MS = 250;

  const allItems: any[] = [];
  const seenPageFingerprints = new Set<string>();
  const seenAfterTokens = new Set<string>();

  let afterToken: string | null = null;

  for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber++) {
    if (pageNumber > 1 && !afterToken) break;

    if (afterToken) {
      if (seenAfterTokens.has(afterToken)) {
        console.log(`[stickers] repeated after token on page ${pageNumber}, stopping`);
        break;
      }
      seenAfterTokens.add(afterToken);
    }

    const pageResult = await requestStickerPage(getgemsApiKey, PAGE_LIMIT, afterToken ?? undefined);
    if (!pageResult.ok || !pageResult.page) {
      console.error(`GetGems stickers/collections failed on page ${pageNumber}: ${pageResult.status} - ${pageResult.errorText}`);
      break;
    }

    const { items, nextAfterRaw, nextCursorRaw } = pageResult.page;
    if (items.length === 0) break;

    const fingerprint = `${items[0]?.address || items[0]?.collectionAddress || "no-address"}:${items.length}`;
    if (seenPageFingerprints.has(fingerprint)) {
      console.log(`[stickers] page ${pageNumber}: duplicate page detected, stopping`);
      break;
    }
    seenPageFingerprints.add(fingerprint);

    allItems.push(...items);
    console.log(`[stickers] page ${pageNumber}: +${items.length} items (total=${allItems.length})`);

    afterToken = serializePaginationToken(nextAfterRaw) || serializePaginationToken(nextCursorRaw);
    if (!afterToken) break;

    await new Promise((r) => setTimeout(r, PAGE_DELAY_MS));
  }

  console.log(`[stickers] total fetched collections: ${allItems.length}`);
  return allItems;
}

/**
 * Fetch all sticker collections from GetGems to extract marketplace names.
 * Returns both address-based and collection-name-based indexes for resilient matching.
 */
async function fetchMarketplaceNames(
  getgemsApiKey: string
): Promise<{ addressMap: Map<string, string>; nameMap: Map<string, string> }> {
  const addressMap = new Map<string, string>();
  const nameMap = new Map<string, string>();
  try {
    const allItems = await fetchAllStickerCollections(getgemsApiKey);

    for (const col of allItems) {
      const rawAddress = col.address || col.collectionAddress || col.collection_address || null;
      const collectionName = col.name || col.collectionName || col.collection_name || null;
      const marketplaceName = col.marketplace?.name || col.marketplaceName || col.marketplace_name || null;
      if (!marketplaceName) continue;

      if (rawAddress) {
        for (const key of getAddressLookupKeys(rawAddress)) {
          addressMap.set(key, marketplaceName);
        }
      }

      const nameKey = normalizeCollectionNameKey(collectionName);
      if (nameKey) {
        nameMap.set(nameKey, marketplaceName);
      }
    }

    console.log(`Fetched marketplace indexes: addresses=${addressMap.size}, names=${nameMap.size}, collections=${allItems.length}`);
  } catch (error) {
    console.error("Error fetching sticker collections:", error);
  }
  return { addressMap, nameMap };
}

const GLOBAL_FRESHNESS_MS = 5 * 60 * 1000; // 5 minutes

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    // Service role client for global_floor_prices writes (bypasses RLS)
    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: claimsData, error: claimsError } =
      await supabase.auth.getClaims(token);
    if (claimsError || !claimsData?.claims) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const userId = claimsData.claims.sub;
    const getgemsApiKey = Deno.env.get("GETGEMS_API_KEY") || "";
    const tonapiKey = Deno.env.get("TONAPI_KEY") || "";

    const { action, collectionAddresses, network_mode } = await req.json();
    const networkMode = network_mode || "testnet";

    if (action === "sync_floor_prices") {
      if (!Array.isArray(collectionAddresses) || collectionAddresses.length === 0) {
        return new Response(
          JSON.stringify({ error: "No collection addresses provided" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      console.log(`Syncing floor prices for ${collectionAddresses.length} collections via GetGems API`);

      // Pre-fetch all global cached prices in one query
      const addresses = collectionAddresses.map((c: { address: string }) => c.address);
      const { data: globalPrices } = await serviceClient
        .from("global_floor_prices")
        .select("collection_address, collection_name, floor_price_ton, updated_at, marketplace_name, items_count, holders_count, total_volume_sold_ton")
        .in("collection_address", addresses);

      const globalMap = new Map<string, {
        floor_price_ton: number;
        collection_name: string | null;
        marketplace_name: string | null;
        updated_at: string;
        items_count: number | null;
        holders_count: number | null;
        total_volume_sold_ton: number | null;
      }>();
      if (globalPrices) {
        for (const gp of globalPrices) {
          globalMap.set(gp.collection_address, gp);
        }
      }

      const now = Date.now();
      const results: Array<{ address: string; name: string | null; floorPriceTon: number }> = [];
      let marketplaceIndexes: { addressMap: Map<string, string>; nameMap: Map<string, string> } | null = null;

      for (let i = 0; i < collectionAddresses.length; i++) {
        const { address, name } = collectionAddresses[i];

        // Check global cache freshness
        const cached = globalMap.get(address);
        if (cached && (now - new Date(cached.updated_at).getTime()) < GLOBAL_FRESHNESS_MS) {
          const resolvedName = cached.collection_name || name || null;
          let resolvedMarketplace = cached.marketplace_name || null;

          if (!resolvedMarketplace) {
            const nameKey = normalizeCollectionNameKey(resolvedName);
            const idx = marketplaceIndexes ?? await fetchMarketplaceNames(getgemsApiKey);
            marketplaceIndexes = idx;

            resolvedMarketplace =
              getAddressLookupKeys(address)
                .map((key) => idx.addressMap.get(key))
                .find((mp): mp is string => Boolean(mp)) ||
              (nameKey ? idx.nameMap.get(nameKey) || null : null);

            if (resolvedMarketplace) {
              await serviceClient
                .from("global_floor_prices")
                .update({ marketplace_name: resolvedMarketplace })
                .eq("collection_address", address);
              cached.marketplace_name = resolvedMarketplace;
            }
          }

          console.log(`${address}: using global cache (${cached.floor_price_ton} TON)`);
          results.push({
            address,
            name: resolvedName,
            floorPriceTon: cached.floor_price_ton,
            itemsCount: (cached as any).items_count ?? null,
            holdersCount: (cached as any).holders_count ?? null,
            totalVolumeSoldTon: (cached as any).total_volume_sold_ton ?? null,
          });
          // Also upsert into global floor price history from cache
          await serviceClient.from("global_floor_price_history").upsert(
            {
              collection_address: address,
              collection_name: resolvedName,
              floor_price_ton: cached.floor_price_ton,
              recorded_date: new Date().toISOString().slice(0, 10),
            },
            { onConflict: "collection_address,recorded_date" }
          );

          // Still insert per-user history
          await supabase.from("collection_floor_prices").insert({
            user_id: userId,
            collection_address: address,
            collection_name: resolvedName,
            floor_price_ton: cached.floor_price_ton,
            network_mode: networkMode,
          });
          continue;
        }

        // 1s delay between API calls (GetGems allows 400 req/5min)
        if (i > 0) await new Promise((r) => setTimeout(r, 1000));

        const result = await fetchCollectionFloorPrice(address, getgemsApiKey, tonapiKey);
        if (result) {
          const resolvedName = result.collectionName || name || null;
          let resolvedMarketplace = result.marketplaceName || cached?.marketplace_name || null;

          if (!resolvedMarketplace) {
            const nameKey = normalizeCollectionNameKey(resolvedName);
            const idx = marketplaceIndexes ?? await fetchMarketplaceNames(getgemsApiKey);
            marketplaceIndexes = idx;

            resolvedMarketplace =
              getAddressLookupKeys(address)
                .map((key) => idx.addressMap.get(key))
                .find((mp): mp is string => Boolean(mp)) ||
              (nameKey ? idx.nameMap.get(nameKey) || null : null);
          }

          results.push({
            address,
            name: resolvedName,
            floorPriceTon: result.floorPriceTon,
            itemsCount: result.itemsCount,
            holdersCount: result.holdersCount,
            totalVolumeSoldTon: result.totalVolumeSoldTon,
          });

          // Save previous price before upserting
          const previousPrice = cached ? cached.floor_price_ton : null;

          // Upsert into global cache (service role bypasses RLS)
          await serviceClient.from("global_floor_prices").upsert(
            {
              collection_address: address,
              collection_name: resolvedName,
              marketplace_name: resolvedMarketplace,
              floor_price_ton: result.floorPriceTon,
              previous_floor_price_ton: previousPrice,
              items_count: result.itemsCount,
              holders_count: result.holdersCount,
              total_volume_sold_ton: result.totalVolumeSoldTon,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "collection_address" }
          );

          // Upsert into global floor price history (one record per collection per day)
          await serviceClient.from("global_floor_price_history").upsert(
            {
              collection_address: address,
              collection_name: resolvedName,
              floor_price_ton: result.floorPriceTon,
              recorded_date: new Date().toISOString().slice(0, 10),
            },
            { onConflict: "collection_address,recorded_date" }
          );

          // Insert per-user history
          await supabase.from("collection_floor_prices").insert({
            user_id: userId,
            collection_address: address,
            collection_name: resolvedName,
            floor_price_ton: result.floorPriceTon,
            network_mode: networkMode,
          });
        }
      }

      console.log(`Successfully synced ${results.length} floor prices`);
      return new Response(
        JSON.stringify({ success: true, results }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "sync_marketplace_names") {
      console.log("Syncing marketplace names from GetGems stickers/collections...");

      const { addressMap, nameMap } = await fetchMarketplaceNames(getgemsApiKey);

      if (addressMap.size === 0 && nameMap.size === 0) {
        return new Response(
          JSON.stringify({ success: true, updated: 0, message: "No marketplace data found" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: globalRows, error: globalRowsError } = await serviceClient
        .from("global_floor_prices")
        .select("id, collection_address, collection_name, marketplace_name");

      if (globalRowsError) {
        return new Response(
          JSON.stringify({ error: "Failed to read global floor prices" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const updatesById = new Map<string, string>();
      const unresolvedRows: Array<{ id: string; collection_address: string; collection_name: string | null; marketplace_name: string | null }> = [];

      for (const row of globalRows || []) {
        const nameKey = normalizeCollectionNameKey(row.collection_name);
        const marketplaceName =
          getAddressLookupKeys(row.collection_address)
            .map((key) => addressMap.get(key))
            .find((name): name is string => Boolean(name)) ||
          (nameKey ? nameMap.get(nameKey) || null : null);

        if (marketplaceName) {
          if (marketplaceName !== row.marketplace_name) {
            updatesById.set(row.id, marketplaceName);
          }
          continue;
        }

        if (!row.marketplace_name) {
          unresolvedRows.push(row);
        }
      }

      for (let i = 0; i < unresolvedRows.length; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, 250));

        const row = unresolvedRows[i];
        const fallback = await fetchCollectionFloorPrice(row.collection_address, getgemsApiKey, tonapiKey);
        const fallbackMarketplace = fallback?.marketplaceName || null;
        if (fallbackMarketplace) {
          updatesById.set(row.id, fallbackMarketplace);
        }
      }

      const updates = Array.from(updatesById.entries()).map(([id, marketplace_name]) => ({
        id,
        marketplace_name,
      }));

      let updated = 0;
      const chunkSize = 200;
      for (let i = 0; i < updates.length; i += chunkSize) {
        const chunk = updates.slice(i, i + chunkSize);
        const { error } = await serviceClient
          .from("global_floor_prices")
          .upsert(chunk, { onConflict: "id" });
        if (!error) updated += chunk.length;
      }

      console.log(`Updated marketplace names for ${updated} tracked collections (source addresses=${addressMap.size}, source names=${nameMap.size})`);
      return new Response(
        JSON.stringify({ success: true, updated, tracked: globalRows?.length ?? 0, source: { addresses: addressMap.size, names: nameMap.size } }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "get_floor_price_history") {
      const { data: history, error: historyError } = await supabase
        .from("collection_floor_prices")
        .select("*")
        .eq("user_id", userId)
        .order("recorded_at", { ascending: true });

      if (historyError) {
        console.error("Error fetching floor price history:", historyError);
        return new Response(
          JSON.stringify({ error: "Failed to fetch history" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ history: history || [] }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: "Invalid action" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Edge function error:", error);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
