import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { timingSafeEqual } from "https://deno.land/std@0.190.0/crypto/timing_safe_equal.ts";

// Webhook endpoint called by Telegram servers - no CORS needed

serve(async (req) => {
  // No CORS needed - this is a server-to-server webhook from Telegram
  if (req.method === "OPTIONS") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    // Verify the request is from Telegram using the secret token header
    const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
    if (!webhookSecret) {
      console.error("TELEGRAM_WEBHOOK_SECRET not configured - rejecting webhook");
      return new Response("Server misconfigured", { status: 500 });
    }
    const provided = req.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
    // Timing-safe comparison
    const encoder = new TextEncoder();
    const a = encoder.encode(webhookSecret);
    const b = encoder.encode(provided);
    if (a.byteLength !== b.byteLength || !timingSafeEqual(a, b)) {
      console.warn("Invalid webhook secret token");
      return new Response("Unauthorized", { status: 401 });
    }

    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!botToken) {
      console.error("TELEGRAM_BOT_TOKEN not configured");
      return new Response("OK", { status: 200 });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    const update = await req.json();
    console.log("Telegram webhook update:", JSON.stringify(update));

    const message = update?.message;
    if (!message?.text || !message?.from) {
      console.log("No message text or from, ignoring update");
      return new Response("OK", { status: 200 });
    }

    const text: string = message.text;
    const from = message.from;
    const chatId = message.chat?.id;

    // Parse /start link_TOKEN command
    const linkMatch = text.match(/^\/start\s+link_(.+)$/);
    if (!linkMatch) {
      console.log("Not a link command, ignoring:", text);
      // Send a helpful message back
      if (chatId && text === "/start") {
        await sendTelegramMessage(
          botToken,
          chatId,
          "👋 Hi! Use the link button in your NexusFlow dashboard to link your Telegram account.",
        );
      }
      return new Response("OK", { status: 200 });
    }

    const token = linkMatch[1];
    console.log("Processing link token:", token);

    // Look up the token in telegram_link_requests
    const { data: linkRequest, error: lookupError } = await supabaseAdmin
      .from("telegram_link_requests")
      .select("*")
      .eq("token", token)
      .eq("status", "pending")
      .maybeSingle();

    if (lookupError) {
      console.error("Error looking up link request:", lookupError);
      if (chatId) {
        await sendTelegramMessage(botToken, chatId, "❌ An error occurred. Please try again.");
      }
      return new Response("OK", { status: 200 });
    }

    if (!linkRequest) {
      console.log("No pending link request found for token:", token);
      if (chatId) {
        await sendTelegramMessage(
          botToken,
          chatId,
          "❌ This link has expired or was already used. Please generate a new one from your dashboard.",
        );
      }
      return new Response("OK", { status: 200 });
    }

    // Check if token is expired
    const expiresAt = new Date(linkRequest.expires_at);
    if (expiresAt < new Date()) {
      console.log("Token expired:", token);
      await supabaseAdmin
        .from("telegram_link_requests")
        .update({ status: "expired" })
        .eq("id", linkRequest.id);

      if (chatId) {
        await sendTelegramMessage(
          botToken,
          chatId,
          "❌ This link has expired. Please generate a new one from your dashboard.",
        );
      }
      return new Response("OK", { status: 200 });
    }

    const telegramId = String(from.id);
    const userId = linkRequest.user_id;

    // Check if this Telegram account is already linked to this user
    const { data: existing } = await supabaseAdmin
      .from("telegram_accounts")
      .select("id")
      .eq("user_id", userId)
      .eq("telegram_id", telegramId)
      .maybeSingle();

    if (existing) {
      // Mark as completed anyway so frontend stops polling
      await supabaseAdmin
        .from("telegram_link_requests")
        .update({
          status: "completed",
          telegram_id: telegramId,
          telegram_first_name: from.first_name || null,
          telegram_username: from.username || null,
          telegram_photo_url: null,
        })
        .eq("id", linkRequest.id);

      if (chatId) {
        await sendTelegramMessage(
          botToken,
          chatId,
          "ℹ️ This Telegram account is already linked to your NexusFlow account.",
        );
      }
      return new Response("OK", { status: 200 });
    }

    // Enforce 1 Telegram account limit
    const { count } = await supabaseAdmin
      .from("telegram_accounts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);

    if ((count ?? 0) >= 1) {
      console.log("User already has a Telegram account linked, rejecting");
      if (chatId) {
        await sendTelegramMessage(
          botToken,
          chatId,
          "❌ You can only link one Telegram account. Please unlink your existing account first.",
        );
      }
      return new Response("OK", { status: 200 });
    }

    // Insert into telegram_accounts
    const { error: insertError } = await supabaseAdmin
      .from("telegram_accounts")
      .insert({
        user_id: userId,
        telegram_id: telegramId,
        telegram_username: from.username || null,
        telegram_first_name: from.first_name || null,
        telegram_photo_url: null,
        is_primary: true,
      });

    if (insertError) {
      console.error("Error inserting telegram account:", insertError);
      if (chatId) {
        await sendTelegramMessage(botToken, chatId, "❌ Failed to link account. Please try again.");
      }
      return new Response("OK", { status: 200 });
    }

    // Update link request to completed
    await supabaseAdmin
      .from("telegram_link_requests")
      .update({
        status: "completed",
        telegram_id: telegramId,
        telegram_first_name: from.first_name || null,
        telegram_username: from.username || null,
        telegram_photo_url: null,
      })
      .eq("id", linkRequest.id);

    console.log("Successfully linked telegram account:", telegramId, "to user:", userId);

    if (chatId) {
      await sendTelegramMessage(
        botToken,
        chatId,
        "✅ Your Telegram account has been successfully linked to NexusFlow! You can close this chat now.",
      );
    }

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("Webhook error:", error);
    return new Response("OK", { status: 200 });
  }
});

async function sendTelegramMessage(botToken: string, chatId: number, text: string) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    if (!res.ok) {
      console.error("Failed to send Telegram message:", await res.text());
    }
  } catch (e) {
    console.error("Error sending Telegram message:", e);
  }
}
