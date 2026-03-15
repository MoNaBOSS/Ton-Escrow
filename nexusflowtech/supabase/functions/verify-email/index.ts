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
      "authorization, x-client-info, apikey, content-type",
  };
}

let _cors: Record<string, string> = {};

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ..._cors, "Content-Type": "application/json" },
  });
}

function getAdmin() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

function generateCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  for (let i = 0; i < 6; i++) {
    code += chars[arr[i] % chars.length];
  }
  return code;
}

async function hashCode(code: string): Promise<string> {
  const encoded = new TextEncoder().encode(code.toUpperCase());
  const buf = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function getAuthUser(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) throw new Error("Unauthorized");
  const token = authHeader.replace("Bearer ", "");
  const client = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } }
  );
  const { data, error } = await client.auth.getClaims(token);
  if (error || !data?.claims) throw new Error("Unauthorized");
  return { id: data.claims.sub as string, email: data.claims.email as string };
}

function buildVerificationEmailHtml(code: string): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:'Segoe UI',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;padding:40px 20px;">
<tr><td align="center">
<table width="100%" style="max-width:480px;background:#0a0a0f;border-radius:12px;overflow:hidden;">
  <tr><td style="padding:32px 32px 24px;text-align:center;">
    <img src="https://nexusflowtech.pro/nexusflow-icon.png" alt="NexusFlow" width="40" height="40" style="display:inline-block;margin-bottom:16px;">
    <h1 style="margin:0;font-size:22px;color:#ffffff;font-weight:600;">Verify Your Email</h1>
  </td></tr>
  <tr><td style="padding:0 32px 16px;text-align:center;">
    <p style="margin:0;font-size:15px;color:#a0a0b0;line-height:1.5;">
      Enter this code in the app to verify your account:
    </p>
  </td></tr>
  <tr><td style="padding:0 32px 24px;text-align:center;">
    <div style="display:inline-block;background:#1a1a2e;border:1px solid #2a2a4a;border-radius:8px;padding:16px 32px;">
      <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#8b5cf6;font-family:'Courier New',monospace;">${code}</span>
    </div>
  </td></tr>
  <tr><td style="padding:0 32px 32px;text-align:center;">
    <p style="margin:0;font-size:13px;color:#666680;line-height:1.5;">
      This code expires in 15 minutes.<br>
      If you didn't request this, you can safely ignore this email.
    </p>
  </td></tr>
  <tr><td style="padding:16px 32px;text-align:center;border-top:1px solid #1a1a2e;">
    <p style="margin:0;font-size:11px;color:#44445a;">
      NexusFlow &mdash; TON NFT Portfolio Manager
    </p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

async function enqueueVerificationEmail(admin: ReturnType<typeof getAdmin>, email: string, code: string) {
  const html = buildVerificationEmailHtml(code);
  const messageId = crypto.randomUUID();

  const { error } = await admin.rpc("enqueue_email", {
    queue_name: "transactional_emails",
    payload: {
      message_id: messageId,
      to: email,
      from: "NexusFlow <noreply@notify.nexusflowtech.pro>",
      sender_domain: "notify.nexusflowtech.pro",
      subject: `${code} — NexusFlow Email Verification`,
      html,
      text: `Your NexusFlow verification code is: ${code}\n\nThis code expires in 15 minutes.`,
      purpose: "transactional",
      label: "email_verification",
      queued_at: new Date().toISOString(),
    },
  });

  if (error) {
    console.error("[verify-email] Failed to enqueue email:", error);
    throw new Error("Failed to send verification email");
  }

  console.log(`[verify-email] Verification email enqueued for ${email} (message_id: ${messageId})`);
}

Deno.serve(async (req) => {
  _cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: _cors });

  try {
    const { action, ...params } = await req.json();
    const admin = getAdmin();

    switch (action) {
      case "send_code": {
        const user = await getAuthUser(req);

        // Check if already verified
        const { data: profile } = await admin
          .from("profiles")
          .select("email_verified")
          .eq("user_id", user.id)
          .single();

        if (profile?.email_verified) {
          return respond({ success: true, already_verified: true });
        }

        // Rate limit: 1 code per 5 minutes
        const { data: recent } = await admin
          .from("email_verification_codes")
          .select("created_at")
          .eq("user_id", user.id)
          .is("verified_at", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (recent) {
          const sentAt = new Date(recent.created_at).getTime();
          const cooldown = 5 * 60 * 1000;
          const remaining = Math.ceil((sentAt + cooldown - Date.now()) / 1000);
          if (remaining > 0) {
            return respond({
              error: "Please wait before requesting a new code",
              cooldown_seconds: remaining,
            }, 429);
          }
        }

        const code = generateCode();
        const codeHash = await hashCode(code);

        // Store code
        await admin.from("email_verification_codes").insert({
          user_id: user.id,
          email: user.email,
          code_hash: codeHash,
        });

        // Send email via the queue
        await enqueueVerificationEmail(admin, user.email, code);

        return respond({ 
          success: true, 
          message: "Verification code sent to your email",
        });
      }

      case "verify_code": {
        const user = await getAuthUser(req);
        const { code } = params;

        if (!code || typeof code !== "string" || code.length !== 6) {
          return respond({ error: "Invalid code format" }, 400);
        }

        const codeHash = await hashCode(code);

        // Find matching unexpired, unverified code
        const { data: record } = await admin
          .from("email_verification_codes")
          .select("id, attempts, expires_at")
          .eq("user_id", user.id)
          .eq("code_hash", codeHash)
          .is("verified_at", null)
          .gte("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!record) {
          const { data: latest } = await admin
            .from("email_verification_codes")
            .select("id, attempts")
            .eq("user_id", user.id)
            .is("verified_at", null)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          if (latest) {
            await admin
              .from("email_verification_codes")
              .update({ attempts: latest.attempts + 1 })
              .eq("id", latest.id);

            if (latest.attempts >= 5) {
              return respond({ error: "Too many attempts. Please request a new code." }, 429);
            }
          }

          return respond({ error: "Invalid or expired code" }, 400);
        }

        // Mark as verified
        await admin
          .from("email_verification_codes")
          .update({ verified_at: new Date().toISOString() })
          .eq("id", record.id);

        // Mark profile as verified
        await admin
          .from("profiles")
          .update({ email_verified: true })
          .eq("user_id", user.id);

        console.log(`[verify-email] Email verified for user: ${user.id}`);
        return respond({ success: true, verified: true });
      }

      case "check_status": {
        const user = await getAuthUser(req);
        
        const { data: profile } = await admin
          .from("profiles")
          .select("email_verified")
          .eq("user_id", user.id)
          .single();

        const { data: recent } = await admin
          .from("email_verification_codes")
          .select("created_at")
          .eq("user_id", user.id)
          .is("verified_at", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        let cooldownSeconds = 0;
        if (recent) {
          const sentAt = new Date(recent.created_at).getTime();
          const remaining = Math.ceil((sentAt + 5 * 60 * 1000 - Date.now()) / 1000);
          if (remaining > 0) cooldownSeconds = remaining;
        }

        return respond({
          email_verified: profile?.email_verified ?? true,
          cooldown_seconds: cooldownSeconds,
        });
      }

      default:
        return respond({ error: "Invalid action" }, 400);
    }
  } catch (err) {
    console.error("[verify-email] Error:", err);
    return respond({ error: "An error occurred. Please try again later." }, 500);
  }
});
