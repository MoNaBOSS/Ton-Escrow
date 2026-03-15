
-- Harden user_security_settings: deny direct SELECT access to the base table.
-- All reads now go through the passkey-api edge function (uses service role key, bypasses RLS).
-- The client never needs to SELECT from this table directly.

-- Drop the existing permissive SELECT policy
DROP POLICY IF EXISTS "Users can view their own security settings" ON public.user_security_settings;

-- Create a deny-all SELECT policy so passkey_hash is never exposed to the client
CREATE POLICY "Deny direct select on security settings"
  ON public.user_security_settings
  FOR SELECT
  USING (false);
