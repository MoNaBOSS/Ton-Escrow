
-- =============================================
-- REFERRAL SYSTEM: Tables + Profile Columns + RLS
-- =============================================

-- 1. Add new columns to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS referral_code_used text,
  ADD COLUMN IF NOT EXISTS service_fee_credit_ton numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lifetime_zero_fees boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS lifetime_pro boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS first_pro_discount_used boolean NOT NULL DEFAULT false;

-- 2. referral_codes table (one per user, immutable)
CREATE TABLE public.referral_codes (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE,
  code text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referral_code_format CHECK (code ~ '^[a-zA-Z0-9]{3,20}$')
);

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own referral code"
  ON public.referral_codes FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own referral code"
  ON public.referral_codes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- No UPDATE/DELETE policies — codes are immutable

-- 3. referrals table (tracks referral relationships)
CREATE TABLE public.referrals (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  referrer_user_id uuid NOT NULL,
  referred_user_id uuid NOT NULL UNIQUE,
  referral_code_id uuid NOT NULL REFERENCES public.referral_codes(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  referred_purchased_pro boolean NOT NULL DEFAULT false,
  first_pro_purchase_at timestamptz
);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view referrals they are part of"
  ON public.referrals FOR SELECT
  USING (auth.uid() = referrer_user_id OR auth.uid() = referred_user_id);

-- INSERT/UPDATE handled by edge function with service role key

-- 4. referral_rewards table (audit log)
CREATE TABLE public.referral_rewards (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  reward_type text NOT NULL,
  amount numeric NOT NULL DEFAULT 0,
  referral_id uuid REFERENCES public.referrals(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.referral_rewards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own rewards"
  ON public.referral_rewards FOR SELECT
  USING (auth.uid() = user_id);

-- INSERT handled by edge function with service role key

-- 5. Index for faster referral lookups
CREATE INDEX idx_referral_codes_code ON public.referral_codes(code);
CREATE INDEX idx_referrals_referrer ON public.referrals(referrer_user_id);
CREATE INDEX idx_referrals_referred ON public.referrals(referred_user_id);
