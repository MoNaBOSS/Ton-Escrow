-- Add email_verified to profiles (existing users are considered verified)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT true;

-- Create email verification codes table
CREATE TABLE public.email_verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  email text NOT NULL,
  code_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  verified_at timestamptz,
  attempts integer NOT NULL DEFAULT 0
);

ALTER TABLE public.email_verification_codes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own verification codes" ON public.email_verification_codes FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own verification codes" ON public.email_verification_codes FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own verification codes" ON public.email_verification_codes FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Deny deletes on verification codes" ON public.email_verification_codes FOR DELETE USING (false);

CREATE INDEX idx_verification_codes_user_email ON public.email_verification_codes(user_id, email);
CREATE INDEX idx_verification_codes_expires ON public.email_verification_codes(expires_at);