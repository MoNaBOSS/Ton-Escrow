
-- 1. Add escrow_key to profiles
ALTER TABLE public.profiles
ADD COLUMN escrow_key text UNIQUE;

-- 2. Function to generate unique 8-char alphanumeric key
CREATE OR REPLACE FUNCTION public.generate_escrow_key()
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text;
  i int;
  exists_already boolean;
BEGIN
  LOOP
    result := '';
    FOR i IN 1..8 LOOP
      result := result || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    END LOOP;
    SELECT EXISTS(SELECT 1 FROM profiles WHERE escrow_key = result) INTO exists_already;
    IF NOT exists_already THEN
      RETURN result;
    END IF;
  END LOOP;
END;
$$;

-- 3. Trigger to auto-generate escrow_key on profile insert
CREATE OR REPLACE FUNCTION public.set_escrow_key_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.escrow_key IS NULL THEN
    NEW.escrow_key := generate_escrow_key();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_set_escrow_key
BEFORE INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.set_escrow_key_on_insert();

-- 4. Backfill existing profiles
UPDATE public.profiles
SET escrow_key = generate_escrow_key()
WHERE escrow_key IS NULL;

-- 5. Make NOT NULL after backfill
ALTER TABLE public.profiles
ALTER COLUMN escrow_key SET NOT NULL;

-- 6. Add receiver_user_id to escrow_offers
ALTER TABLE public.escrow_offers
ADD COLUMN receiver_user_id uuid;

-- 7. Update RLS: replace wallet-based receiver policy with user_id-based
DROP POLICY IF EXISTS "Users can view received offers" ON public.escrow_offers;
CREATE POLICY "Users can view received offers"
ON public.escrow_offers
FOR SELECT
USING (receiver_user_id = auth.uid());

-- 8. Allow receiver to also update offers (to reject/accept)
DROP POLICY IF EXISTS "Users can update their own offers" ON public.escrow_offers;
CREATE POLICY "Users can update their own offers"
ON public.escrow_offers
FOR UPDATE
USING (auth.uid() = user_id OR auth.uid() = receiver_user_id);
