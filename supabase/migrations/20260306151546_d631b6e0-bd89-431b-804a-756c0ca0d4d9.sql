ALTER TABLE public.wallet_balance_history
  DROP CONSTRAINT wallet_balance_history_telegram_account_id_fkey,
  ADD CONSTRAINT wallet_balance_history_telegram_account_id_fkey
    FOREIGN KEY (telegram_account_id) REFERENCES public.telegram_accounts(id)
    ON DELETE SET NULL;