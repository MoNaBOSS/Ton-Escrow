
-- Add OAuth token columns to telegram_accounts
ALTER TABLE public.telegram_accounts
  ADD COLUMN IF NOT EXISTS goodies_access_token text,
  ADD COLUMN IF NOT EXISTS goodies_refresh_token text,
  ADD COLUMN IF NOT EXISTS goodies_token_expires_at timestamptz;

-- Create goodies_oauth_states table for flow validation
CREATE TABLE public.goodies_oauth_states (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  telegram_account_id uuid NOT NULL REFERENCES public.telegram_accounts(id) ON DELETE CASCADE,
  state text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes')
);

ALTER TABLE public.goodies_oauth_states ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own oauth states"
  ON public.goodies_oauth_states FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own oauth states"
  ON public.goodies_oauth_states FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own oauth states"
  ON public.goodies_oauth_states FOR DELETE
  USING (auth.uid() = user_id);

CREATE POLICY "Deny updates to oauth states"
  ON public.goodies_oauth_states FOR UPDATE
  USING (false);
