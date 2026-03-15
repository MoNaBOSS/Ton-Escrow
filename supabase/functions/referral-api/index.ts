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

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${local.slice(0, 2)}${"*".repeat(Math.max(local.length - 2, 2))}@${domain}`;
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
    const admin = getAdminClient();

    switch (action) {
      // ── set_code: Create a referral code (immutable, one per user) ──
      case "set_code": {
        const user = await getAuthenticatedUser(req);
        const { code } = params;

        if (!code || typeof code !== "string") {
          return respond({ error: "Code is required" }, 400);
        }

        const trimmed = code.trim();
        if (!/^[a-zA-Z0-9]{3,20}$/.test(trimmed)) {
          return respond({ error: "Code must be 3-20 alphanumeric characters" }, 400);
        }

        // Check if user already has a code
        const { data: existing } = await admin
          .from("referral_codes")
          .select("id")
          .eq("user_id", user.id)
          .maybeSingle();

        if (existing) {
          return respond({ error: "You have already set a referral code" }, 400);
        }

        // Check uniqueness (case-insensitive)
        const { data: duplicate } = await admin
          .from("referral_codes")
          .select("id")
          .ilike("code", trimmed)
          .maybeSingle();

        if (duplicate) {
          return respond({ error: "This code is already taken" }, 400);
        }

        const { data, error } = await admin
          .from("referral_codes")
          .insert({ user_id: user.id, code: trimmed })
          .select("id, code")
          .single();

        if (error) {
          console.error("[set_code] Error:", error);
          return respond({ error: "Failed to create referral code" }, 500);
        }

        console.log("[set_code] Created code:", trimmed, "for user:", user.id);
        return respond({ success: true, code: data.code, id: data.id });
      }

      // ── validate_code: Check if a referral code exists (authenticated) ──
      case "validate_code": {
        const user = await getAuthenticatedUser(req);
        const { code } = params;
        if (!code || typeof code !== "string") return respond({ valid: false });

        const trimmed = code.trim();

        // Strict format validation — must match referral code rules
        if (!/^[a-zA-Z0-9]{3,20}$/.test(trimmed)) {
          return respond({ valid: false });
        }

        const { data } = await admin
          .from("referral_codes")
          .select("id, code")
          .ilike("code", trimmed)
          .maybeSingle();

        return respond({ valid: !!data, code: data?.code || null });
      }

      // ── apply_code: Link current user to a referrer ──
      case "apply_code": {
        const user = await getAuthenticatedUser(req);
        const { code } = params;

        if (!code) return respond({ error: "Code is required" }, 400);

        // Check if user already has a referral applied
        const { data: profile } = await admin
          .from("profiles")
          .select("referral_code_used")
          .eq("user_id", user.id)
          .single();

        if (profile?.referral_code_used) {
          return respond({ error: "You have already used a referral code" }, 400);
        }

        // Find the referral code
        const { data: refCode } = await admin
          .from("referral_codes")
          .select("id, user_id, code")
          .ilike("code", code.trim())
          .maybeSingle();

        if (!refCode) {
          return respond({ error: "Invalid referral code" }, 400);
        }

        // Prevent self-referral
        if (refCode.user_id === user.id) {
          return respond({ error: "You cannot use your own referral code" }, 400);
        }

        // Check if already referred
        const { data: existingRef } = await admin
          .from("referrals")
          .select("id")
          .eq("referred_user_id", user.id)
          .maybeSingle();

        if (existingRef) {
          return respond({ error: "You have already been referred" }, 400);
        }

        // Create referral record
        const { data: referral, error: refError } = await admin
          .from("referrals")
          .insert({
            referrer_user_id: refCode.user_id,
            referred_user_id: user.id,
            referral_code_id: refCode.id,
          })
          .select("id")
          .single();

        if (refError) {
          console.error("[apply_code] Error creating referral:", refError);
          return respond({ error: "Failed to apply referral code" }, 500);
        }

        // Update profile with referral code
        await admin
          .from("profiles")
          .update({ referral_code_used: refCode.code })
          .eq("user_id", user.id);

        // Grant invited-user rewards:
        // 1. +5 days Pro trial (reduced from 7)
        const { data: userProfile } = await admin
          .from("profiles")
          .select("subscription_tier, subscription_expires_at, service_fee_credit_ton")
          .eq("user_id", user.id)
          .single();

        const now = new Date();
        const currentExpiry = userProfile?.subscription_expires_at
          ? new Date(userProfile.subscription_expires_at)
          : null;
        const startDate = currentExpiry && currentExpiry > now ? currentExpiry : now;
        const newExpiry = new Date(startDate);
        newExpiry.setDate(newExpiry.getDate() + 3);

        await admin
          .from("profiles")
          .update({
            subscription_tier: "pro",
            subscription_expires_at: newExpiry.toISOString(),
            service_fee_credit_ton: Number(userProfile?.service_fee_credit_ton || 0) + 0.5,
          })
          .eq("user_id", user.id);

        // Log rewards
        await admin.from("referral_rewards").insert([
          {
            user_id: user.id,
            reward_type: "pro_days",
            amount: 3,
            referral_id: referral.id,
          },
          {
            user_id: user.id,
            reward_type: "service_fee_credit",
            amount: 0.5,
            referral_id: referral.id,
          },
        ]);

        console.log("[apply_code] Applied code:", refCode.code, "for user:", user.id, "Pro until:", newExpiry.toISOString());
        return respond({ success: true, proTrialEnds: newExpiry.toISOString() });
      }

      // ── complete_task: Complete an onboarding task and grant reward ──
      case "complete_task": {
        const user = await getAuthenticatedUser(req);
        const { task_type } = params;

        const validTasks = ["link_telegram", "connect_wallet", "link_goodies"];
        if (!task_type || !validTasks.includes(task_type)) {
          return respond({ error: "Invalid task type" }, 400);
        }

        // Check if already completed
        const { data: existingTask } = await admin
          .from("onboarding_tasks")
          .select("id")
          .eq("user_id", user.id)
          .eq("task_type", task_type)
          .maybeSingle();

        if (existingTask) {
          return respond({ error: "Task already completed" }, 400);
        }

        // Validate prerequisite
        let eligible = false;
        if (task_type === "link_telegram") {
          const { count } = await admin
            .from("telegram_accounts")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id);
          eligible = (count ?? 0) >= 1;
        } else if (task_type === "connect_wallet") {
          const { count } = await admin
            .from("wallets")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("connection_type", "linked");
          eligible = (count ?? 0) >= 1;
        } else if (task_type === "link_goodies") {
          const { data: tgAccounts } = await admin
            .from("telegram_accounts")
            .select("id, goodies_access_token")
            .eq("user_id", user.id);
          eligible = (tgAccounts || []).some((a: any) => !!a.goodies_access_token);
        }

        if (!eligible) {
          return respond({ error: "Task prerequisite not met" }, 400);
        }

        // Insert task (unique constraint prevents double-claim)
        const { error: taskError } = await admin
          .from("onboarding_tasks")
          .insert({
            user_id: user.id,
            task_type,
            reward_granted: 0.2,
          });

        if (taskError) {
          console.error("[complete_task] Insert error:", taskError);
          return respond({ error: "Failed to complete task" }, 500);
        }

        // Credit 0.2 TON service fee
        const { data: currentProfile } = await admin
          .from("profiles")
          .select("service_fee_credit_ton")
          .eq("user_id", user.id)
          .single();

        await admin
          .from("profiles")
          .update({
            service_fee_credit_ton: Number(currentProfile?.service_fee_credit_ton || 0) + 0.2,
          })
          .eq("user_id", user.id);

        // Log reward
        await admin.from("referral_rewards").insert({
          user_id: user.id,
          reward_type: "onboarding_task",
          amount: 0.2,
        });

        console.log("[complete_task] Completed task:", task_type, "for user:", user.id);
        return respond({ success: true, task_type, reward: 0.2 });
      }

      // ── get_referral_data: Get user's referral info ──
      case "get_referral_data": {
        const user = await getAuthenticatedUser(req);

        // Get user's referral code
        const { data: myCode } = await admin
          .from("referral_codes")
          .select("id, code, created_at")
          .eq("user_id", user.id)
          .maybeSingle();

        // Get list of referred users
        const { data: referrals } = await admin
          .from("referrals")
          .select("id, referred_user_id, created_at, referred_purchased_pro, first_pro_purchase_at")
          .eq("referrer_user_id", user.id)
          .order("created_at", { ascending: false });

        // Count Pro referrals
        const proReferralCount = (referrals || []).filter((r) => r.referred_purchased_pro).length;

        // Get display info for referred users
        const referredUsers = [];
        for (const ref of referrals || []) {
          const { data: refProfile } = await admin
            .from("profiles")
            .select("display_name")
            .eq("user_id", ref.referred_user_id)
            .maybeSingle();

          let displayName = refProfile?.display_name || null;

          // If no display_name, try to get email or telegram info from auth.users
          if (!displayName) {
            const { data: { user: refUser } } = await admin.auth.admin.getUserById(ref.referred_user_id);
            if (refUser) {
              const email = refUser.email || "";
              // Check if telegram user
              if (/^telegram_\d+@nexusflow\.app$/.test(email)) {
                const tgUsername = refUser.user_metadata?.telegram_username;
                const tgFirstName = refUser.user_metadata?.telegram_first_name;
                displayName = tgUsername ? `@${tgUsername}` : tgFirstName ? String(tgFirstName) : "Telegram User";
              } else if (email) {
                displayName = maskEmail(email);
              }
            }
          }

          referredUsers.push({
            id: ref.id,
            displayName: displayName || "Unknown",
            joinedAt: ref.created_at,
            purchasedPro: ref.referred_purchased_pro,
            proPurchaseAt: ref.first_pro_purchase_at,
          });
        }

        // Get user's own referral rewards
        const { data: rewards } = await admin
          .from("referral_rewards")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });

        // Get profile flags
        const { data: profile } = await admin
          .from("profiles")
          .select("referral_code_used, service_fee_credit_ton, lifetime_zero_fees, lifetime_pro, first_pro_discount_used, has_teddie_ultimate")
          .eq("user_id", user.id)
          .single();

        // Get completed onboarding tasks
        const { data: completedTasks } = await admin
          .from("onboarding_tasks")
          .select("task_type")
          .eq("user_id", user.id);

        const completedTaskTypes = (completedTasks || []).map((t: any) => t.task_type);

        // Check task eligibility
        const taskEligibility: Record<string, boolean> = {
          link_telegram: false,
          connect_wallet: false,
          link_goodies: false,
        };

        // Only check eligibility for uncompleted tasks
        if (!completedTaskTypes.includes("link_telegram")) {
          const { count } = await admin
            .from("telegram_accounts")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id);
          taskEligibility.link_telegram = (count ?? 0) >= 1;
        }

        if (!completedTaskTypes.includes("connect_wallet")) {
          const { count } = await admin
            .from("wallets")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .eq("connection_type", "linked");
          taskEligibility.connect_wallet = (count ?? 0) >= 1;
        }

        if (!completedTaskTypes.includes("link_goodies")) {
          const { data: tgAccounts } = await admin
            .from("telegram_accounts")
            .select("id, goodies_access_token")
            .eq("user_id", user.id);
          taskEligibility.link_goodies = (tgAccounts || []).some((a: any) => !!a.goodies_access_token);
        }

        return respond({
          code: myCode?.code || null,
          codeCreatedAt: myCode?.created_at || null,
          referredUsers,
          totalReferrals: (referrals || []).length,
          proReferralCount,
          rewards: rewards || [],
          profile: {
            referralCodeUsed: profile?.referral_code_used || null,
            serviceFeeCreditTon: Number(profile?.service_fee_credit_ton || 0),
            lifetimeZeroFees: profile?.lifetime_zero_fees || false,
            lifetimePro: profile?.lifetime_pro || false,
            firstProDiscountUsed: profile?.first_pro_discount_used || false,
            hasTeddieUltimate: (profile as any)?.has_teddie_ultimate || false,
          },
          completedTasks: completedTaskTypes,
          taskEligibility,
        });
      }

      // ── on_pro_purchase: Called after Pro payment is confirmed ──
      case "on_pro_purchase": {
        // This action is called internally by verify-subscription-payment
        // No user auth needed — uses service role key directly
        const { buyer_user_id } = params;
        if (!buyer_user_id) return respond({ error: "buyer_user_id required" }, 400);

        console.log("[on_pro_purchase] Processing for buyer:", buyer_user_id);

        // Find if buyer was referred
        const { data: referral } = await admin
          .from("referrals")
          .select("id, referrer_user_id, referred_purchased_pro")
          .eq("referred_user_id", buyer_user_id)
          .maybeSingle();

        if (!referral) {
          console.log("[on_pro_purchase] Buyer was not referred, skipping");
          return respond({ processed: false, reason: "not_referred" });
        }

        // Atomic update: only mark as purchased if still false (prevents race condition / double-grant)
        const { data: updatedReferral, error: updateErr } = await admin
          .from("referrals")
          .update({
            referred_purchased_pro: true,
            first_pro_purchase_at: new Date().toISOString(),
          })
          .eq("id", referral.id)
          .eq("referred_purchased_pro", false)
          .select("id")
          .maybeSingle();

        if (updateErr || !updatedReferral) {
          console.log("[on_pro_purchase] Already processed Pro purchase for this referral (atomic check)");
          return respond({ processed: false, reason: "already_processed" });
        }

        // Count total Pro referrals for the inviter
        const { data: allReferrals } = await admin
          .from("referrals")
          .select("id, referred_purchased_pro")
          .eq("referrer_user_id", referral.referrer_user_id);

        // +1 because the current one was just marked as purchased
        const proReferrals = (allReferrals || []).filter((r) => r.referred_purchased_pro).length;

        console.log("[on_pro_purchase] Inviter pro referral count:", proReferrals);

        // Grant inviter +7 days Pro
        const { data: inviterProfile } = await admin
          .from("profiles")
          .select("subscription_tier, subscription_expires_at, lifetime_zero_fees, lifetime_pro")
          .eq("user_id", referral.referrer_user_id)
          .single();

        const now = new Date();
        const currentExpiry = inviterProfile?.subscription_expires_at
          ? new Date(inviterProfile.subscription_expires_at)
          : null;
        const startDate = currentExpiry && currentExpiry > now ? currentExpiry : now;
        const newExpiry = new Date(startDate);
        newExpiry.setDate(newExpiry.getDate() + 7);

        const profileUpdates: Record<string, unknown> = {
          subscription_tier: "pro",
          subscription_expires_at: newExpiry.toISOString(),
        };

        // Check milestone: 3 Pro referrals → bonus 30 days
        if (proReferrals === 3) {
          console.log("[on_pro_purchase] 3 Pro referrals reached — granting 30-day bonus");
          const bonusExpiry = new Date(newExpiry);
          bonusExpiry.setDate(bonusExpiry.getDate() + 30);
          profileUpdates.subscription_expires_at = bonusExpiry.toISOString();

          await admin.from("referral_rewards").insert({
            user_id: referral.referrer_user_id,
            reward_type: "pro_days",
            amount: 30,
            referral_id: referral.id,
          });
        }

        // Check milestone: 10 Pro referrals → Lifetime Pro (swapped)
        if (proReferrals >= 10 && !inviterProfile?.lifetime_pro) {
          profileUpdates.lifetime_pro = true;
          console.log("[on_pro_purchase] Granting lifetime Pro to inviter");

          await admin.from("referral_rewards").insert({
            user_id: referral.referrer_user_id,
            reward_type: "lifetime_pro",
            amount: 1,
            referral_id: referral.id,
          });
        }

        // Check milestone: 25 Pro referrals → Lifetime zero fees (swapped)
        if (proReferrals >= 25 && !inviterProfile?.lifetime_zero_fees) {
          profileUpdates.lifetime_zero_fees = true;
          console.log("[on_pro_purchase] Granting lifetime zero fees to inviter");

          await admin.from("referral_rewards").insert({
            user_id: referral.referrer_user_id,
            reward_type: "lifetime_zero_fees",
            amount: 1,
            referral_id: referral.id,
          });
        }

        await admin
          .from("profiles")
          .update(profileUpdates)
          .eq("user_id", referral.referrer_user_id);

        // Log the +7 days reward
        await admin.from("referral_rewards").insert({
          user_id: referral.referrer_user_id,
          reward_type: "pro_days",
          amount: 7,
          referral_id: referral.id,
        });

        console.log("[on_pro_purchase] Inviter rewarded. Pro until:", newExpiry.toISOString());
        return respond({
          processed: true,
          proReferrals,
          inviterProUntil: newExpiry.toISOString(),
        });
      }

      default:
        return respond({ error: "Invalid action" }, 400);
    }
  } catch (error) {
    console.error("[referral-api] Error:", error);
    return respond({ error: "An error occurred. Please try again later." }, 500);
  }
});
