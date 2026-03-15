-- Create profiles table for user data
CREATE TABLE public.profiles (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  display_name TEXT,
  avatar_url TEXT,
  subscription_tier TEXT NOT NULL DEFAULT 'free' CHECK (subscription_tier IN ('free', 'pro', 'enterprise')),
  subscription_expires_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS on profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Users can view their own profile" ON public.profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Create wallets table
CREATE TABLE public.wallets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  wallet_name TEXT,
  chain TEXT NOT NULL DEFAULT 'TON',
  is_active BOOLEAN NOT NULL DEFAULT true,
  connected_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(user_id, wallet_address)
);

-- Enable RLS on wallets
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;

-- Wallets policies
CREATE POLICY "Users can view their own wallets" ON public.wallets FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own wallets" ON public.wallets FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own wallets" ON public.wallets FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own wallets" ON public.wallets FOR DELETE USING (auth.uid() = user_id);

-- Create telegram_accounts table for linked Telegram accounts
CREATE TABLE public.telegram_accounts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  telegram_id TEXT NOT NULL,
  telegram_username TEXT,
  telegram_first_name TEXT,
  telegram_photo_url TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  linked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(user_id, telegram_id)
);

-- Enable RLS on telegram_accounts
ALTER TABLE public.telegram_accounts ENABLE ROW LEVEL SECURITY;

-- Telegram accounts policies
CREATE POLICY "Users can view their own telegram accounts" ON public.telegram_accounts FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own telegram accounts" ON public.telegram_accounts FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own telegram accounts" ON public.telegram_accounts FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own telegram accounts" ON public.telegram_accounts FOR DELETE USING (auth.uid() = user_id);

-- Create cached_assets table for storing NFT and coin data
CREATE TABLE public.cached_assets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  wallet_id UUID NOT NULL REFERENCES public.wallets(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('nft', 'coin')),
  asset_address TEXT,
  asset_name TEXT,
  asset_symbol TEXT,
  asset_image_url TEXT,
  asset_metadata JSONB,
  balance NUMERIC,
  last_synced_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS on cached_assets
ALTER TABLE public.cached_assets ENABLE ROW LEVEL SECURITY;

-- Cached assets policies (via wallet ownership)
CREATE POLICY "Users can view assets from their wallets" ON public.cached_assets FOR SELECT 
  USING (EXISTS (SELECT 1 FROM public.wallets WHERE wallets.id = cached_assets.wallet_id AND wallets.user_id = auth.uid()));
CREATE POLICY "Users can insert assets to their wallets" ON public.cached_assets FOR INSERT 
  WITH CHECK (EXISTS (SELECT 1 FROM public.wallets WHERE wallets.id = cached_assets.wallet_id AND wallets.user_id = auth.uid()));
CREATE POLICY "Users can update assets in their wallets" ON public.cached_assets FOR UPDATE 
  USING (EXISTS (SELECT 1 FROM public.wallets WHERE wallets.id = cached_assets.wallet_id AND wallets.user_id = auth.uid()));
CREATE POLICY "Users can delete assets from their wallets" ON public.cached_assets FOR DELETE 
  USING (EXISTS (SELECT 1 FROM public.wallets WHERE wallets.id = cached_assets.wallet_id AND wallets.user_id = auth.uid()));

-- Create function to update timestamps
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Create trigger for profiles timestamp
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Create function to handle new user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (user_id, email)
  VALUES (NEW.id, NEW.email);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Create trigger for auto-creating profile on signup
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();