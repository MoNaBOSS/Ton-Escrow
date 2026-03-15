
-- Add network_mode column to collection_floor_prices
ALTER TABLE public.collection_floor_prices
  ADD COLUMN network_mode text NOT NULL DEFAULT 'testnet';

-- Add network_mode column to wallet_balance_history
ALTER TABLE public.wallet_balance_history
  ADD COLUMN network_mode text NOT NULL DEFAULT 'testnet';

-- Index for efficient filtering
CREATE INDEX idx_collection_floor_prices_network ON public.collection_floor_prices (user_id, network_mode);
CREATE INDEX idx_wallet_balance_history_network ON public.wallet_balance_history (user_id, network_mode);
