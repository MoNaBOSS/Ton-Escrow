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

let _corsHeaders: Record<string, string> = {};

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ..._corsHeaders, "Content-Type": "application/json" },
  });
}

function getAdminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

async function getAuthenticatedUser(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) throw new Error("No authorization header");

  const token = authHeader.replace("Bearer ", "");
  const userClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } }
  );

  const { data, error } = await userClient.auth.getClaims(token);
  if (error || !data?.claims) throw new Error("Unauthorized");
  return { id: data.claims.sub as string, email: data.claims.email as string };
}

// ── Hashing helpers ──

function generateSalt(): string {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  return Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hashWithPBKDF2(passkey: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passkey),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(salt),
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hashLegacySHA256(passkey: string): Promise<string> {
  const encoder = new TextEncoder();
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(passkey));
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function parseStoredHash(stored: string): { type: "pbkdf2" | "legacy"; salt?: string; hash: string } {
  if (stored.startsWith("pbkdf2:")) {
    const parts = stored.split(":");
    return { type: "pbkdf2", salt: parts[1], hash: parts[2] };
  }
  return { type: "legacy", hash: stored };
}

async function verifyPasskey(passkey: string, stored: string): Promise<boolean> {
  const parsed = parseStoredHash(stored);
  if (parsed.type === "pbkdf2" && parsed.salt) {
    const computed = await hashWithPBKDF2(passkey, parsed.salt);
    return computed === parsed.hash;
  }
  // Legacy SHA-256 (no salt) — backward compatible
  const computed = await hashLegacySHA256(passkey);
  return computed === parsed.hash;
}

// ── Simple in-memory rate limiting ──
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MAX = 5; // max attempts per window
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(userId);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    return false;
  }

  entry.count++;
  return true;
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  _corsHeaders = corsHeaders;
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const user = await getAuthenticatedUser(req);
    const body = await req.json();
    const { action, ...params } = body;
    const admin = getAdminClient();

    switch (action) {
      // ── Set or update passkey ──
      case "set_passkey": {
        const { passkey, current_passkey } = params;

        if (!passkey || typeof passkey !== "string") {
          return respond({ error: "Passkey is required" }, 400);
        }
        if (passkey.length < 4 || passkey.length > 128) {
          return respond({ error: "Passkey must be 4-128 characters" }, 400);
        }

        // Check if user already has a passkey set
        const { data: existing } = await admin
          .from("user_security_settings")
          .select("passkey_hash")
          .eq("user_id", user.id)
          .maybeSingle();

        // If passkey already exists, verify current passkey first
        if (existing?.passkey_hash) {
          if (!current_passkey) {
            return respond({ error: "Current passkey required to change" }, 400);
          }

          if (!checkRateLimit(user.id)) {
            return respond({ error: "Too many attempts. Please wait." }, 429);
          }

          const valid = await verifyPasskey(current_passkey, existing.passkey_hash);
          if (!valid) {
            console.log("[set_passkey] Invalid current passkey for user:", user.id);
            return respond({ error: "Incorrect current passkey" }, 403);
          }
        }

        // Hash new passkey with PBKDF2 + salt
        const salt = generateSalt();
        const hash = await hashWithPBKDF2(passkey, salt);
        const storedValue = `pbkdf2:${salt}:${hash}`;

        // Ensure settings row exists
        if (!existing) {
          await admin
            .from("user_security_settings")
            .insert({ user_id: user.id, passkey_hash: storedValue, passkey_enabled: true });
        } else {
          await admin
            .from("user_security_settings")
            .update({ passkey_hash: storedValue, passkey_enabled: true })
            .eq("user_id", user.id);
        }

        console.log("[set_passkey] Passkey set for user:", user.id);
        return respond({ success: true });
      }

      // ── Verify passkey ──
      case "verify_passkey": {
        const { passkey } = params;

        if (!passkey || typeof passkey !== "string") {
          return respond({ error: "Passkey is required" }, 400);
        }

        if (!checkRateLimit(user.id)) {
          console.warn("[verify_passkey] Rate limited user:", user.id);
          return respond({ error: "Too many attempts. Please wait." }, 429);
        }

        const { data: settings } = await admin
          .from("user_security_settings")
          .select("passkey_hash, passkey_enabled")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!settings?.passkey_hash || !settings?.passkey_enabled) {
          return respond({ verified: true }); // No passkey set = always pass
        }

        const valid = await verifyPasskey(passkey, settings.passkey_hash);
        console.log("[verify_passkey] User:", user.id, "Result:", valid);
        return respond({ verified: valid });
      }

      // ── Toggle passkey enabled/disabled ──
      case "toggle_passkey": {
        const { enabled, passkey } = params;

        if (typeof enabled !== "boolean") {
          return respond({ error: "enabled (boolean) is required" }, 400);
        }

        // If disabling, require passkey verification
        if (!enabled) {
          if (!passkey) {
            return respond({ error: "Passkey required to disable" }, 400);
          }

          if (!checkRateLimit(user.id)) {
            return respond({ error: "Too many attempts. Please wait." }, 429);
          }

          const { data: settings } = await admin
            .from("user_security_settings")
            .select("passkey_hash")
            .eq("user_id", user.id)
            .maybeSingle();

          if (settings?.passkey_hash) {
            const valid = await verifyPasskey(passkey, settings.passkey_hash);
            if (!valid) {
              return respond({ error: "Incorrect passkey" }, 403);
            }
          }
        }

        // If enabling, check that a passkey hash exists
        if (enabled) {
          const { data: settings } = await admin
            .from("user_security_settings")
            .select("passkey_hash")
            .eq("user_id", user.id)
            .maybeSingle();

          if (!settings?.passkey_hash) {
            return respond({ error: "Set a passkey first before enabling" }, 400);
          }
        }

        await admin
          .from("user_security_settings")
          .update({ passkey_enabled: enabled })
          .eq("user_id", user.id);

        console.log("[toggle_passkey] User:", user.id, "Enabled:", enabled);
        return respond({ success: true, enabled });
      }

      // ── Remove passkey ──
      case "remove_passkey": {
        const { passkey } = params;

        if (!passkey) {
          return respond({ error: "Passkey required to remove" }, 400);
        }

        if (!checkRateLimit(user.id)) {
          return respond({ error: "Too many attempts. Please wait." }, 429);
        }

        const { data: settings } = await admin
          .from("user_security_settings")
          .select("passkey_hash")
          .eq("user_id", user.id)
          .maybeSingle();

        if (settings?.passkey_hash) {
          const valid = await verifyPasskey(passkey, settings.passkey_hash);
          if (!valid) {
            return respond({ error: "Incorrect passkey" }, 403);
          }
        }

        await admin
          .from("user_security_settings")
          .update({ passkey_hash: null, passkey_enabled: false })
          .eq("user_id", user.id);

        console.log("[remove_passkey] Passkey removed for user:", user.id);
        return respond({ success: true });
      }

      // ── Check if passkey is protected (no hash leak) ──
      case "check_status": {
        const { data: settings } = await admin
          .from("user_security_settings")
          .select("passkey_enabled, passkey_hash")
          .eq("user_id", user.id)
          .maybeSingle();

        return respond({
          isProtected: !!(settings?.passkey_enabled && settings?.passkey_hash),
          hasPasskey: !!settings?.passkey_hash,
          isEnabled: !!settings?.passkey_enabled,
        });
      }

      default:
        return respond({ error: "Invalid action" }, 400);
    }
  } catch (error) {
    console.error("[passkey-api] Error:", error);
    return respond({ error: "An error occurred. Please try again later." }, 500);
  }
});
