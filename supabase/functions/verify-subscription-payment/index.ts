import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

const TREASURY_WALLET = "UQBhnI0KmF4ycXQHDVNDGTsJSL61eFjpx7wpUyCjhlyEATP7";
const USDT_MASTER = "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs";

// ── Server-side TON price cache (30s TTL) ──
let _tonPriceCache: { usd: number; fetchedAt: number } | null = null;
const TON_PRICE_TTL_MS = 30_000;

async function getCachedTonPrice(
  tonapiHeaders: Record<string, string>,
  tonapiKey: string,
): Promise<number | null> {
  if (_tonPriceCache && Date.now() - _tonPriceCache.fetchedAt < TON_PRICE_TTL_MS) {
    console.log("[getCachedTonPrice] Cache HIT, age:", Date.now() - _tonPriceCache.fetchedAt, "ms");
    return _tonPriceCache.usd;
  }
  console.log("[getCachedTonPrice] Cache MISS, fetching fresh price");
  const res = await fetchWithFallback(
    "https://tonapi.io/v2/rates?tokens=ton&currencies=usd",
    tonapiHeaders,
    tonapiKey,
  );
  if (!res.ok) {
    const text = await res.text();
    console.error("[getCachedTonPrice] tonapi error:", text);
    // Return stale cache if available
    if (_tonPriceCache) {
      console.warn("[getCachedTonPrice] Returning stale cache");
      return _tonPriceCache.usd;
    }
    return null;
  }
  const data = await res.json();
  const price = data?.rates?.TON?.prices?.USD;
  if (price && price > 0) {
    _tonPriceCache = { usd: price, fetchedAt: Date.now() };
  }
  return price ?? null;
}

let _corsHeaders: Record<string, string> = {};

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ..._corsHeaders, "Content-Type": "application/json" },
  });
}

async function getAuthenticatedUser(req: Request) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) throw new Error("No authorization header");

  const token = authHeader.replace("Bearer ", "");
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data, error } = await userClient.auth.getClaims(token);
  if (error || !data?.claims) throw new Error("Unauthorized");
  return { id: data.claims.sub as string, email: data.claims.email as string };
}

function getAdminClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return createClient(supabaseUrl, serviceKey);
}

async function fetchWithFallback(url: string, tonapiHeaders: Record<string, string>, tonapiKey: string) {
  let res = await fetch(url, { headers: tonapiHeaders });
  if (!res.ok && tonapiKey) {
    const errText = await res.text();
    console.warn("[fetchWithFallback] Auth request failed, retrying without auth:", errText);
    res = await fetch(url);
  }
  return res;
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  _corsHeaders = corsHeaders;
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { action, ...params } = body;
    const tonapiKey = Deno.env.get("TONAPI_KEY") || "";
    const tonapiHeaders: Record<string, string> = {};
    if (tonapiKey) {
      tonapiHeaders["Authorization"] = `Bearer ${tonapiKey}`;
    }
    console.log("[init] TONAPI_KEY present:", !!tonapiKey, "length:", tonapiKey.length);

    switch (action) {
      // ── Public: get current TON/USD price ──
      case "get_price": {
        console.log("[get_price] Fetching TON/USD rate (cached)");
        const tonPriceUsd = await getCachedTonPrice(tonapiHeaders, tonapiKey);
        if (!tonPriceUsd) throw new Error("Failed to fetch TON price");
        console.log("[get_price] TON/USD:", tonPriceUsd);
        return respond({ tonPriceUsd });
      }

      // ── Public: get user's USDT Jetton wallet info ──
      case "get_jetton_info": {
        const { wallet_address } = params;
        if (!wallet_address) return respond({ error: "wallet_address required" }, 400);

        console.log("[get_jetton_info] Fetching for:", wallet_address);
        const res = await fetchWithFallback(
          `https://tonapi.io/v2/accounts/${encodeURIComponent(wallet_address)}/jettons/${encodeURIComponent(USDT_MASTER)}`,
          tonapiHeaders,
          tonapiKey
        );

        if (!res.ok) {
          console.log("[get_jetton_info] No USDT found for wallet");
          await res.text();
          return respond({ balance: 0, jettonWalletAddress: null });
        }

        const data = await res.json();
        const balance = parseInt(data.balance || "0") / 1_000_000;
        const jettonWalletAddress = data.wallet_address?.address || null;
        console.log("[get_jetton_info] Balance:", balance, "Jetton wallet:", jettonWalletAddress);
        return respond({ balance, jettonWalletAddress });
      }

      // ── Authenticated: create a pending payment record ──
      case "create_payment": {
        const user = await getAuthenticatedUser(req);
        const { transaction_id, payment_token, amount_token, wallet_address, subscription_days } = params;

        if (!transaction_id || !payment_token || !amount_token || !wallet_address) {
          return respond({ error: "Missing required fields" }, 400);
        }

        // Validate wallet_address format (TON addresses: base64url, 48 chars or raw hex)
        if (typeof wallet_address !== "string" || !/^[A-Za-z0-9_-]{48}$|^-?[0-9]+:[a-fA-F0-9]{64}$/.test(wallet_address)) {
          return respond({ error: "Invalid wallet address format" }, 400);
        }

        // Strict validation on transaction_id format
        if (typeof transaction_id !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(transaction_id)) {
          console.warn("[create_payment] Invalid transaction_id format:", typeof transaction_id);
          return respond({ error: "Invalid transaction_id format. Must be 8-64 alphanumeric characters, hyphens, or underscores." }, 400);
        }

        // Validate payment_token
        if (!["TON", "USDT"].includes(payment_token)) {
          return respond({ error: "Invalid payment_token" }, 400);
        }

        // Validate amount_token is a positive number with a max cap
        if (typeof amount_token !== "number" || amount_token <= 0 || !isFinite(amount_token) || amount_token > 10000) {
          return respond({ error: "Invalid amount_token" }, 400);
        }

        const days = subscription_days && Number(subscription_days) > 0 ? Number(subscription_days) : 30;

        const admin = getAdminClient();

        // Server-side price validation — fetch admin-configured prices
        const MAX_DISCOUNT_FACTOR = 0.70; // 30% max discount cap
        let monthlyPriceUsd = 9.99; // fallback
        let yearlyPriceUsd = 107.89; // fallback
        try {
          const { data: adminSettings } = await admin.from("admin_settings").select("pro_discounted_price_usd, pro_yearly_price_usd").limit(1).maybeSingle();
          if (adminSettings) {
            monthlyPriceUsd = adminSettings.pro_discounted_price_usd;
            yearlyPriceUsd = adminSettings.pro_yearly_price_usd;
            console.log("[create_payment] Using admin prices:", { monthlyPriceUsd, yearlyPriceUsd });
          } else {
            console.warn("[create_payment] No admin_settings found, using hardcoded fallback prices");
          }
        } catch (e) {
          console.warn("[create_payment] Failed to fetch admin_settings, using fallback:", e);
        }
        const expectedUsd: Record<number, number> = { 30: monthlyPriceUsd, 365: yearlyPriceUsd };
        const baseUsd = expectedUsd[days];
        if (!baseUsd) {
          return respond({ error: "Invalid subscription duration" }, 400);
        }
        // Allow up to 30% max discount with 5% tolerance
        const minUsd = baseUsd * MAX_DISCOUNT_FACTOR * 0.95;
        const maxUsd = baseUsd * 1.05; // 5% tolerance above base price

        let computedAmountUsd: number;
        if (payment_token === "USDT") {
          // USDT is 1:1 with USD, validate directly
          if (amount_token < minUsd || amount_token > maxUsd) {
            console.warn("[create_payment] USDT price mismatch:", { days, amount_token, minUsd, maxUsd });
            return respond({ error: "Invalid payment amount for selected subscription" }, 400);
          }
          computedAmountUsd = amount_token;
        } else {
          // TON — use cached price to validate
          const tonPriceUsd = await getCachedTonPrice(tonapiHeaders, tonapiKey);
          if (!tonPriceUsd || tonPriceUsd <= 0) {
            return respond({ error: "Failed to get TON price" }, 500);
          }
          const amountUsd = amount_token * tonPriceUsd;
          if (amountUsd < minUsd || amountUsd > maxUsd) {
            console.warn("[create_payment] TON price mismatch:", { days, amount_token, amountUsd, minUsd, maxUsd });
            return respond({ error: "Invalid payment amount for selected subscription" }, 400);
          }
          computedAmountUsd = amountUsd;
        }
        console.log("[create_payment] User:", user.id, "TxID:", transaction_id, "Days:", days, "USD:", computedAmountUsd);

        // Check for duplicate transaction_id before insert
        const { data: existingTx } = await admin
          .from("subscription_payments")
          .select("id")
          .eq("transaction_id", transaction_id)
          .maybeSingle();

        if (existingTx) {
          return respond({ error: "Transaction ID already used" }, 400);
        }

        const { data, error } = await admin
          .from("subscription_payments")
          .insert({
            user_id: user.id,
            transaction_id,
            payment_token,
            amount_token,
            amount_usd: Math.round(computedAmountUsd * 100) / 100,
            wallet_address,
            subscription_days: days,
            status: "pending",
          })
          .select("id")
          .single();

        if (error) {
          console.error("[create_payment] DB error:", error);
          throw new Error("Failed to create payment record");
        }

        console.log("[create_payment] Created payment:", data.id);
        return respond({ paymentId: data.id });
      }

      // ── Authenticated: verify payment on-chain and activate Pro ──
      case "verify_payment": {
        const user = await getAuthenticatedUser(req);
        const { payment_id } = params;
        if (!payment_id) return respond({ error: "payment_id required" }, 400);

        const admin = getAdminClient();

        const { data: payment, error: payErr } = await admin
          .from("subscription_payments")
          .select("*")
          .eq("id", payment_id)
          .eq("user_id", user.id)
          .single();

        if (payErr || !payment) {
          console.error("[verify_payment] Payment not found:", payErr);
          return respond({ verified: false, error: "Payment not found" });
        }

        if (payment.status === "confirmed") {
          console.log("[verify_payment] Already confirmed:", payment_id);
          return respond({ verified: true });
        }

        // Build expected comment based on subscription_days
        const subDays = payment.subscription_days || 30;
        const commentLabel = subDays >= 365 ? "Pro 12-months" : "Pro 1-month";
        const expectedComment = `NexusFlow - ${commentLabel} ${payment.transaction_id}`;
        console.log("[verify_payment] Looking for comment:", expectedComment);

        const res = await fetchWithFallback(
          `https://tonapi.io/v2/accounts/${encodeURIComponent(TREASURY_WALLET)}/events?limit=50`,
          tonapiHeaders,
          tonapiKey
        );

        if (!res.ok) {
          const text = await res.text();
          console.error("[verify_payment] tonapi events error:", text);
          return respond({ verified: false, error: "Failed to query blockchain" });
        }

        const eventsData = await res.json();
        let verified = false;
        let txHash: string | null = null;

        for (const event of eventsData.events || []) {
          for (const act of event.actions || []) {
            if (payment.payment_token === "TON" && act.type === "TonTransfer") {
              if (act.TonTransfer?.comment === expectedComment) {
                verified = true;
                txHash = event.event_id;
              }
            }
            if (payment.payment_token === "USDT" && act.type === "JettonTransfer") {
              if (act.JettonTransfer?.comment === expectedComment) {
                verified = true;
                txHash = event.event_id;
              }
            }
            if (verified) break;
          }
          if (verified) break;
        }

        if (!verified) {
          console.log("[verify_payment] Transaction not found yet");
          return respond({ verified: false });
        }

        console.log("[verify_payment] ✓ Verified! TxHash:", txHash);

        // Atomic update: only confirm if still pending (prevents race condition / double-grant)
        const { data: confirmedPayment, error: confirmErr } = await admin
          .from("subscription_payments")
          .update({
            status: "confirmed",
            confirmed_at: new Date().toISOString(),
            transaction_hash: txHash,
          })
          .eq("id", payment_id)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();

        if (confirmErr || !confirmedPayment) {
          console.log("[verify_payment] Payment already confirmed by another request, skipping duplicate grant");
          return respond({ verified: true });
        }

        // Calculate new expiry (extend from current expiry if still active)
        const { data: profile } = await admin
          .from("profiles")
          .select("subscription_expires_at")
          .eq("user_id", user.id)
          .single();

        const now = new Date();
        const currentExpiry = profile?.subscription_expires_at
          ? new Date(profile.subscription_expires_at)
          : null;
        const startDate =
          currentExpiry && currentExpiry > now ? currentExpiry : now;
        const newExpiry = new Date(startDate);
        newExpiry.setDate(newExpiry.getDate() + subDays);

        await admin
          .from("profiles")
          .update({
            subscription_tier: "pro",
            subscription_expires_at: newExpiry.toISOString(),
            last_payment_wallet: payment.wallet_address,
            renewal_reminder_sent: false,
            subscription_cancelled: false,
          })
          .eq("user_id", user.id);

        console.log("[verify_payment] Pro activated until:", newExpiry.toISOString());

        // Trigger referral reward logic (fire-and-forget)
        try {
          const referralRes = await fetch(
            `${Deno.env.get("SUPABASE_URL")}/functions/v1/referral-api`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
              },
              body: JSON.stringify({ action: "on_pro_purchase", buyer_user_id: user.id }),
            }
          );
          const referralData = await referralRes.json();
          console.log("[verify_payment] Referral reward result:", referralData);
        } catch (refErr) {
          console.warn("[verify_payment] Referral reward call failed (non-blocking):", refErr);
        }

        // Mark first_pro_discount_used if applicable
        await admin
          .from("profiles")
          .update({ first_pro_discount_used: true })
          .eq("user_id", user.id)
          .eq("first_pro_discount_used", false);

        return respond({ verified: true, expiresAt: newExpiry.toISOString() });
      }

      // ── Authenticated: check Teddie Ultimate discount eligibility ──
      case "check_teddie_discount": {
        const user = await getAuthenticatedUser(req);
        const admin = getAdminClient();

        // Always do a deep ownership check — the cached profile flag may be stale
        // (e.g. user disconnected all wallets but flag was never reset)
        const { data: profile } = await admin
          .from("profiles")
          .select("has_teddie_ultimate")
          .eq("user_id", user.id)
          .single();

        // ── Deep check 1: on-chain cached_assets for linked wallets ──
        const TEDDIE_COLLECTION = "EQA-6lNbJCoOt4s3fKL7lhQCX2IndvCDY5BnrOIbqOJl5VSo";
        const TEDDIE_GOODIES_COLLECTION_ID = "2c58625f-2edc-4a9b-a91d-2a8d1194ab62";

        const { data: linkedWallets } = await admin
          .from("wallets")
          .select("id")
          .eq("user_id", user.id)
          .eq("connection_type", "linked");

        if (linkedWallets && linkedWallets.length > 0) {
          const walletIds = linkedWallets.map((w: any) => w.id);
          const { data: assets } = await admin
            .from("cached_assets")
            .select("id, asset_metadata")
            .in("wallet_id", walletIds)
            .eq("asset_type", "nft");

          const foundOnChain = (assets || []).some((a: any) => {
            const meta = a.asset_metadata || {};
            return meta.collectionAddress === TEDDIE_COLLECTION;
          });

          if (foundOnChain) {
            await admin.from("profiles").update({ has_teddie_ultimate: true }).eq("user_id", user.id);
            return respond({ hasTeddieDiscount: true });
          }
        }

        // ── Deep check 2: Goodies accounts (NFT + off-chain assets) ──
        try {
          const { data: adminSettings } = await admin
            .from("admin_settings")
            .select("goodies_environment")
            .limit(1)
            .maybeSingle();
          const isProd = adminSettings?.goodies_environment === "production";
          const goodiesBase = isProd
            ? "https://api-goodies.cleeviox.com"
            : "https://api.bazaar-marketplace.devel.cleevio.dev";
          const goodiesClientId = Deno.env.get(isProd ? "GOODIES_PROD_CLIENT_ID" : "GOODIES_CLIENT_ID") || "";
          const goodiesClientSecret = Deno.env.get(isProd ? "GOODIES_PROD_CLIENT_SECRET" : "GOODIES_CLIENT_SECRET") || "";

          const { data: telegramAccounts } = await admin
            .from("telegram_accounts")
            .select("id, goodies_access_token, goodies_refresh_token, goodies_token_expires_at")
            .eq("user_id", user.id)
            .not("goodies_access_token", "is", null);

          for (const account of telegramAccounts || []) {
            let token = account.goodies_access_token;
            // Refresh if expired
            if (account.goodies_token_expires_at && new Date(account.goodies_token_expires_at).getTime() < Date.now() + 60_000) {
              if (account.goodies_refresh_token) {
                try {
                  const refreshRes = await fetch(`${goodiesBase}/oauth/token`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      grantType: "refresh_token",
                      refreshToken: account.goodies_refresh_token,
                      clientId: goodiesClientId,
                      clientSecret: goodiesClientSecret,
                    }),
                  });
                  if (refreshRes.ok) {
                    const refreshData = await refreshRes.json();
                    token = refreshData.accessToken;
                    await admin.from("telegram_accounts").update({
                      goodies_access_token: refreshData.accessToken,
                      goodies_refresh_token: refreshData.refreshToken,
                      goodies_token_expires_at: new Date(Date.now() + (refreshData.expiresIn || 3600) * 1000).toISOString(),
                    }).eq("id", account.id);
                  } else { continue; }
                } catch { continue; }
              } else { continue; }
            }
            if (!token) continue;

            // Check external NFTs + unwrapped packs + blindboxes for Teddie collection
            const checkEndpoints = [
              `${goodiesBase}/workshop/external-nfts`,
              `${goodiesBase}/packs/unwrapped`,
              `${goodiesBase}/packs/blindboxes`,
            ];

            /** Check all possible nested locations for the Teddie collection ID */
            const hasTeddieCollection = (item: any): boolean => {
              const TCID = TEDDIE_GOODIES_COLLECTION_ID;
              return (
                item.collectionId === TCID ||
                item.collection_id === TCID ||
                item.externalCollectionId === TCID ||
                item.metadata?.collectionId === TCID ||
                item.metadata?.collection_id === TCID ||
                item.externalCollection?.id === TCID ||
                // Nested in unwrapped/nft sub-objects (packs/blindboxes)
                item.unwrapped?.collectionId === TCID ||
                item.unwrapped?.collection_id === TCID ||
                item.nft?.collectionId === TCID ||
                item.nft?.collection_id === TCID ||
                item.nft?.collection?.id === TCID
              );
            };

            for (const endpoint of checkEndpoints) {
              try {
                const res = await fetch(endpoint, {
                  headers: { Authorization: `Bearer ${token}` },
                  signal: AbortSignal.timeout(10_000),
                });
                if (!res.ok) continue;
                const raw = await res.json();
                const items = Array.isArray(raw) ? raw : Object.values(raw).find(Array.isArray) || [];
                const found = (items as any[]).some(hasTeddieCollection);
                if (found) {
                  console.log("[check_teddie_discount] Found Teddie in Goodies endpoint:", endpoint);
                  await admin.from("profiles").update({ has_teddie_ultimate: true }).eq("user_id", user.id);
                  return respond({ hasTeddieDiscount: true });
                }
              } catch { /* continue to next endpoint */ }
            }
          }
        } catch (err) {
          console.warn("[check_teddie_discount] Goodies check failed:", err);
        }

        // Not found anywhere — reset the flag
        if ((profile as any)?.has_teddie_ultimate) {
          await admin.from("profiles").update({ has_teddie_ultimate: false }).eq("user_id", user.id);
        }
        return respond({ hasTeddieDiscount: false });
      }

      default:
        return respond({ error: "Invalid action" }, 400);
    }
  } catch (error) {
    console.error("[verify-subscription-payment] Error:", error);
    return respond({ error: "An error occurred. Please try again later." }, 500);
  }
});
