import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PUBLISHED_ORIGIN = "https://nexusflowtech.lovable.app";
const CUSTOM_DOMAIN = "https://nexusflowtech.pro";

const GOODIES_API_BASES: Record<string, string> = {
  devel: "https://api.bazaar-marketplace.devel.cleevio.dev",
  production: "https://api-goodies.cleeviox.com",
};

async function resolveGoodiesEnv(serviceClient: any): Promise<{ apiBase: string; clientId: string; clientSecret: string; botName: string; appName: string }> {
  const { data } = await serviceClient.from("admin_settings").select("goodies_environment").limit(1).maybeSingle();
  const env = data?.goodies_environment || "devel";
  const isProd = env === "production";
  return {
    apiBase: isProd ? GOODIES_API_BASES.production : GOODIES_API_BASES.devel,
    clientId: Deno.env.get(isProd ? "GOODIES_PROD_CLIENT_ID" : "GOODIES_CLIENT_ID") || "",
    clientSecret: Deno.env.get(isProd ? "GOODIES_PROD_CLIENT_SECRET" : "GOODIES_CLIENT_SECRET") || "",
    botName: Deno.env.get(isProd ? "GOODIES_PROD_BOT_NAME" : "GOODIES_BOT_NAME") || "",
    appName: Deno.env.get(isProd ? "GOODIES_PROD_APP_NAME" : "GOODIES_APP_NAME") || "",
  };
}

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

// Base58 alphabet (Bitcoin)
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Encode(bytes: Uint8Array): string {
  const digits: number[] = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  // Leading zeros
  let output = "";
  for (const byte of bytes) {
    if (byte === 0) output += BASE58_ALPHABET[0];
    else break;
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    output += BASE58_ALPHABET[digits[i]];
  }
  return output;
}

function generateState(): string {
  const arr = new Uint8Array(24);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Base64url encode (no padding, URL-safe)
function base64UrlEncode(str: string): string {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  const binString = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  return btoa(binString).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Helper: return HTTP 200 with JSON error payload so supabase.functions.invoke() can relay it */
function jsonError(corsHeaders: Record<string, string>, error: string) {
  return new Response(JSON.stringify({ error }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { action, telegramAccountId, code, state, isTMA } = await req.json();

    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // For exchange_code, authenticate via the state parameter (one-time token)
    // For all other actions, require JWT
    let userId: string;

    if (action === "exchange_code") {
      if (!code || !state) {
        return jsonError(corsHeaders, "Missing code or state");
      }
      // Look up user_id from the state — this is the auth proof
      const { data: oauthStateLookup, error: stateLookupErr } = await serviceClient
        .from("goodies_oauth_states")
        .select("user_id")
        .eq("state", state)
        .single();

      if (stateLookupErr || !oauthStateLookup) {
        return jsonError(corsHeaders, "Invalid or expired state");
      }
      userId = oauthStateLookup.user_id;
    } else {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        return jsonError(corsHeaders, "Unauthorized");
      }

      const token = authHeader.replace("Bearer ", "");
      const supabase = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } }
      );

      const { data: claimsData, error: claimsError } = await supabase.auth.getClaims(token);
      if (claimsError || !claimsData?.claims) {
        return jsonError(corsHeaders, "Unauthorized");
      }
      userId = claimsData.claims.sub as string;
    }

    // Resolve Goodies environment dynamically from admin settings
    const goodiesEnv = await resolveGoodiesEnv(serviceClient);
    const GOODIES_API_BASE = goodiesEnv.apiBase;

    if (action === "start_oauth") {
      const clientId = goodiesEnv.clientId;
      const botName = goodiesEnv.botName.replace(/^@/, "");
      const appName = goodiesEnv.appName;
      // Derive redirect URI from request origin so callback lands on the same domain the user is on
      const origin = req.headers.get("origin") || CUSTOM_DOMAIN;
      const redirectUri = `${origin}/goodies/callback`;

      if (!clientId || !botName || !appName) {
        return jsonError(corsHeaders, "Goodies OAuth not configured");
      }

      // --- Rate-limit start_oauth (max 10 per user per 10 min) ---
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { count: recentCount, error: countErr } = await serviceClient
        .from("goodies_oauth_states")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", tenMinutesAgo);

      if (!countErr && (recentCount ?? 0) >= 10) {
        return jsonError(corsHeaders, "You've reached the account linking limit. Please try again in 10 minutes.");
      }

      let accountId = telegramAccountId;

      if (accountId) {
        // Verify the telegram account belongs to this user
        const { data: account, error: accErr } = await supabase
          .from("telegram_accounts")
          .select("id")
          .eq("id", accountId)
          .eq("user_id", userId)
          .single();

        if (accErr || !account) {
          return jsonError(corsHeaders, "Account not found");
        }
      } else {
        // --- Clean up orphaned placeholders before creating a new one ---
        const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
        await serviceClient
          .from("telegram_accounts")
          .delete()
          .eq("user_id", userId)
          .like("telegram_id", "goodies_%")
          .is("goodies_access_token", null)
          .lt("linked_at", thirtyMinutesAgo);

        // No existing account — create a placeholder record for this OAuth flow
        const placeholderId = `goodies_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
        const { data: newAccount, error: insertErr } = await serviceClient
          .from("telegram_accounts")
          .insert({
            user_id: userId,
            telegram_id: placeholderId,
            telegram_first_name: "Goodies User",
            is_primary: false,
          })
          .select("id")
          .single();

        if (insertErr || !newAccount) {
          console.error("Failed to create placeholder account:", insertErr);
          return jsonError(corsHeaders, "Failed to initiate OAuth");
        }
        accountId = newAccount.id;
      }

      // --- Clean up stale OAuth states before inserting new one ---
      await serviceClient
        .from("goodies_oauth_states")
        .delete()
        .eq("telegram_account_id", accountId)
        .eq("user_id", userId);

      const oauthState = generateState();

      const { error: stateErr } = await serviceClient
        .from("goodies_oauth_states")
        .insert({
          user_id: userId,
          telegram_account_id: accountId,
          state: oauthState,
          redirect_uri: redirectUri,
          is_tma: !!isTMA,
        });

      if (stateErr) {
        console.error("Failed to store oauth state:", stateErr);
        return jsonError(corsHeaders, "Failed to initiate OAuth");
      }

      // Build startapp payload
      const redirectUriBase64Url = base64UrlEncode(redirectUri);
      const payload = `oauth:${clientId}|${redirectUriBase64Url}|${oauthState}`;
      const encoder = new TextEncoder();
      const startapp = base58Encode(encoder.encode(payload));

      const url = `https://t.me/${botName}/${appName}?startapp=${startapp}`;

      return new Response(JSON.stringify({ url }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "exchange_code") {
      // code/state already validated and userId resolved from state lookup above

      const { data: oauthState, error: stateErr } = await serviceClient
        .from("goodies_oauth_states")
        .select("*")
        .eq("state", state)
        .eq("user_id", userId)
        .single();

      if (stateErr || !oauthState) {
        return jsonError(corsHeaders, "Invalid or expired state");
      }

      // Check expiry
      if (new Date(oauthState.expires_at) < new Date()) {
        await serviceClient.from("goodies_oauth_states").delete().eq("id", oauthState.id);
        return jsonError(corsHeaders, "OAuth state expired. Please try linking again.");
      }

      // Exchange code for tokens
      const clientId = goodiesEnv.clientId;
      const clientSecret = goodiesEnv.clientSecret;
      // Use the redirect URI stored during start_oauth for consistency across browsers
      const redirectUri = oauthState.redirect_uri || `${req.headers.get("origin") || CUSTOM_DOMAIN}/goodies/callback`;

      const tokenRes = await fetch(`${GOODIES_API_BASE}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grantType: "authorization_code",
          code,
          clientId,
          clientSecret,
          redirectUri,
        }),
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        console.error("Token exchange failed:", tokenRes.status, errText);
        return jsonError(corsHeaders, "Token exchange failed. Please try linking again.");
      }

      const tokenData = await tokenRes.json();
      // Task 1: Sensitive token logs removed
      const expiresAt = new Date(Date.now() + (tokenData.expiresIn || 3600) * 1000).toISOString();

      // Try to get user display name from multiple sources
      let goodiesDisplayName: string | null = null;

      // 1. Check if token response itself contains user info
      goodiesDisplayName = tokenData.telegramUsername || tokenData.username || tokenData.displayName || tokenData.user?.username || tokenData.user?.telegramUsername || null;

      // 2. Try /wallets/info endpoint
      if (!goodiesDisplayName) {
        try {
          const walletInfoRes = await fetch(`${GOODIES_API_BASE}/wallets/info`, {
            headers: { Authorization: `Bearer ${tokenData.accessToken}` },
          });
          if (walletInfoRes.ok) {
            const walletInfo = await walletInfoRes.json();
            goodiesDisplayName = walletInfo.telegramUsername || walletInfo.username || walletInfo.displayName || null;
          }
        } catch (e) {
          console.error("Failed to fetch /wallets/info:", e);
        }
      }

      // 3. Try /users/me endpoint as fallback
      if (!goodiesDisplayName) {
        try {
          const userMeRes = await fetch(`${GOODIES_API_BASE}/users/me`, {
            headers: { Authorization: `Bearer ${tokenData.accessToken}` },
          });
          if (userMeRes.ok) {
            const userMe = await userMeRes.json();
            goodiesDisplayName = userMe.telegramUsername || userMe.username || userMe.displayName || userMe.name || null;
          }
        } catch (e) {
          console.error("Failed to fetch /users/me:", e);
        }
      }

      // 4. Try /profile endpoint as another fallback
      if (!goodiesDisplayName) {
        try {
          const profileRes = await fetch(`${GOODIES_API_BASE}/profile`, {
            headers: { Authorization: `Bearer ${tokenData.accessToken}` },
          });
          if (profileRes.ok) {
            const profileData = await profileRes.json();
            goodiesDisplayName = profileData.telegramUsername || profileData.username || profileData.displayName || profileData.name || null;
          }
        } catch (e) {
          console.error("Failed to fetch /profile:", e);
        }
      }

      // Build update payload
      const updatePayload: Record<string, unknown> = {
        goodies_access_token: tokenData.accessToken,
        goodies_refresh_token: tokenData.refreshToken,
        goodies_token_expires_at: expiresAt,
      };

      // If we got a display name and the account still has the placeholder name, update it
      if (goodiesDisplayName) {
        updatePayload.telegram_username = goodiesDisplayName;
        updatePayload.telegram_first_name = goodiesDisplayName;
      }

      // Store tokens in telegram_accounts
      const { error: updateErr } = await serviceClient
        .from("telegram_accounts")
        .update(updatePayload)
        .eq("id", oauthState.telegram_account_id)
        .eq("user_id", userId);

      if (updateErr) {
        console.error("Failed to store tokens:", updateErr);
        return jsonError(corsHeaders, "Failed to store tokens");
      }

      // Auto-set as primary if this is the first linked goodies account
      const { data: allAccounts } = await serviceClient
        .from("telegram_accounts")
        .select("id, is_primary, goodies_access_token")
        .eq("user_id", userId);

      const connectedAccounts = (allAccounts || []).filter(
        (a: Record<string, unknown>) => a.goodies_access_token !== null
      );
      const hasPrimary = connectedAccounts.some((a: Record<string, unknown>) => a.is_primary);

      if (!hasPrimary && connectedAccounts.length > 0) {
        await serviceClient
          .from("telegram_accounts")
          .update({ is_primary: true })
          .eq("id", oauthState.telegram_account_id);
      }

      // Clean up state
      await serviceClient.from("goodies_oauth_states").delete().eq("id", oauthState.id);

      // If initiated from TMA, return a deep link to reopen the NexusFlow mini app fresh
      const responsePayload: Record<string, unknown> = { success: true };
      if (oauthState.is_tma) {
        const nexusBotName = (
          Deno.env.get("VITE_TELEGRAM_BOT_NAME") || goodiesEnv.botName || ""
        ).replace(/^@/, "");
        const nexusAppName = Deno.env.get("NEXUSFLOW_TMA_APP_NAME") || goodiesEnv.appName || "";
        if (nexusBotName && nexusAppName) {
          responsePayload.tmaReturnUrl = `https://t.me/${nexusBotName}/${nexusAppName}?startapp=refresh_${Date.now()}`;
        }
      }

      return new Response(JSON.stringify(responsePayload), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "refresh_token") {
      if (!telegramAccountId) {
        return jsonError(corsHeaders, "Missing telegramAccountId");
      }

      const { data: account, error: accErr } = await serviceClient
        .from("telegram_accounts")
        .select("goodies_refresh_token")
        .eq("id", telegramAccountId)
        .eq("user_id", userId)
        .single();

      if (accErr || !account?.goodies_refresh_token) {
        return jsonError(corsHeaders, "No refresh token available");
      }

      const clientId = goodiesEnv.clientId;
      const clientSecret = goodiesEnv.clientSecret;

      const tokenRes = await fetch(`${GOODIES_API_BASE}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grantType: "refresh_token",
          refreshToken: account.goodies_refresh_token,
          clientId,
          clientSecret,
        }),
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        console.error("Token refresh failed:", tokenRes.status, errText);
        // Clear invalid tokens with user_id guard
        await serviceClient
          .from("telegram_accounts")
          .update({
            goodies_access_token: null,
            goodies_refresh_token: null,
            goodies_token_expires_at: null,
          })
          .eq("id", telegramAccountId)
          .eq("user_id", userId);
        return jsonError(corsHeaders, "oauth_required");
      }

      const tokenData = await tokenRes.json();
      const expiresAt = new Date(Date.now() + (tokenData.expiresIn || 3600) * 1000).toISOString();

      await serviceClient
        .from("telegram_accounts")
        .update({
          goodies_access_token: tokenData.accessToken,
          goodies_refresh_token: tokenData.refreshToken,
          goodies_token_expires_at: expiresAt,
        })
        .eq("id", telegramAccountId);

      return new Response(
        JSON.stringify({ accessToken: tokenData.accessToken }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return jsonError(corsHeaders, "Invalid action");
  } catch (error) {
    console.error("goodies-oauth error:", error);
    return jsonError(getCorsHeaders(req), "Internal server error");
  }
});
