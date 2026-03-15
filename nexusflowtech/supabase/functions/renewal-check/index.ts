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

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Authenticate: require service role key or CRON_API_KEY
  const authHeader = req.headers.get("authorization") || "";
  const apiKey = req.headers.get("x-api-key") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cronApiKey = Deno.env.get("CRON_API_KEY") || "";

  const isServiceRole = serviceRoleKey && authHeader === `Bearer ${serviceRoleKey}`;
  const isCronKey = cronApiKey && apiKey === cronApiKey;

  if (!isServiceRole && !isCronKey) {
    return new Response(
      JSON.stringify({ error: "Unauthorized" }),
      { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const telegramBotToken = Deno.env.get("TELEGRAM_BOT_TOKEN");

  if (!telegramBotToken) {
    console.error("[renewal-check] TELEGRAM_BOT_TOKEN not configured");
    return new Response(
      JSON.stringify({ error: "TELEGRAM_BOT_TOKEN not configured" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const admin = createClient(supabaseUrl, serviceKey);

  try {
    const now = new Date();
    const twentyFourHoursLater = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    console.log("[renewal-check] Checking for expiring subscriptions before:", twentyFourHoursLater.toISOString());

    // Find Pro users expiring within 24h who haven't been reminded and haven't cancelled
    const { data: expiringProfiles, error: fetchErr } = await admin
      .from("profiles")
      .select("user_id, subscription_expires_at, last_payment_wallet")
      .eq("subscription_tier", "pro")
      .eq("renewal_reminder_sent", false)
      .eq("subscription_cancelled", false)
      .lte("subscription_expires_at", twentyFourHoursLater.toISOString())
      .gt("subscription_expires_at", now.toISOString());

    if (fetchErr) {
      console.error("[renewal-check] DB error:", fetchErr);
      throw fetchErr;
    }

    const count = expiringProfiles?.length || 0;
    console.log("[renewal-check] Found", count, "expiring profiles");

    for (const profile of expiringProfiles || []) {
      console.log("[renewal-check] Processing user:", profile.user_id);

      // Get linked Telegram accounts
      const { data: telegramAccounts } = await admin
        .from("telegram_accounts")
        .select("telegram_id")
        .eq("user_id", profile.user_id)
        .eq("is_primary", true);

      // Send Telegram message to each linked account
      for (const account of telegramAccounts || []) {
        try {
          const expiryDate = new Date(profile.subscription_expires_at!);
          const hoursLeft = Math.max(
            0,
            Math.round((expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60))
          );

          const message = [
            "⚠️ <b>NexusFlow Pro Expiring Soon</b>",
            "",
            `Your Pro subscription expires in <b>${hoursLeft} hours</b>.`,
            "",
            "Renew now to keep:",
            "• Unlimited wallets & Telegram accounts",
            "• Batch NFT transfers",
            "• Batch Goodies actions queue",
            "• Pass-key security",
            "• Reduced service fees",
          ].join("\n");

          const res = await fetch(
            `https://api.telegram.org/bot${telegramBotToken}/sendMessage`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: account.telegram_id,
                text: message,
                parse_mode: "HTML",
                disable_web_page_preview: true,
                reply_markup: {
                  inline_keyboard: [[
                    { text: "💳 Renew Pro", url: "https://nexusflowtech.lovable.app/settings?tab=subscription" }
                  ]]
                },
              }),
            }
          );

          const result = await res.json();
          if (!result.ok) {
            console.error(
              `[renewal-check] Telegram API error for ${account.telegram_id}:`,
              result
            );
          } else {
            console.log(
              `[renewal-check] Sent reminder to Telegram user ${account.telegram_id}`
            );
          }
        } catch (err) {
          console.error(
            `[renewal-check] Failed to send Telegram reminder to ${account.telegram_id}:`,
            err
          );
        }
      }

      // Mark reminder as sent
      await admin
        .from("profiles")
        .update({ renewal_reminder_sent: true })
        .eq("user_id", profile.user_id);

      console.log("[renewal-check] Marked reminder sent for:", profile.user_id);
    }

    // ── Teddie Ultimate ownership verification ──────────────────────
    // Reset has_teddie_ultimate for users who no longer hold the asset
    const TEDDIE_COLLECTION = "EQA-6lNbJCoOt4s3fKL7lhQCX2IndvCDY5BnrOIbqOJl5VSo";
    const TEDDIE_GOODIES_COLLECTION_ID = "2c58625f-2edc-4a9b-a91d-2a8d1194ab62";

    let teddieResetCount = 0;
    try {
      const { data: teddieHolders } = await admin
        .from("profiles")
        .select("user_id")
        .eq("has_teddie_ultimate", true);

      console.log("[renewal-check] Teddie holders to verify:", teddieHolders?.length || 0);

      // Resolve Goodies environment once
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

      for (const holder of teddieHolders || []) {
        let stillHolds = false;

        // Check 1: on-chain via cached_assets
        const { data: linkedWallets } = await admin
          .from("wallets")
          .select("id")
          .eq("user_id", holder.user_id)
          .eq("connection_type", "linked");

        if (linkedWallets && linkedWallets.length > 0) {
          const walletIds = linkedWallets.map((w: any) => w.id);
          const { data: assets } = await admin
            .from("cached_assets")
            .select("id, asset_metadata")
            .in("wallet_id", walletIds)
            .eq("asset_type", "nft");

          stillHolds = (assets || []).some((a: any) => {
            const meta = a.asset_metadata || {};
            return meta.collectionAddress === TEDDIE_COLLECTION;
          });
        }

        // Check 2: Goodies accounts (NFTs + off-chain)
        if (!stillHolds) {
          const { data: tgAccounts } = await admin
            .from("telegram_accounts")
            .select("id, goodies_access_token, goodies_refresh_token, goodies_token_expires_at")
            .eq("user_id", holder.user_id)
            .not("goodies_access_token", "is", null);

          for (const account of tgAccounts || []) {
            if (stillHolds) break;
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

            const checkEndpoints = [
              `${goodiesBase}/workshop/external-nfts`,
              `${goodiesBase}/packs/unwrapped`,
              `${goodiesBase}/packs/blindboxes`,
            ];

            for (const endpoint of checkEndpoints) {
              if (stillHolds) break;
              try {
                const res = await fetch(endpoint, {
                  headers: { Authorization: `Bearer ${token}` },
                  signal: AbortSignal.timeout(10_000),
                });
                if (!res.ok) continue;
                const raw = await res.json();
                const items = Array.isArray(raw) ? raw : Object.values(raw).find(Array.isArray) || [];
                stillHolds = (items as any[]).some((item: any) => {
                  const TCID = TEDDIE_GOODIES_COLLECTION_ID;
                  return (
                    item.collectionId === TCID ||
                    item.collection_id === TCID ||
                    item.externalCollectionId === TCID ||
                    item.metadata?.collectionId === TCID ||
                    item.metadata?.collection_id === TCID ||
                    item.externalCollection?.id === TCID ||
                    item.unwrapped?.collectionId === TCID ||
                    item.unwrapped?.collection_id === TCID ||
                    item.nft?.collectionId === TCID ||
                    item.nft?.collection_id === TCID ||
                    item.nft?.collection?.id === TCID
                  );
                });
              } catch { /* continue */ }
            }
          }
        }

        if (!stillHolds) {
          await admin.from("profiles").update({ has_teddie_ultimate: false }).eq("user_id", holder.user_id);
          teddieResetCount++;
          console.log("[renewal-check] Reset Teddie Ultimate for user:", holder.user_id);
        }
      }
    } catch (err) {
      console.error("[renewal-check] Teddie verification error:", err);
    }

    return new Response(
      JSON.stringify({ success: true, checked: count, teddieReset: teddieResetCount }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("[renewal-check] Error:", error);
    const message = error instanceof Error ? error.message : "Internal error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
