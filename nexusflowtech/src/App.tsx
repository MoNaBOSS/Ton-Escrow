import { useEffect, ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { useSubscription } from "@/hooks/useSubscription";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { TonConnectUIProvider } from "@tonconnect/ui-react";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { ErrorBoundary } from "@/components/system/ErrorBoundary";
import { WalletSessionsProvider } from "@/hooks/useWalletSessions";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import Wallets from "./pages/Wallets";
import Settings from "./pages/Settings";
import Analytics from "./pages/Analytics";
import Referral from "./pages/Referral";
import Escrow from "./pages/Escrow";
import GoodiesCallback from "./pages/GoodiesCallback";
import Admin from "./pages/Admin";
import NotFound from "./pages/NotFound";
import { GoodiesQueueProvider } from "@/components/telegram/GoodiesQueueProvider";
import { AnnouncementBanner } from "@/components/layout/AnnouncementBanner";
import { MaintenanceScreen } from "@/components/layout/MaintenanceScreen";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { TMAProvider, useTMA } from "@/hooks/useTMA";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 5 * 60 * 1000, // 5 minutes
    },
  },
});

// TON Connect manifest URL - must use published URL since preview requires auth
const manifestUrl = "https://nexusflowtech.pro/tonconnect-manifest.json";

function ProtectedRoute({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const { user, isLoading } = useAuth();
  const { settings, isLoading: settingsLoading, isAdmin } = useAdminSettings();
  // Trigger subscription check + expiration cleanup on every protected route
  useSubscription();

  if (isLoading || settingsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  // Maintenance mode blocks non-admin users
  if (settings.maintenance_mode && !isAdmin) {
    return <MaintenanceScreen />;
  }

  // Admin-only routes redirect non-admins to dashboard
  if (adminOnly && !isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const { isTMA, isReady: tmaReady } = useTMA();

  if (isLoading || !tmaReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  // In TMA, skip landing page and go straight to auth
  if (isTMA && children && (children as any)?.type === Landing) {
    return <Navigate to="/auth" replace />;
  }

  return <>{children}</>;
}

// Safe wrapper for TonConnectUIProvider that handles errors gracefully.
// IMPORTANT: Never remove TonConnectUIProvider from the tree — doing so
// causes a Rules-of-Hooks violation in useTonConnect consumers.
function SafeTonConnectProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const handleRejection = (event: PromiseRejectionEvent) => {
      // Ignore TON Connect SDK noise (analytics, reconnect, etc.)
      const reason = event.reason;
      if (
        reason &&
        (String(reason).includes("TON_CONNECT_SDK") ||
          String(reason?.message).includes("TON_CONNECT_SDK"))
      ) {
        event.preventDefault();
        return;
      }
      console.error("Unhandled rejection:", reason);
      toast.error("An unexpected error occurred. Please try again.");
      event.preventDefault();
    };

    const handleError = (event: ErrorEvent) => {
      const msg = event.error?.message ?? event.message ?? "";
      // Ignore TON Connect SDK errors – they don't affect app state
      if (msg.includes("TON_CONNECT_SDK")) return;
      console.error("Global error:", event.error ?? msg);
      toast.error("An unexpected error occurred. Please try again.");
    };

    window.addEventListener("unhandledrejection", handleRejection);
    window.addEventListener("error", handleError);
    return () => {
      window.removeEventListener("unhandledrejection", handleRejection);
      window.removeEventListener("error", handleError);
    };
  }, []);

  return (
    <ErrorBoundary
      onError={(error) => {
        console.error("TonConnect provider error (provider kept alive):", error);
      }}
    >
      <TonConnectUIProvider manifestUrl={manifestUrl}>
        <WalletSessionsProvider>
          {children}
        </WalletSessionsProvider>
      </TonConnectUIProvider>
    </ErrorBoundary>
  );
}

const App = () => (
  <ErrorBoundary>
    <SafeTonConnectProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <TMAProvider>
              <AuthProvider>
                <GoodiesQueueProvider>
                <AnnouncementBanner />
                  <Routes>
                    <Route
                      path="/"
                      element={
                        <PublicRoute>
                          <Landing />
                        </PublicRoute>
                      }
                    />
                    <Route
                      path="/auth"
                      element={
                        <PublicRoute>
                          <Auth />
                        </PublicRoute>
                      }
                    />
                    <Route
                      path="/dashboard"
                      element={
                        <ProtectedRoute>
                          <Dashboard />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/wallets"
                      element={
                        <ProtectedRoute>
                          <Wallets />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/settings"
                      element={
                        <ProtectedRoute>
                          <Settings />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/analytics"
                      element={
                        <ProtectedRoute>
                          <Analytics />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/referral"
                      element={
                        <ProtectedRoute>
                          <Referral />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/escrow"
                      element={
                        <ProtectedRoute adminOnly>
                          <Escrow />
                        </ProtectedRoute>
                      }
                    />
                    <Route path="/goodies/callback" element={<GoodiesCallback />} />
                    <Route
                      path="/admin"
                      element={
                        <ProtectedRoute>
                          <Admin />
                        </ProtectedRoute>
                      }
                    />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </GoodiesQueueProvider>
              </AuthProvider>
            </TMAProvider>
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </SafeTonConnectProvider>
  </ErrorBoundary>
);

export default App;
