import { useState, useEffect } from "react";
import nexusLogo from "@/assets/nexus-logo.png";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { EmailVerificationModal } from "@/components/auth/EmailVerificationModal";
import { useTMAAuth } from "@/hooks/useTMAAuth";

import { z } from "zod";
import { Loader2, Mail, Lock, ArrowLeft, Gift } from "lucide-react";
import { TooltipInfo } from "@/components/ui/tooltip-info";
import { TelegramLoginButton } from "@/components/auth/TelegramLoginButton";
import { toast } from "sonner";

const emailSchema = z.string().email("Please enter a valid email address");
const passwordSchema = z
  .string()
  .min(6, "Password must be at least 6 characters");

export default function Auth() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, signUp, signIn, isLoading: authLoading } = useAuth();

  const refParam = searchParams.get("ref") || "";
  const [isSignUp, setIsSignUp] = useState(
    searchParams.get("mode") === "signup" || !!refParam
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [referralCode, setReferralCode] = useState(refParam);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<{
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});

  // Email verification modal
  const [showVerification, setShowVerification] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState("");

  // Persist referral code to localStorage for Telegram flow (redirect away before submit)
  useEffect(() => {
    if (refParam) {
      localStorage.setItem("pending_referral_code", refParam);
    }
  }, [refParam]);

  // Check if logged-in user needs email verification
  useEffect(() => {
    if (user) {
      checkEmailVerification();
    }
  }, [user]);

  const checkEmailVerification = async () => {
    if (!user) return;
    try {
      const { data } = await supabase.functions.invoke("verify-email", {
        body: { action: "check_status" },
      });
      if (data && !data.email_verified) {
        setVerificationEmail(user.email || "");
        setShowVerification(true);
      } else {
        navigate("/dashboard");
      }
    } catch {
      // If check fails, proceed to dashboard
      navigate("/dashboard");
    }
  };

  const validateForm = () => {
    const newErrors: {
      email?: string;
      password?: string;
      confirmPassword?: string;
    } = {};

    const emailResult = emailSchema.safeParse(email);
    if (!emailResult.success) {
      newErrors.email = emailResult.error.errors[0].message;
    }

    const passwordResult = passwordSchema.safeParse(password);
    if (!passwordResult.success) {
      newErrors.password = passwordResult.error.errors[0].message;
    }

    // Confirm password validation only for sign-up
    if (isSignUp) {
      if (!confirmPassword) {
        newErrors.confirmPassword = "Please confirm your password";
      } else if (password !== confirmPassword) {
        newErrors.confirmPassword = "Passwords do not match";
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    setIsLoading(true);

    if (isSignUp) {
      // Save referral code to localStorage so it can be applied after email confirmation
      if (referralCode.trim()) {
        localStorage.setItem("pending_referral_code", referralCode.trim());
      }
      const { error } = await signUp(email, password);
      if (!error) {
        // With auto-confirm, user is signed in immediately
        // Mark as unverified — the verification modal will appear
        // after the auth state updates and triggers checkEmailVerification
        setVerificationEmail(email);
      }
    } else {
      await signIn(email, password);
    }

    setIsLoading(false);
  };

  const handleVerified = () => {
    setShowVerification(false);
    navigate("/dashboard");
  };

  // Telegram bot name
  const telegramBotName = import.meta.env.VITE_TELEGRAM_BOT_NAME || "";

  // TMA auto-authentication
  const { status: tmaStatus, error: tmaError, isTMA } = useTMAAuth();

  // In TMA, show spinner for all pending states (idle, authenticating) to avoid form flash
  const tmaAuthPending = isTMA && (tmaStatus === "idle" || tmaStatus === "authenticating");

  if (authLoading || tmaAuthPending) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
          {isTMA && <p className="text-sm text-muted-foreground">Signing you in via Telegram...</p>}
        </div>
      </div>
    );
  }

  // TMA auth failed — show fallback form with error message
  if (isTMA && tmaStatus === "failed") {
    // Fall through to normal auth form, but show the error
    if (tmaError && !errors.email) {
      // Show error once
      console.warn("[TMA Auth] Failed, falling back to email auth:", tmaError);
    }
  }

  return (
    <>
      <div className="min-h-screen flex">
        {/* Left side - Form */}
        <div className="flex-1 flex flex-col justify-center px-8 py-12 lg:px-16">
          <div className="w-full max-w-md mx-auto">
            <Link
              to="/"
              className="inline-flex items-center space-x-2 text-muted-foreground hover:text-foreground transition-colors mb-8"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to home</span>
            </Link>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
            >
              <div className="flex items-center space-x-2 mb-8">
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
                <span className="px-1.5 py-0.5 rounded bg-primary/15 border border-primary/25 text-primary text-[10px] font-bold uppercase tracking-wider">
                  Beta
                </span>
              </div>

              <h1 className="font-display text-3xl font-bold mb-2">
                {isSignUp ? "Create Account" : "Welcome back"}
              </h1>
              <p className="text-muted-foreground mb-8">
                {isSignUp
                  ? "Sign up to start managing your TON assets"
                  : "Sign in to continue to your dashboard"}
              </p>

              {/* Telegram Login — browser only */}
              {!isTMA && (
                <div className="space-y-4 mb-2">
                  <TelegramLoginButton botName={telegramBotName} />
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <span className="w-full border-t border-border" />
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                      <span className="bg-background px-2 text-muted-foreground">or continue with email</span>
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="email" className="flex items-center space-x-2">
                    <span>Email</span>
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setErrors((prev) => ({ ...prev, email: undefined }));
                      }}
                      className="pl-10 h-12 bg-input border-border"
                      required
                    />
                  </div>
                  <AnimatePresence>
                    {errors.email && (
                      <motion.p
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="text-sm text-destructive"
                      >
                        {errors.email}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password" className="flex items-center space-x-2">
                    <span>Password</span>
                  </Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="password"
                      type="password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setErrors((prev) => ({ ...prev, password: undefined }));
                      }}
                      className="pl-10 h-12 bg-input border-border"
                      required
                    />
                  </div>
                  <AnimatePresence>
                    {errors.password && (
                      <motion.p
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="text-sm text-destructive"
                      >
                        {errors.password}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>

                {/* Confirm Password - only for sign up */}
                {isSignUp && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="space-y-2"
                  >
                    <Label htmlFor="confirmPassword" className="flex items-center space-x-2">
                      <span>Confirm Password</span>
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="confirmPassword"
                        type="password"
                        placeholder="••••••••"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                        }}
                        className="pl-10 h-12 bg-input border-border"
                        required={isSignUp}
                      />
                    </div>
                    <AnimatePresence>
                      {errors.confirmPassword && (
                        <motion.p
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="text-sm text-destructive"
                        >
                          {errors.confirmPassword}
                        </motion.p>
                      )}
                    </AnimatePresence>
                  </motion.div>
                )}

                <Button
                  type="submit"
                  size="lg"
                  className="w-full h-12 glow-effect"
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    isSignUp ? "Sign Up" : "Sign In"
                  )}
                </Button>
              </form>

              <p className="text-center mt-8 text-sm text-muted-foreground">
                {isSignUp ? "Already have an account?" : "Don't have an account?"}{" "}
                <button
                  type="button"
                  onClick={() => setIsSignUp(!isSignUp)}
                  className="text-primary hover:underline font-medium"
                >
                  {isSignUp ? "Sign in" : "Sign up"}
                </button>
              </p>
            </motion.div>
          </div>
        </div>

        {/* Right side - Visual */}
        <div className="hidden lg:flex lg:flex-1 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-background to-accent/20" />
          <div className="absolute inset-0 flex items-center justify-center p-12">
            <div className="max-w-md text-center">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.2 }}
                className="mb-8"
              >
                <div className="w-32 h-32 mx-auto relative">
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
                    className="absolute inset-0 rounded-3xl border-2 border-primary/30"
                    style={{ borderRadius: "30% 70% 70% 30% / 30% 30% 70% 70%" }}
                  />
                  <div className="absolute inset-2 flex items-center justify-center">
                    <img
                      src={nexusLogo}
                      alt="NexusFlow logo"
                      className="w-full h-full object-contain drop-shadow-lg"
                    />
                  </div>
                </div>
              </motion.div>
              <h2 className="font-display text-2xl font-bold mb-4">
                Manage Your TON Portfolio
              </h2>
              <p className="text-muted-foreground">
                Connect your wallets, track your assets, and organize your NFT
                collection all in one place.
              </p>
            </div>
          </div>
          <div className="absolute top-1/4 -left-20 w-80 h-80 bg-primary/10 rounded-full blur-3xl" />
          <div className="absolute bottom-1/4 -right-20 w-80 h-80 bg-accent/10 rounded-full blur-3xl" />
        </div>
      </div>

      {/* Email Verification Modal */}
      <EmailVerificationModal
        open={showVerification}
        email={verificationEmail}
        onVerified={handleVerified}
      />
    </>
  );
}
