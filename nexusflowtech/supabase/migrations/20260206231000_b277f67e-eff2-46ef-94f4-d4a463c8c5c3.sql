
-- Create telegram_link_requests table for bot deep link verification flow
CREATE TABLE public.telegram_link_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  token text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  telegram_id text,
  telegram_first_name text,
  telegram_username text,
  telegram_photo_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes')
);

-- Enable RLS
ALTER TABLE public.telegram_link_requests ENABLE ROW LEVEL SECURITY;

-- Users can SELECT their own requests (for polling)
CREATE POLICY "Users can view their own link requests"
ON public.telegram_link_requests
FOR SELECT
USING (auth.uid() = user_id);

-- Users can INSERT their own requests (to create new link tokens)
CREATE POLICY "Users can create their own link requests"
ON public.telegram_link_requests
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- No UPDATE/DELETE from client - handled by edge functions with service role

-- Index for fast token lookups by the webhook
CREATE INDEX idx_telegram_link_requests_token ON public.telegram_link_requests (token);

-- Index for polling by user
CREATE INDEX idx_telegram_link_requests_user_status ON public.telegram_link_requests (user_id, status);
