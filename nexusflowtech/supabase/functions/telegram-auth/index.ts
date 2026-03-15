import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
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

interface TelegramAuthData {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) {
    out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return out === 0;
}

async function sha256Bytes(data: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", data.buffer as ArrayBuffer);
  return new Uint8Array(digest);
}

async function hmacSha256(keyBytes: Uint8Array, message: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return new Uint8Array(sig);
}

async function verifyTelegramAuth(authData: TelegramAuthData, botToken: string) {
  const { hash, ...rest } = authData;

  const checkString = Object.entries(rest)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join("\n");

  // Telegram Login Widget verification (https://core.telegram.org/widgets/login)
  // secret_key = sha256(bot_token)
  // hash = hex(hmac_sha256(secret_key, data_check_string))
  const secretKey = await sha256Bytes(encoder.encode(botToken));
  const calculated = toHex(await hmacSha256(secretKey, checkString));

  if (!timingSafeEqualHex(calculated, hash)) return false;

  // Allow 1 day
  const now = Math.floor(Date.now() / 1000);
  if (now - authData.auth_date > 86400) return false;

  return true;
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method === "GET") {
    // ... keep existing code (GET handler for checking bot config)
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    const botName = Deno.env.get("VITE_TELEGRAM_BOT_NAME");

    if (!botToken || !botName) {
      return new Response(
        JSON.stringify({
          setup_required: true,
          bot_name: botName ?? null,
          error:
            "Telegram authentication is not configured. Please set up TELEGRAM_BOT_TOKEN and VITE_TELEGRAM_BOT_NAME.",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    return new Response(
      JSON.stringify({ setup_required: false, bot_name: botName }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!botToken) {
      console.error("TELEGRAM_BOT_TOKEN is not configured");
      return new Response(
        JSON.stringify({
          error:
            "Telegram authentication is not configured. Please set up TELEGRAM_BOT_TOKEN.",
          setup_required: true,
        }),
        {
          status: 503,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("Backend env is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
      return new Response(
        JSON.stringify({ error: "Backend is not configured." }),
        {
          status: 503,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authData = (await req.json()) as Partial<TelegramAuthData>;

    if (
      typeof authData?.id !== "number" ||
      typeof authData?.first_name !== "string" ||
      typeof authData?.auth_date !== "number" ||
      typeof authData?.hash !== "string"
    ) {
      return new Response(
        JSON.stringify({ error: "Invalid Telegram payload" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const isValid = await verifyTelegramAuth(authData as TelegramAuthData, botToken);
    if (!isValid) {
      return new Response(
        JSON.stringify({ error: "Invalid Telegram authentication data" }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const telegramId = String(authData.id);
    const fallbackEmail = `telegram_${telegramId}@nexusflow.app`;

    let appOrigin: string | null = req.headers.get("origin");
    if (!appOrigin) {
      const referer = req.headers.get("referer");
      if (referer) {
        try {
          appOrigin = new URL(referer).origin;
        } catch {
          // ignore
        }
      }
    }
    const redirectTo = appOrigin ? `${appOrigin}/dashboard` : undefined;

    // Check if this Telegram identity is already linked to an existing account
    let email = fallbackEmail;

    const resolveEmailFromUserId = async (userId: string): Promise<string | null> => {
      const { data: linkedUser, error: linkedUserError } = await supabase.auth.admin.getUserById(userId);
      if (linkedUserError) {
        console.warn(`[telegram-auth] Failed to fetch linked user ${userId}:`, linkedUserError.message);
        return null;
      }
      return linkedUser?.user?.email ?? null;
    };

    const { data: linkedByTelegramId } = await supabase
      .from("telegram_accounts")
      .select("user_id")
      .eq("telegram_id", telegramId)
      .order("linked_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (linkedByTelegramId?.user_id) {
      const linkedEmail = await resolveEmailFromUserId(linkedByTelegramId.user_id);
      if (linkedEmail) {
        console.log(`[telegram-auth] Found linked account for TG ${telegramId} -> ${linkedEmail}`);
        email = linkedEmail;
      }
    } else if (authData.username) {
      const { data: usernameMatches, error: usernameMatchesError } = await supabase
        .from("telegram_accounts")
        .select("user_id, is_primary, linked_at")
        .eq("telegram_username", authData.username)
        .order("is_primary", { ascending: false })
        .order("linked_at", { ascending: false })
        .limit(10);

      if (usernameMatchesError) {
        console.warn(`[telegram-auth] Username lookup failed for @${authData.username}:`, usernameMatchesError.message);
      } else if (usernameMatches?.length) {
        let resolvedEmail: string | null = null;

        for (const match of usernameMatches) {
          const candidateEmail = await resolveEmailFromUserId(match.user_id);
          if (!candidateEmail) continue;

          if (!resolvedEmail) {
            resolvedEmail = candidateEmail;
          }

          // Prefer a non-telegram synthetic email when username collisions exist.
          if (!/^telegram_\d+@nexusflow\.app$/i.test(candidateEmail)) {
            resolvedEmail = candidateEmail;
            break;
          }
        }

        if (resolvedEmail) {
          console.log(`[telegram-auth] Resolved linked account by username @${authData.username} -> ${resolvedEmail}`);
          email = resolvedEmail;
        }
      }
    }

    // 1) Try generating a magic link (works for existing users)
    const { data: linkData1, error: linkErr1 } = await supabase.auth.admin.generateLink(
      redirectTo
        ? { type: "magiclink", email, options: { redirectTo } }
        : { type: "magiclink", email },
    );

    // 2) If user doesn't exist yet, create them (only for fallback telegram email)
    let linkData = linkData1;
    if (linkErr1 || !linkData1?.properties?.action_link) {
      if (email !== fallbackEmail) {
        // The linked user's real email should exist — if magic link failed, it's a real error
        console.error(`[telegram-auth] Magic link failed for linked email ${email}:`, linkErr1);
        throw linkErr1 ?? new Error("Failed to generate magic link for linked account");
      }
      const password = crypto.randomUUID();

      const { error: createError } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          telegram_id: telegramId,
          telegram_username: authData.username,
          telegram_first_name: authData.first_name,
          telegram_last_name: authData.last_name,
          telegram_photo_url: authData.photo_url,
        },
      });

      // If it already exists (race), we can still proceed to generate a link.
      if (createError && !String(createError.message).toLowerCase().includes("already")) {
        console.error("Error creating user:", createError);
        throw createError;
      }

      const { data: linkData2, error: linkErr2 } = await supabase.auth.admin.generateLink(
        redirectTo
          ? { type: "magiclink", email, options: { redirectTo } }
          : { type: "magiclink", email },
      );
      if (linkErr2 || !linkData2?.properties?.action_link) {
        console.error("Error generating magic link:", linkErr2);
        throw linkErr2 ?? new Error("Failed to generate magic link");
      }

      linkData = linkData2;
    }

    const user = linkData.user;

    // Best-effort: ensure a profile row exists; only fill null fields on existing profiles
    if (user?.id) {
      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id, display_name, avatar_url")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!existingProfile) {
        await supabase.from("profiles").insert({
          user_id: user.id,
          display_name:
            authData.first_name + (authData.last_name ? ` ${authData.last_name}` : ""),
          avatar_url: authData.photo_url ?? null,
        });
      } else {
        const updates: Record<string, string> = {};
        if (!existingProfile.display_name) {
          updates.display_name =
            authData.first_name + (authData.last_name ? ` ${authData.last_name}` : "");
        }
        if (!existingProfile.avatar_url && authData.photo_url) {
          updates.avatar_url = authData.photo_url;
        }
        if (Object.keys(updates).length > 0) {
          await supabase.from("profiles").update(updates).eq("user_id", user.id);
        }
      }
    }

    if (!linkData?.properties?.action_link) {
      throw new Error("Failed to generate magic link: no action_link");
    }

    return new Response(
      JSON.stringify({
        success: true,
        redirect_url: linkData.properties.action_link,
        user: user
          ? {
              id: user.id,
              email: user.email,
            }
          : null,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error: unknown) {
    console.error("Telegram auth error:", error);
    return new Response(
      JSON.stringify({ error: "An error occurred. Please try again later." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

