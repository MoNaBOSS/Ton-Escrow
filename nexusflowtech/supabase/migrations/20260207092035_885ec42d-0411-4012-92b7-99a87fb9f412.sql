-- Create wallet_balance_history table for tracking TON balance snapshots
CREATE TABLE public.wallet_balance_history (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  wallet_id UUID NOT NULL REFERENCES public.wallets(id) ON DELETE CASCADE,
  balance_ton NUMERIC NOT NULL DEFAULT 0,
  recorded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Index for efficient querying
CREATE INDEX idx_wallet_balance_history_wallet_recorded 
  ON public.wallet_balance_history(wallet_id, recorded_at DESC);

CREATE INDEX idx_wallet_balance_history_user 
  ON public.wallet_balance_history(user_id);

-- Enable RLS
ALTER TABLE public.wallet_balance_history ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "Users can view their own balance history"
  ON public.wallet_balance_history
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own balance history"
  ON public.wallet_balance_history
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Limit snapshots to one per wallet per day to avoid bloat
-- We'll handle deduplication in application code