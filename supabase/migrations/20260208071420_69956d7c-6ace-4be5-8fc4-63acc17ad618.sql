
-- Create transaction history table for tracking transfers done through NexusFlow
CREATE TABLE public.transaction_history (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  wallet_id UUID REFERENCES public.wallets(id) ON DELETE SET NULL,
  telegram_account_id UUID REFERENCES public.telegram_accounts(id) ON DELETE SET NULL,
  transaction_type TEXT NOT NULL, -- 'ton_transfer', 'nft_transfer'
  amount_ton NUMERIC, -- amount for TON transfers
  nft_count INTEGER, -- number of NFTs for NFT transfers
  gas_fee_ton NUMERIC NOT NULL DEFAULT 0,
  service_fee_ton NUMERIC NOT NULL DEFAULT 0,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  transaction_boc TEXT, -- BOC result from TonConnect
  status TEXT NOT NULL DEFAULT 'completed',
  metadata JSONB, -- extra info (NFT names, collections, etc.)
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.transaction_history ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "Users can view their own transaction history"
ON public.transaction_history
FOR SELECT
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own transaction history"
ON public.transaction_history
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Index for fast lookups
CREATE INDEX idx_transaction_history_user_id ON public.transaction_history(user_id);
CREATE INDEX idx_transaction_history_wallet_id ON public.transaction_history(wallet_id);
CREATE INDEX idx_transaction_history_created_at ON public.transaction_history(created_at DESC);
CREATE INDEX idx_transaction_history_type ON public.transaction_history(transaction_type);
