
-- 1. Allow storing Goodies wallet balance history (telegram accounts don't have wallet IDs)
ALTER TABLE public.wallet_balance_history ALTER COLUMN wallet_id DROP NOT NULL;
ALTER TABLE public.wallet_balance_history ADD COLUMN telegram_account_id uuid REFERENCES public.telegram_accounts(id);

-- 2. Add collection stats columns to global_floor_prices
ALTER TABLE public.global_floor_prices ADD COLUMN items_count integer;
ALTER TABLE public.global_floor_prices ADD COLUMN holders_count integer;
ALTER TABLE public.global_floor_prices ADD COLUMN total_volume_sold_ton numeric DEFAULT 0;
