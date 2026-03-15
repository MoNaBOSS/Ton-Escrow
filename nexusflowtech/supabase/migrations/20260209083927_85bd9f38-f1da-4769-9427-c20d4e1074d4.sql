
-- 1. Deny all direct INSERTs on user_security_settings
--    (only the passkey-api edge function, which uses service_role, can insert)
DROP POLICY IF EXISTS "Users can insert their own security settings" ON public.user_security_settings;

CREATE POLICY "Deny direct insert on security settings"
ON public.user_security_settings
FOR INSERT
WITH CHECK (false);

-- 2. Add a trigger to prevent authenticated users from modifying passkey_hash directly.
--    The service_role (used by edge functions) is allowed to modify anything.
CREATE OR REPLACE FUNCTION public.guard_passkey_hash_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow service_role to modify anything
  IF current_setting('request.jwt.claims', true)::json->>'role' = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- For authenticated users, prevent modifying passkey_hash
  IF NEW.passkey_hash IS DISTINCT FROM OLD.passkey_hash THEN
    RAISE EXCEPTION 'Direct modification of passkey_hash is not allowed. Use the passkey API.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_passkey_hash_update
BEFORE UPDATE ON public.user_security_settings
FOR EACH ROW
EXECUTE FUNCTION public.guard_passkey_hash_update();
