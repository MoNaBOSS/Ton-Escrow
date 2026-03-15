import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export interface AdminSettings {
  id: string;
  platform_fees_enabled: boolean;
  network_mode: string;
  goodies_environment: string;
  maintenance_mode: boolean;
  announcement_text: string | null;
  announcement_active: boolean;
  pro_base_price_usd: number;
  pro_discounted_price_usd: number;
  pro_yearly_price_usd: number;
  updated_at: string;
}

const DEFAULT_SETTINGS: AdminSettings = {
  id: "",
  platform_fees_enabled: true,
  network_mode: "testnet",
  goodies_environment: "devel",
  maintenance_mode: false,
  announcement_text: null,
  announcement_active: false,
  pro_base_price_usd: 12.99,
  pro_discounted_price_usd: 9.99,
  pro_yearly_price_usd: 107.89,
  updated_at: "",
};

// Module-level cache so every component gets the same snapshot instantly
let _settingsCache: AdminSettings | null = null;
let _adminCache: { userId: string; isAdmin: boolean } | null = null;

export function useAdminSettings() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<AdminSettings>(_settingsCache ?? DEFAULT_SETTINGS);
  const [isLoading, setIsLoading] = useState(!_settingsCache);
  const [isAdmin, setIsAdmin] = useState(
    _adminCache && user && _adminCache.userId === user.id ? _adminCache.isAdmin : false
  );
  const [isAdminLoading, setIsAdminLoading] = useState(
    !(_adminCache && user && _adminCache.userId === user.id)
  );

  const fetchSettings = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("admin_settings")
        .select("*")
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const s = data as unknown as AdminSettings;
        setSettings(s);
        _settingsCache = s;
      }
    } catch (e) {
      console.error("Failed to fetch admin settings:", e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const checkAdmin = useCallback(async () => {
    if (!user) { setIsAdmin(false); setIsAdminLoading(false); return; }
    if (_adminCache && _adminCache.userId === user.id) {
      setIsAdmin(_adminCache.isAdmin);
      setIsAdminLoading(false);
      return;
    }
    try {
      const { data } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      const result = !!data;
      setIsAdmin(result);
      _adminCache = { userId: user.id, isAdmin: result };
    } catch {
      setIsAdmin(false);
    } finally {
      setIsAdminLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchSettings();
    checkAdmin();
  }, [fetchSettings, checkAdmin]);

  const updateSettings = useCallback(async (updates: Partial<AdminSettings>) => {
    if (!settings.id) return;
    const { error } = await supabase
      .from("admin_settings")
      .update({ ...updates, updated_by: user?.id } as any)
      .eq("id", settings.id);
    if (error) throw error;
    const merged = { ...settings, ...updates };
    setSettings(merged);
    _settingsCache = merged;
  }, [settings, user]);

  return { settings, isLoading: isLoading || isAdminLoading, isAdmin, updateSettings, refetch: fetchSettings };
}
