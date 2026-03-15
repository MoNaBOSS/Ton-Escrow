
-- Add is_primary column to wallets table (similar to telegram_accounts)
ALTER TABLE public.wallets ADD COLUMN is_primary boolean NOT NULL DEFAULT false;
