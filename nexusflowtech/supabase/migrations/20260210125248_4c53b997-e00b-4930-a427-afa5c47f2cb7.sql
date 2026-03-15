
-- Drop the overly broad deny policy
DROP POLICY IF EXISTS "Deny direct select on security settings" ON public.user_security_settings;

-- Add a user-scoped SELECT policy (users can only see their own row)
CREATE POLICY "Users can view their own security settings"
  ON public.user_security_settings
  FOR SELECT
  USING (auth.uid() = user_id);

-- Create a safe view that excludes passkey_hash
CREATE VIEW public.user_security_settings_safe
WITH (security_invoker = on) AS
  SELECT id, user_id, passkey_enabled, two_factor_enabled, created_at, updated_at
  FROM public.user_security_settings;
