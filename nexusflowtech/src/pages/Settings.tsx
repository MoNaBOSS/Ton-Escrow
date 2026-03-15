import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { motion } from "framer-motion";
import {
  User,
  Crown,
  Send,
  Plus,
  Trash2,
  Check,
  Loader2,
  Sparkles,
  Shield,
} from "lucide-react";
import { GoodiesServiceError } from "@/components/telegram/GoodiesServiceError";
import { toast } from "sonner";
import { WalletListSkeleton } from "@/components/ui/skeleton-loader";
import { TooltipInfo } from "@/components/ui/tooltip-info";
import { LinkTelegramDialog } from "@/components/telegram/LinkTelegramDialog";
import { SecurityTab } from "@/components/settings/SecurityTab";
import { TmaGoodiesLimitDialog } from "@/components/telegram/TmaGoodiesLimitDialog";
import { UpgradeProDialog } from "@/components/subscription/UpgradeProDialog";
import { PayProDialog } from "@/components/subscription/PayProDialog";
import { CancelSubscriptionDialog } from "@/components/subscription/CancelSubscriptionDialog";
import { GracePeriodOverlay } from "@/components/subscription/GracePeriodOverlay";
import { useSubscription } from "@/hooks/useSubscription";
import { useEscrowKey } from "@/hooks/useEscrowKey";
import { EscrowKeyBadge } from "@/components/ui/escrow-key-badge";
import { useGoodiesWallets } from "@/hooks/useGoodiesWallets";
import { useAdminSettings } from "@/hooks/useAdminSettings";

interface ProfileData {
  id: string;
  display_name: string | null;
  subscription_tier: string;
  subscription_expires_at: string | null;
}

interface GoodiesAccount {
  id: string;
  telegram_id: string;
  telegram_username: string | null;
  telegram_first_name: string | null;
  is_primary: boolean;
}

function getPricingPlans(basePrice: number, discountedPrice: number, _yearlyPrice: number) {
  return [
    {
      name: "Free",
      price: "$0",
      features: [
        "Connect 1 wallet",
        "Track 1 wallet",
        "View all assets & NFTs",
        "Single NFT transfers",
        "1 Goodies account",
        "Standard service fees",
      ],
    },
    {
      name: "Pro",
      originalPrice: `$${basePrice.toFixed(2)}`,
      price: `$${discountedPrice.toFixed(2)}/mo`,
      features: [
        "Unlimited wallet connections",
        "Unlimited tracked wallets",
        "Batch NFT transfers",
        "Unlimited Goodies accounts",
        "Batch Goodies actions queue",
        "NFT portfolio value calculation",
        "Pass-key security protection",
        "Reduced service fees",
        "Advanced analytics",
      ],
      highlighted: true,
    },
  ];
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return email;
  const visible = local.slice(0, 2);
  const masked = "*".repeat(Math.max(local.length - 2, 2));
  return `${visible}${masked}@${domain}`;
}

function isTelegramUser(email: string | undefined): boolean {
  return !!email && /^telegram_\d+@nexusflow\.app$/.test(email);
}

function getTelegramHandle(user: { email?: string; user_metadata?: Record<string, unknown> }): string {
  const username = user.user_metadata?.telegram_username;
  if (username) return `@${username}`;
  const firstName = user.user_metadata?.telegram_first_name;
  if (firstName) return String(firstName);
  return "Telegram User";
}

export default function Settings() {
  const { user } = useAuth();
  const escrowKey = useEscrowKey(user?.id);
  const { settings } = useAdminSettings();
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultTab = searchParams.get("tab") || "profile";

  const pricingPlans = getPricingPlans(settings.pro_base_price_usd, settings.pro_discounted_price_usd, settings.pro_yearly_price_usd);

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [telegramAccounts, setTelegramAccounts] = useState<GoodiesAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  const [upgradeFeature, setUpgradeFeature] = useState<"wallets" | "telegram" | "nfts" | "nft_value" | "renew" | "queue" | "passkey">("telegram");
  const [payProDialogOpen, setPayProDialogOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [editingAccountNames, setEditingAccountNames] = useState<Record<string, string>>({});

  const { isInGracePeriod, gracePeriodEndsAt, isTrial, isCancelled, isRenewalDue, tier: subTier, expiresAt: subExpiresAt, isLoading: subLoading, refetch: refetchSubscription } = useSubscription();
  const [primaryWalletAddress, setPrimaryWalletAddress] = useState<string | null>(null);
  const [lastPlanDuration, setLastPlanDuration] = useState<"monthly" | "annual" | undefined>(undefined);

  const {
    wallets: goodiesWallets,
    fetchError: goodiesFetchError,
    fetchGoodiesWallets,
    openOauthPopup,
  } = useGoodiesWallets();

  const [tmaGoodiesLimitOpen, setTmaGoodiesLimitOpen] = useState(false);
  const isTMA = !!(window.Telegram?.WebApp?.initData);
  const hasLinkedGoodies = goodiesWallets.some(w => !w.error || w.error === "token_expired");
  const maxFreeGoodies = 1;
  const connectedGoodiesCount = goodiesWallets.filter(w => !w.error || w.error === "token_expired").length;
  const excessTelegramIds = new Set<string>();
  if (isInGracePeriod && telegramAccounts.length > maxFreeGoodies) {
    telegramAccounts.slice(maxFreeGoodies).forEach(a => excessTelegramIds.add(a.id));
  }

  // 1 telegram account limit — hide link button if already have one
  const canAddTelegram = telegramAccounts.length < 1;
  const canAddGoodies =
    profile?.subscription_tier !== "free" ||
    connectedGoodiesCount < maxFreeGoodies;

  useEffect(() => {
    if (user) {
      fetchData();
    }
  }, [user]);

  // Fetch primary wallet and last payment details for renewal pre-fill
  useEffect(() => {
    if (!user || !isRenewalDue) return;
    const fetchRenewalData = async () => {
      const [walletRes, paymentRes] = await Promise.all([
        supabase.from("wallets").select("wallet_address").eq("user_id", user.id).eq("connection_type", "linked").eq("is_primary", true).maybeSingle(),
        supabase.from("subscription_payments").select("subscription_days").eq("user_id", user.id).eq("status", "confirmed").order("confirmed_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      setPrimaryWalletAddress(walletRes.data?.wallet_address || null);
      if (paymentRes.data) {
        setLastPlanDuration(paymentRes.data.subscription_days >= 365 ? "annual" : "monthly");
      }
    };
    fetchRenewalData();
  }, [user?.id, isRenewalDue]);

  const fetchData = async () => {
    setIsLoading(true);

    const { data: profileData } = await supabase
      .from("profiles")
      .select("id, display_name, subscription_tier, subscription_expires_at")
      .eq("user_id", user?.id)
      .maybeSingle();

    const { data: telegramData } = await supabase
      .from("telegram_accounts")
      .select("*")
      .eq("user_id", user?.id)
      .order("is_primary", { ascending: false });

    setProfile(profileData);
    setDisplayName(profileData?.display_name || "");
    const accounts = telegramData || [];
    setTelegramAccounts(accounts);
    setEditingAccountNames(
      accounts.reduce<Record<string, string>>((acc, account) => {
        acc[account.id] = account.telegram_first_name || "";
        return acc;
      }, {})
    );
    setIsLoading(false);
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);

    const { error } = await supabase
      .from("profiles")
      .update({ display_name: displayName })
      .eq("user_id", user?.id);

    if (error) {
      toast.error("Failed to update profile");
    } else {
      toast.success("Profile updated");
    }

    setIsSaving(false);
  };

  const handleTelegramLinked = () => {
    setIsLinkDialogOpen(false);
    fetchData();
  };

  const handleUnlinkTelegram = async (accountId: string) => {
    const { error } = await supabase
      .from("telegram_accounts")
      .delete()
      .eq("id", accountId);

    if (error) {
      toast.error("Failed to unlink account");
    } else {
      toast.success("Telegram account unlinked");
      fetchData();
    }
  };

  const handleRenameGoodies = async (accountId: string) => {
    const nextName = (editingAccountNames[accountId] || "").trim();
    const { error } = await supabase
      .from("telegram_accounts")
      .update({ telegram_first_name: nextName || null })
      .eq("id", accountId)
      .eq("user_id", user?.id);

    if (error) {
      toast.error("Failed to rename account");
      return;
    }

    setTelegramAccounts((prev) =>
      prev.map((account) =>
        account.id === accountId ? { ...account, telegram_first_name: nextName || null } : account
      )
    );
    toast.success("Goodies account renamed");
  };

  const handleDisconnectGoodies = async (telegramAccountId: string) => {
    const { error } = await supabase
      .from("telegram_accounts")
      .delete()
      .eq("id", telegramAccountId)
      .eq("user_id", user?.id);

    if (error) {
      toast.error("Failed to disconnect account");
    } else {
      toast.success("Goodies account disconnected");
      fetchGoodiesWallets();
      fetchData();
    }
  };

  const subscriptionTier = profile?.subscription_tier || "free";

  const handleTabChange = (value: string) => {
    setSearchParams({ tab: value });
  };

  const handleCancelSubscription = async () => {
    setIsCancelling(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ subscription_cancelled: true, renewal_reminder_sent: true })
        .eq("user_id", user?.id);

      if (error) throw error;

      toast.success("Subscription cancelled. You'll keep Pro access until it expires.");
      setCancelDialogOpen(false);
      refetchSubscription();
      fetchData();
    } catch {
      toast.error("Failed to cancel subscription");
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden">
      <Header />

      <main className="container px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-4xl overflow-hidden">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8"
        >
          <h1 className="font-display text-2xl sm:text-3xl font-bold mb-1">Settings</h1>
          <p className="text-muted-foreground">
            Manage your account and preferences
          </p>
        </motion.div>

        <Tabs defaultValue={defaultTab} onValueChange={handleTabChange} className="space-y-8">
          <TabsList className="glass-card p-1 flex-wrap">
            <TabsTrigger value="profile" className="data-[state=active]:bg-primary/20 text-xs sm:text-sm">
              <User className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Profile</span>
            </TabsTrigger>
            <TabsTrigger value="security" className="data-[state=active]:bg-primary/20 text-xs sm:text-sm">
              <Shield className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Security</span>
            </TabsTrigger>
            <TabsTrigger value="subscription" className="data-[state=active]:bg-primary/20 text-xs sm:text-sm">
              <Crown className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Subscription</span>
            </TabsTrigger>
            <TabsTrigger value="telegram" className="data-[state=active]:bg-primary/20 text-xs sm:text-sm">
              <Send className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Goodies</span>
            </TabsTrigger>
          </TabsList>

          {/* Profile Tab */}
          <TabsContent value="profile">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-card p-6 rounded-xl space-y-6"
            >
              <div>
                <h2 className="font-display text-xl font-semibold mb-4">
                  Profile Information
                </h2>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="email">
                      {isTelegramUser(user?.email) ? "Account" : "Email"}
                    </Label>
                    <Input
                      id="email"
                      value={
                        isTelegramUser(user?.email)
                          ? getTelegramHandle(user!)
                          : maskEmail(user?.email || "")
                      }
                      disabled
                      className="bg-muted"
                    />
                    <p className="text-xs text-muted-foreground">
                      {isTelegramUser(user?.email)
                        ? "Logged in via Telegram"
                        : "Email cannot be changed"}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="display-name">Display Name</Label>
                    <Input
                      id="display-name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Enter your display name"
                      className="bg-input"
                    />
                  </div>

                  {/* Escrow Key */}
                  <EscrowKeyBadge escrowKey={escrowKey} variant="full" />

                  <Button onClick={handleSaveProfile} disabled={isSaving}>
                    {isSaving ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4 mr-2" />
                    )}
                    Save Changes
                  </Button>
                </div>
              </div>

              {/* Link Telegram Account */}
              <div className="border-t border-border/50 pt-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-lg font-semibold flex items-center gap-2">
                      Telegram Account
                      <TooltipInfo content="Link your Telegram account to enable Goodies wallet access" />
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {telegramAccounts.length === 0
                        ? "No Telegram account linked yet"
                        : "1 account linked"}
                    </p>
                  </div>
                  {canAddTelegram && (
                    <LinkTelegramDialog
                      open={isLinkDialogOpen}
                      onOpenChange={setIsLinkDialogOpen}
                      onLinked={handleTelegramLinked}
                      trigger={
                        <Button variant="outline">
                          <Plus className="h-4 w-4 mr-2" />
                          Link Telegram
                        </Button>
                      }
                    />
                  )}
                </div>

                {/* Display linked telegram accounts */}
                {telegramAccounts.length > 0 && (
                  <div className="mt-4 space-y-2">
                    {telegramAccounts.map((account) => (
                      <div
                        key={account.id}
                        className="flex items-center justify-between p-3 rounded-lg border border-border/50 bg-muted/20"
                      >
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
                            <Send className="h-4 w-4 text-primary" />
                          </div>
                          <div>
                            <p className="text-sm font-medium">
                              {account.telegram_username
                                ? `@${account.telegram_username}`
                                : account.telegram_first_name || "Telegram User"}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              ID: {account.telegram_id}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleUnlinkTelegram(account.id)}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          </TabsContent>

          {/* Security Tab */}
          <TabsContent value="security">
            <SecurityTab userId={user?.id} subscriptionTier={subscriptionTier} onUpgradePro={() => { setUpgradeFeature("passkey"); setUpgradeDialogOpen(true); }} />
          </TabsContent>

          {/* Subscription Tab */}
          <TabsContent value="subscription">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
              <div className="glass-card p-6 rounded-xl">
              <div className="flex items-center justify-between mb-6">
                  <div>
                    <h2 className="font-display text-xl font-semibold">
                      Current Plan
                    </h2>
                    <p className="text-muted-foreground">
                      You're currently on the{" "}
                      <span className="text-primary font-medium">
                        {subTier === "pro" && isTrial
                          ? "Trial Pro"
                          : (profile?.subscription_tier || "free").charAt(0).toUpperCase() + (profile?.subscription_tier || "free").slice(1)}
                      </span>{" "}
                      plan
                    </p>
                    {profile?.subscription_tier === "pro" && profile?.subscription_expires_at && (
                      <div className="mt-1 space-y-1">
                        <p className="text-sm text-muted-foreground">
                          {isCancelled
                            ? "Expires on"
                            : isTrial
                            ? "Trial ends on"
                            : "Renews on"}{" "}
                          <span className="text-foreground font-medium">
                            {new Date(profile.subscription_expires_at).toLocaleDateString("en-US", {
                              year: "numeric",
                              month: "long",
                              day: "numeric",
                            })}
                          </span>
                          {isCancelled && (
                            <span className="text-destructive ml-2 text-xs font-medium">(Cancelled)</span>
                          )}
                        </p>
                        {isTrial && (
                          <p className="text-xs text-muted-foreground">
                            Your paid Pro membership will begin automatically after the trial ends.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  {profile?.subscription_tier === "pro" && (
                    <div className="flex items-center gap-2">
                      {!subLoading && !isCancelled && !isTrial && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCancelDialogOpen(true)}
                          className="text-destructive hover:text-destructive"
                        >
                          Cancel
                        </Button>
                      )}
                      {isRenewalDue && !isTrial && (
                        <Button
                          size="sm"
                          onClick={() => setPayProDialogOpen(true)}
                          className="glow-effect"
                        >
                          <Crown className="h-4 w-4 mr-2" />
                          Renew Now
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  {pricingPlans.map((plan) => (
                    <div
                      key={plan.name}
                      className={`rounded-xl border p-5 relative ${
                        plan.highlighted
                          ? "border-primary/50 bg-primary/5"
                          : "border-border/50"
                      } ${
                        subscriptionTier === plan.name.toLowerCase()
                          ? "ring-2 ring-primary/30"
                          : ""
                      }`}
                    >
                      {plan.highlighted && (
                        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                          <span className="bg-primary text-primary-foreground text-xs font-bold px-3 py-1 rounded-full">
                            RECOMMENDED
                          </span>
                        </div>
                      )}

                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <h3 className="font-display text-lg font-semibold">
                            {plan.name}
                          </h3>
                          <div className="flex items-baseline gap-2">
                            {plan.originalPrice && (
                              <span className="text-sm text-muted-foreground line-through">
                                {plan.originalPrice}
                              </span>
                            )}
                            <span className="text-2xl font-bold text-primary">
                              {plan.price}
                            </span>
                          </div>
                        </div>
                        {subscriptionTier === plan.name.toLowerCase() && (
                          <span className="text-xs font-medium bg-primary/20 text-primary px-2 py-1 rounded-full">
                            Current
                          </span>
                        )}
                      </div>

                      <ul className="space-y-2">
                        {plan.features.map((feature) => (
                          <li
                            key={feature}
                            className="flex items-center gap-2 text-sm"
                          >
                            <Check className="h-4 w-4 text-primary shrink-0" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>

                      {plan.name === "Pro" &&
                        subscriptionTier !== "pro" && (
                          <Button
                            className="w-full mt-4 glow-effect"
                            onClick={() => setUpgradeDialogOpen(true)}
                          >
                            <Sparkles className="h-4 w-4 mr-2" />
                            Upgrade to Pro
                          </Button>
                        )}
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          </TabsContent>

          {/* Goodies Tab */}
          <TabsContent value="telegram">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-card p-6 rounded-xl space-y-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-xl font-semibold flex items-center gap-2">
                    Goodies Accounts
                    <TooltipInfo content="Link Goodies to access custodial wallets and NFT management" />
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {goodiesWallets.length === 0
                      ? "No Goodies accounts linked yet"
                      : `${goodiesWallets.length} account${goodiesWallets.length > 1 ? "s" : ""} linked`}
                    {profile?.subscription_tier === "free" && (
                      <span className="text-muted-foreground"> · {maxFreeGoodies - connectedGoodiesCount} slot{maxFreeGoodies - connectedGoodiesCount !== 1 ? "s" : ""} remaining</span>
                    )}
                  </p>
                </div>
                {canAddGoodies ? (
                  <Button variant="outline" onClick={() => {
                    if (isTMA && hasLinkedGoodies) {
                      setTmaGoodiesLimitOpen(true);
                      return;
                    }
                    openOauthPopup(undefined, fetchGoodiesWallets);
                  }}>
                    <Plus className="h-4 w-4 mr-2" />
                    Link Goodies
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => setUpgradeDialogOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Link Goodies
                  </Button>
                )}
              </div>

              {goodiesFetchError && <GoodiesServiceError onRetry={() => { fetchGoodiesWallets(); }} />}

              {isLoading ? (
                <WalletListSkeleton count={1} />
              ) : goodiesWallets.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Send className="h-10 w-10 mx-auto mb-3 opacity-50" />
                  <p>Link a Goodies account to get started</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {goodiesWallets.map((wallet) => {
                    const account = telegramAccounts.find(a => a.telegram_id === wallet.telegramId);
                    const isExcess = account ? excessTelegramIds.has(account.id) : false;

                    return (
                      <div
                        key={wallet.telegramAccountId}
                        className={`relative p-4 rounded-lg border ${
                          isExcess
                            ? "border-destructive/30 bg-destructive/5"
                            : "border-border/50 bg-muted/20"
                        }`}
                      >
                        {isExcess && (
                          <GracePeriodOverlay
                            gracePeriodEndsAt={gracePeriodEndsAt}
                            onRenew={() => setUpgradeDialogOpen(true)}
                          />
                        )}
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
                              <Send className="h-4 w-4 text-primary" />
                            </div>
                            <div>
                              <p className="text-sm font-medium">
                                {wallet.telegramUsername
                                  ? `@${wallet.telegramUsername}`
                                  : wallet.telegramFirstName || "Goodies Account"}
                              </p>
                              {wallet.error === "token_expired" && (
                                <p className="text-xs text-destructive">Session expired — re-link to fix</p>
                              )}
                              {wallet.error && wallet.error !== "token_expired" && (
                                <p className="text-xs text-destructive">{wallet.error}</p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {wallet.error === "token_expired" && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openOauthPopup(wallet.telegramAccountId, fetchGoodiesWallets)}
                              >
                                Re-link
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              onClick={() => handleDisconnectGoodies(wallet.telegramAccountId)}
                              title="Disconnect account"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </TabsContent>
        </Tabs>

        <UpgradeProDialog
          open={upgradeDialogOpen}
          onOpenChange={setUpgradeDialogOpen}
          feature={upgradeFeature}
          onStartPayment={() => {
            setUpgradeDialogOpen(false);
            setPayProDialogOpen(true);
          }}
        />
        <PayProDialog
          open={payProDialogOpen}
          onOpenChange={setPayProDialogOpen}
          onSuccess={() => {
            refetchSubscription();
            fetchData();
          }}
          preselectedWalletAddress={primaryWalletAddress || undefined}
          preselectedPlanDuration={lastPlanDuration}
        />
        <CancelSubscriptionDialog
          open={cancelDialogOpen}
          onOpenChange={setCancelDialogOpen}
          onConfirm={handleCancelSubscription}
          isLoading={isCancelling}
          expiresAt={subExpiresAt}
        />
        <TmaGoodiesLimitDialog open={tmaGoodiesLimitOpen} onOpenChange={setTmaGoodiesLimitOpen} />
      </main>
    </div>
  );
}
