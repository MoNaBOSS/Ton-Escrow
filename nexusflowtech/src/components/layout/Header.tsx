import React, { useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import { useEscrowKey } from "@/hooks/useEscrowKey";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { useTMA } from "@/hooks/useTMA";
import { motion } from "framer-motion";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Wallet,
  LayoutDashboard,
  Settings,
  LogOut,
  Menu,
  X,
  RefreshCw,
  BarChart3,
  Gift,
  Crown,
  Sparkles,
  Shield,
  Key,
  Copy,
  Check as CheckIcon,
} from "lucide-react";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PayProDialog } from "@/components/subscription/PayProDialog";

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return email;
  const visible = local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(local.length - 2, 2))}@${domain}`;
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

interface SyncState {
  isSyncing: boolean;
  syncProgress: number;
  onSync: () => void;
  disabled?: boolean;
}

interface HeaderProps extends React.HTMLAttributes<HTMLElement> {
  syncState?: SyncState;
}

export const Header = React.forwardRef<HTMLElement, HeaderProps>(function Header({ syncState, ...props }, ref) {
  const { user, signOut } = useAuth();
  const { isTMA, close: closeTMA } = useTMA();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [payProOpen, setPayProOpen] = useState(false);
  const { tier, isTrial, isLoading: subLoading } = useSubscription();
  const escrowKey = useEscrowKey(user?.id);
  const { isAdmin } = useAdminSettings();
  const [keyCopied, setKeyCopied] = useState(false);

  const copyEscrowKey = () => {
    if (!escrowKey) return;
    navigator.clipboard.writeText(escrowKey);
    setKeyCopied(true);
    setTimeout(() => setKeyCopied(false), 2000);
  };

  const showGetPro = user && !subLoading && (tier === "free" || isTrial);
  const showProBadge = user && !subLoading && tier === "pro" && !isTrial;

  useEffect(() => {
    if (!user) return;
    const fetchProfile = async () => {
      const { data } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("user_id", user.id)
        .maybeSingle();
      setDisplayName(data?.display_name || null);
    };
    fetchProfile();
  }, [user]);

  const navLinks = user
    ? [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, disabled: false },
        { href: "/analytics", label: "Analytics", icon: BarChart3, disabled: false },
        { href: "/escrow", label: "Escrow", icon: Shield, disabled: !isAdmin },
        { href: "/wallets", label: "Wallets", icon: Wallet, disabled: false },
        { href: "/referral", label: "Rewards", icon: Gift, disabled: false },
      ]
    : [];

  const landingLinks = !user && location.pathname === "/"
    ? [
        { id: "problems", label: "Why Nexus" },
        { id: "features", label: "Features" },
        { id: "pricing", label: "Pricing" },
      ]
    : [];

  const [activeLandingSection, setActiveLandingSection] = useState<string | null>(null);
  const scrollingRef = useRef(false);

  useEffect(() => {
    if (landingLinks.length === 0) return;

    const handleScroll = () => {
      if (window.scrollY === 0) {
        setActiveLandingSection(null);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });

    const sectionIds = landingLinks.map((l) => l.id);
    const observer = new IntersectionObserver(
      (entries) => {
        if (scrollingRef.current) return;
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length > 0) {
          visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          setActiveLandingSection(visible[0].target.id);
        }
      },
      { rootMargin: "-20% 0px -70% 0px", threshold: 0 }
    );
    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", handleScroll);
    };
  }, [location.pathname, user]);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    scrollingRef.current = true;
    setActiveLandingSection(id);
    // Target the first heading inside the section to skip top padding
    const heading = el.querySelector("p, h2, h3") as HTMLElement | null;
    const target = heading ?? el;
    const HEADER_H = 64;
    const GAP = 24;
    const y = target.getBoundingClientRect().top + window.scrollY - HEADER_H - GAP;
    window.scrollTo({ top: y, behavior: "smooth" });
    setTimeout(() => { scrollingRef.current = false; }, 1000);
  };

  const isActive = (href: string) => location.pathname === href;

  const avatarInitial = displayName
    ? displayName.charAt(0).toUpperCase()
    : user?.email?.charAt(0).toUpperCase() || "U";

    return (
      <header
        ref={ref}
        className={`sticky top-0 z-50 w-full border-b border-border/50 backdrop-blur-xl bg-background/80 relative ${isTMA ? "tma-header-compact" : ""}`}
      >
        <div className={`container flex items-center justify-between ${isTMA ? "h-10" : "h-16"}`}>
          {isTMA ? (
            /* TMA: centered logo between native Telegram nav buttons */
            <Link to="/dashboard" className="flex items-center space-x-1.5">
              <div className="relative w-6 h-6">
                <div className="absolute inset-0 bg-gradient-to-br from-primary to-accent rounded-md rotate-45 transform" />
                <div className="absolute inset-0.5 bg-background rounded-sm rotate-45 transform" />
                <span className="absolute inset-0 flex items-center justify-center text-primary font-bold text-[10px]">
                  N
                </span>
              </div>
              <span className="font-display font-bold text-base gradient-text">
                NexusFlow
              </span>
            </Link>
          ) : (
            <Link
              to={user ? "/dashboard" : "/"}
              onClick={() => {
                if (!user && location.pathname === "/") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
              className="flex items-center space-x-2"
            >
              <div className="relative w-8 h-8">
                <div className="absolute inset-0 bg-gradient-to-br from-primary to-accent rounded-lg rotate-45 transform" />
                <div className="absolute inset-1 bg-background rounded-md rotate-45 transform" />
                <span className="absolute inset-0 flex items-center justify-center text-primary font-bold text-sm">
                  N
                </span>
              </div>
              <span className="font-display font-bold text-xl gradient-text">
                NexusFlow
              </span>
              <span className="hidden sm:inline-flex px-1.5 rounded bg-primary/15 border border-primary/25 text-primary text-[10px] font-bold uppercase tracking-wider">
                Beta
              </span>
            </Link>
          )}

          {/* Desktop Navigation - absolutely centered */}
          <nav className="hidden lg:flex items-center space-x-1 absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            {navLinks.map((link) =>
              link.disabled ? (
                <span
                  key={link.href}
                  className="relative flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground/50 cursor-not-allowed select-none"
                  title="Admin only"
                >
                  <link.icon className="relative z-10 h-4 w-4 flex-shrink-0" />
                  <span className="relative z-10">{link.label}</span>
                </span>
              ) : (
                <Link
                  key={link.href}
                  to={link.href}
                  className={`relative flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 ${
                    isActive(link.href)
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {isActive(link.href) && (
                    <motion.span
                      layoutId="header-nav-pill"
                      className="absolute inset-0 rounded-lg bg-primary/10"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                  <link.icon className="relative z-10 h-4 w-4 flex-shrink-0" />
                  <span className="relative z-10">{link.label}</span>
                </Link>
              )
            )}
            {landingLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => scrollToSection(link.id)}
                className={`relative flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 ${
                  activeLandingSection === link.id
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {activeLandingSection === link.id && (
                  <motion.span
                    layoutId="header-nav-pill"
                    className="absolute inset-0 rounded-lg bg-primary/10"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  />
                )}
                <span className="relative z-10">{link.label}</span>
              </button>
            ))}
          </nav>

          <div className="flex items-center space-x-4">
            {user ? (
              <>
                {/* Sync All button */}
                {syncState && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={syncState.onSync}
                    disabled={syncState.isSyncing || syncState.disabled}
                    className="h-8 text-xs px-2 sm:px-3"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 sm:mr-1.5 ${syncState.isSyncing ? "animate-spin" : ""}`}
                    />
                    <span className="hidden sm:inline">
                      {syncState.isSyncing ? "Syncing..." : "Sync All"}
                    </span>
                  </Button>
                )}

                {/* Get Pro button */}
                {showGetPro && (
                  <Button
                    size="sm"
                    onClick={() => setPayProOpen(true)}
                    className="h-8 text-xs glow-effect hidden sm:flex"
                  >
                    <Crown className="h-3.5 w-3.5 mr-1.5" />
                    Get Pro
                  </Button>
                )}

                {/* Display Name + Pro Badge */}
                <div className="hidden sm:flex items-center gap-2">
                  {displayName && (
                    <span className="text-sm font-medium text-foreground">
                      {displayName}
                    </span>
                  )}
                  {showProBadge && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/15 border border-primary/25 text-primary text-[11px] font-semibold">
                      <Sparkles className="h-3 w-3" />
                      PRO
                    </span>
                  )}
                </div>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className={`relative rounded-full ${isTMA ? "h-7 w-7" : "h-10 w-10"}`}>
                      <Avatar className={`border-2 border-primary/30 ${isTMA ? "h-7 w-7" : "h-10 w-10"}`}>
                        <AvatarFallback className={`bg-primary/20 text-primary font-semibold ${isTMA ? "text-xs" : ""}`}>
                          {avatarInitial}
                        </AvatarFallback>
                      </Avatar>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 glass-card">
                    <div className="px-2 py-2">
                      {displayName && <p className="text-sm font-medium">{displayName}</p>}
                      <p className={`text-${displayName ? "xs text-muted-foreground" : "sm font-medium"}`}>
                        {isTelegramUser(user.email) ? getTelegramHandle(user) : maskEmail(user.email || "")}
                      </p>
                      {!displayName && (
                        <p className="text-xs text-muted-foreground">
                          {subLoading ? "" : tier === "pro" && !isTrial ? "Pro Plan" : "Free Plan"}
                        </p>
                      )}
                    </div>
                    {escrowKey && (
                      <>
                        <DropdownMenuSeparator />
                        <div className="px-2 py-1.5">
                          <p className="text-[10px] text-muted-foreground mb-1 flex items-center gap-1">
                            <Key className="h-2.5 w-2.5" />
                            Escrow Key
                          </p>
                          <button
                            onClick={copyEscrowKey}
                            className="flex items-center gap-1.5 group w-full"
                          >
                            <span className="font-mono text-xs font-semibold tracking-wider text-foreground">
                              {escrowKey}
                            </span>
                            {keyCopied ? (
                              <CheckIcon className="h-3 w-3 text-green-500" />
                            ) : (
                              <Copy className="h-3 w-3 text-muted-foreground group-hover:text-primary transition-colors" />
                            )}
                          </button>
                        </div>
                      </>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link to="/settings" className="flex items-center">
                        <Settings className="mr-2 h-4 w-4" />
                        Settings
                      </Link>
                    </DropdownMenuItem>
                    {isAdmin && (
                      <DropdownMenuItem asChild>
                        <Link to="/admin" className="flex items-center">
                          <Shield className="mr-2 h-4 w-4" />
                          Admin Panel
                        </Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    {isTMA ? (
                      <DropdownMenuItem onClick={closeTMA} className="text-destructive">
                        <X className="mr-2 h-4 w-4" />
                        Close App
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onClick={signOut} className="text-destructive">
                        <LogOut className="mr-2 h-4 w-4" />
                        Sign out
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* Mobile menu button */}
                <Button
                  variant="ghost"
                  size="icon"
                  className="lg:hidden"
                  onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                >
                  {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </Button>
              </>
            ) : (
              <div className="flex items-center space-x-3">
                <Button asChild variant="ghost" className="hidden sm:flex">
                  <Link to="/auth">Sign in</Link>
                </Button>
                <Button asChild className="glow-effect">
                  <Link to="/auth?mode=signup">Sign Up</Link>
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Navigation */}
        {mobileMenuOpen && user && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="lg:hidden border-t border-border/50 bg-background/95 backdrop-blur-xl"
          >
            <nav className="container py-4 space-y-2">
              {navLinks.map((link) =>
                link.disabled ? (
                  <span
                    key={link.href}
                    className="flex items-center space-x-3 px-4 py-3 rounded-lg text-sm font-medium text-muted-foreground/50 cursor-not-allowed select-none"
                    title="Admin only"
                  >
                    <link.icon className="h-5 w-5" />
                    <span>{link.label}</span>
                  </span>
                ) : (
                  <Link
                    key={link.href}
                    to={link.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center space-x-3 px-4 py-3 rounded-lg text-sm font-medium transition-all ${
                      isActive(link.href)
                        ? "text-primary bg-primary/10"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <link.icon className="h-5 w-5" />
                    <span>{link.label}</span>
                  </Link>
                )
              )}
            </nav>
          </motion.div>
        )}

        {/* Sync progress bar as header bottom edge */}
        {syncState?.isSyncing && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-muted/50 overflow-hidden">
            <motion.div
              className="h-full"
              style={{ background: "var(--gradient-primary)" }}
              initial={{ width: 0 }}
              animate={{ width: `${syncState.syncProgress}%` }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            />
          </div>
        )}

        {/* Pay Pro Dialog */}
        <PayProDialog open={payProOpen} onOpenChange={setPayProOpen} />
      </header>
    );
});

Header.displayName = "Header";
