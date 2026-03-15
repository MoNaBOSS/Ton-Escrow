import { useState, useEffect, useRef, createContext, useContext, ReactNode } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  signUp: (email: string, password: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  /** Lock navigation to prevent auth events from redirecting mid-flow */
  setNavigationLock: (locked: boolean) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const navigate = useNavigate();

  // Track user-initiated auth actions so we only navigate for those
  const userInitiatedAuth = useRef(false);

  // Navigation lock — prevents auth events from navigating while the
  // user is performing a critical action (e.g. wallet transaction).
  const navigationLocked = useRef(false);

  const setNavigationLock = (locked: boolean) => {
    navigationLocked.current = locked;
  };

  useEffect(() => {
    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, newSession) => {
        // Only update user/session state when the identity actually changes.
        // TOKEN_REFRESHED and INITIAL_SESSION fire on tab focus and produce
        // new object references even though the user hasn't changed.  Comparing
        // by user ID prevents downstream useEffect([user]) re-fires.
        setSession((prev) => {
          const prevId = prev?.user?.id;
          const nextId = newSession?.user?.id;
          // Same user, just a token refresh — keep the old reference
          if (prevId && nextId && prevId === nextId && event !== "SIGNED_IN" && event !== "SIGNED_OUT") {
            return prev;
          }
          return newSession;
        });
        setUser((prev) => {
          const nextUser = newSession?.user ?? null;
          if (prev?.id && nextUser?.id && prev.id === nextUser.id && event !== "SIGNED_IN" && event !== "SIGNED_OUT") {
            return prev; // keep stable reference
          }
          return nextUser;
        });
        setIsLoading(false);

        // Skip all navigation when a critical flow is in progress
        if (navigationLocked.current) {
          return;
        }

        // Only navigate on explicit sign-out — sign-in navigation is handled
        // directly in signIn() to avoid reacting to token refreshes / tab focus.
        // Guard: if we still have a valid session, this is a spurious SIGNED_OUT
        // event from a transient token-refresh failure; ignore it.
        if (event === "SIGNED_OUT" && !newSession) {
          setTimeout(() => {
            navigate("/");
          }, 0);
        }

        // Navigate on SIGNED_IN only if it was user-initiated (login/signup).
        // TOKEN_REFRESHED, INITIAL_SESSION, etc. are always ignored.
        if (event === "SIGNED_IN" && userInitiatedAuth.current) {
          userInitiatedAuth.current = false;
          setTimeout(() => {
            navigate("/dashboard");
          }, 0);
        }

        // Apply pending referral code after first sign-in (email confirmation or Telegram redirect)
        if (event === "SIGNED_IN" && newSession?.user) {
          const pendingCode = localStorage.getItem("pending_referral_code");
          if (pendingCode) {
            localStorage.removeItem("pending_referral_code");
            supabase.functions
              .invoke("referral-api", {
                body: { action: "apply_code", code: pendingCode },
              })
              .then(({ data, error }) => {
                if (!error && !data?.error) {
                  toast.success("Referral code applied! You got +7 days Pro trial & 1 TON service fee credit.");
                } else {
                  console.warn("Referral code apply failed:", data?.error || error);
                }
              })
              .catch((err) => {
                console.warn("Failed to apply referral code:", err);
              });
          }
        }
      }
    );

    // Check for existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setIsLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  const signUp = async (email: string, password: string) => {
    // Flag so the onAuthStateChange listener knows this is user-initiated
    userInitiatedAuth.current = true;

    const { error } = await supabase.auth.signUp({
      email,
      password,
    });

    if (error) {
      userInitiatedAuth.current = false;
      toast.error(error.message);
      return { error };
    }

    // With auto-confirm enabled, mark new user as unverified
    // The profile trigger creates the profile with email_verified=true (default for existing users)
    // We need to set it to false for new signups
    try {
      // Small delay to allow the profile trigger to create the row
      await new Promise((r) => setTimeout(r, 500));
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        await supabase
          .from("profiles")
          .update({ email_verified: false } as any)
          .eq("user_id", session.user.id);
      }
    } catch (e) {
      console.warn("[signUp] Failed to set email_verified:", e);
    }

    toast.success("Account created! Please verify your email.");
    return { error: null };
  };

  const signIn = async (email: string, password: string) => {
    // Flag so the onAuthStateChange listener knows this is user-initiated
    userInitiatedAuth.current = true;

    const MAX_RETRIES = 3;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (!error) {
        toast.success("Welcome back!");
        return { error: null };
      }

      // Retry on 429 rate limit with exponential backoff
      const is429 = error.message?.includes("429") ||
        error.message?.toLowerCase().includes("rate limit") ||
        error.message?.toLowerCase().includes("too many requests");

      if (is429 && attempt < MAX_RETRIES) {
        const delay = Math.min(1000 * 2 ** attempt, 8000); // 1s, 2s, 4s, max 8s
        console.warn(`[signIn] Rate limited (attempt ${attempt + 1}/${MAX_RETRIES + 1}), retrying in ${delay}ms`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      lastError = error;
      break;
    }

    userInitiatedAuth.current = false;

    if (lastError) {
      if (lastError.message.includes("Invalid login credentials")) {
        toast.error("Invalid email or password. Please try again.");
      } else if (lastError.message.includes("Email not confirmed")) {
        toast.error("Please verify your email before signing in.");
      } else if (lastError.message.toLowerCase().includes("rate limit") || lastError.message.includes("429")) {
        toast.error("Too many login attempts. Please wait a moment and try again.");
      } else {
        toast.error(lastError.message);
      }
    }

    return { error: lastError };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    toast.success("Signed out successfully");
  };

  return (
    <AuthContext.Provider value={{ user, session, isLoading, signUp, signIn, signOut, setNavigationLock }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}