
-- Recreate the view with security_invoker and security_barrier
-- security_invoker: view runs with the calling user's permissions, so RLS on user_security_settings applies
-- security_barrier: prevents function pushdown attacks that could bypass RLS
CREATE OR REPLACE VIEW public.user_security_settings_safe
WITH (security_barrier = true, security_invoker = true)
AS
SELECT
  id,
  user_id,
  passkey_enabled,
  two_factor_enabled,
  created_at,
  updated_at
FROM public.user_security_settings;
