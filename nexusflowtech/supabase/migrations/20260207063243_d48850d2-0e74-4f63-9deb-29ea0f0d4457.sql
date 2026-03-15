
-- 1. Add display_order to telegram_accounts for sortable drag-and-drop
ALTER TABLE public.telegram_accounts ADD COLUMN display_order integer NOT NULL DEFAULT 0;

-- 2. Add payment tracking columns to profiles
ALTER TABLE public.profiles ADD COLUMN last_payment_wallet text;
ALTER TABLE public.profiles ADD COLUMN renewal_reminder_sent boolean NOT NULL DEFAULT false;

-- 3. Create subscription_payments table to track Pro payments
CREATE TABLE public.subscription_payments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  transaction_id TEXT NOT NULL UNIQUE,
  payment_token TEXT NOT NULL DEFAULT 'TON',
  amount_token NUMERIC NOT NULL,
  amount_usd NUMERIC NOT NULL DEFAULT 1,
  wallet_address TEXT NOT NULL,
  transaction_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  subscription_days INTEGER NOT NULL DEFAULT 30,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  confirmed_at TIMESTAMP WITH TIME ZONE
);

-- Enable RLS
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;

-- Users can view their own payments
CREATE POLICY "Users can view their own payments"
  ON public.subscription_payments
  FOR SELECT
  USING (auth.uid() = user_id);

-- Users can create their own payment records
CREATE POLICY "Users can insert their own payments"
  ON public.subscription_payments
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);
