
-- 1. Create app_role enum
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');

-- 2. Create user_roles table
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role app_role NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- 3. Security definer function to check roles (avoids RLS recursion)
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

-- 4. RLS on user_roles: only admins can see roles, nobody can self-insert
CREATE POLICY "Admins can view all roles"
  ON public.user_roles FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Deny insert on user_roles"
  ON public.user_roles FOR INSERT
  TO authenticated
  WITH CHECK (false);

CREATE POLICY "Deny update on user_roles"
  ON public.user_roles FOR UPDATE
  TO authenticated
  USING (false);

CREATE POLICY "Deny delete on user_roles"
  ON public.user_roles FOR DELETE
  TO authenticated
  USING (false);

-- 5. Admin settings (single-row config table)
CREATE TABLE public.admin_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_fees_enabled boolean NOT NULL DEFAULT true,
  network_mode text NOT NULL DEFAULT 'testnet',
  goodies_environment text NOT NULL DEFAULT 'devel',
  maintenance_mode boolean NOT NULL DEFAULT false,
  announcement_text text,
  announcement_active boolean NOT NULL DEFAULT false,
  pro_base_price_usd numeric NOT NULL DEFAULT 12.99,
  pro_discounted_price_usd numeric NOT NULL DEFAULT 9.99,
  pro_yearly_price_usd numeric NOT NULL DEFAULT 107.89,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;

-- Everyone authenticated can read settings (needed for maintenance mode, announcements, pricing)
CREATE POLICY "Authenticated users can read admin settings"
  ON public.admin_settings FOR SELECT
  TO authenticated
  USING (true);

-- Only admins can update
CREATE POLICY "Admins can update admin settings"
  ON public.admin_settings FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Deny insert on admin settings"
  ON public.admin_settings FOR INSERT
  TO authenticated
  WITH CHECK (false);

CREATE POLICY "Deny delete on admin settings"
  ON public.admin_settings FOR DELETE
  TO authenticated
  USING (false);

-- 6. Insert default row (service role bypasses RLS)
INSERT INTO public.admin_settings (id) VALUES (gen_random_uuid());

-- 7. Trigger to update updated_at
CREATE TRIGGER update_admin_settings_updated_at
  BEFORE UPDATE ON public.admin_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
