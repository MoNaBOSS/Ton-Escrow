import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

interface TMAUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  language_code?: string;
}

interface TMAContextType {
  isTMA: boolean;
  tmaUser: TMAUser | null;
  initData: string | null;
  isReady: boolean;
  close: () => void;
  showAlert: (message: string) => void;
  haptic: (type: "light" | "medium" | "heavy" | "success" | "error" | "warning") => void;
}

const TMAContext = createContext<TMAContextType>({
  isTMA: false,
  tmaUser: null,
  initData: null,
  isReady: false,
  close: () => {},
  showAlert: () => {},
  haptic: () => {},
});

// Extend window for Telegram WebApp
declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        initDataUnsafe: {
          user?: TMAUser;
          query_id?: string;
          auth_date?: number;
          hash?: string;
          start_param?: string;
        };
        ready: () => void;
        expand: () => void;
        close: () => void;
        isExpanded: boolean;
        viewportHeight: number;
        viewportStableHeight: number;
        headerColor: string;
        backgroundColor: string;
        setHeaderColor: (color: string) => void;
        setBackgroundColor: (color: string) => void;
        BackButton: {
          isVisible: boolean;
          show: () => void;
          hide: () => void;
          onClick: (cb: () => void) => void;
          offClick: (cb: () => void) => void;
        };
        MainButton: {
          text: string;
          color: string;
          textColor: string;
          isVisible: boolean;
          isActive: boolean;
          show: () => void;
          hide: () => void;
          setText: (text: string) => void;
          onClick: (cb: () => void) => void;
          offClick: (cb: () => void) => void;
        };
        HapticFeedback: {
          impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
          notificationOccurred: (type: "error" | "success" | "warning") => void;
          selectionChanged: () => void;
        };
        showAlert: (message: string, callback?: () => void) => void;
        showConfirm: (message: string, callback?: (ok: boolean) => void) => void;
        platform: string;
        version: string;
        colorScheme: "light" | "dark";
        themeParams: Record<string, string>;
        isClosingConfirmationEnabled: boolean;
        enableClosingConfirmation: () => void;
        disableClosingConfirmation: () => void;
        disableVerticalSwipes?: () => void;
        enableVerticalSwipes?: () => void;
        onEvent?: (eventType: string, callback: () => void) => void;
        offEvent?: (eventType: string, callback: () => void) => void;
        requestFullscreen?: () => void;
        openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
        safeAreaInset?: { top: number; bottom: number; left: number; right: number };
        contentSafeAreaInset?: { top: number; bottom: number; left: number; right: number };
      };
    };
  }
}

// SDK is loaded synchronously via <script> in index.html, so this is available immediately
const wa = typeof window !== "undefined" ? window.Telegram?.WebApp : undefined;
const isTelegramMiniApp = !!(wa?.initData);

export function TMAProvider({ children }: { children: ReactNode }) {
  const [isTMA] = useState(isTelegramMiniApp);
  const [tmaUser] = useState<TMAUser | null>(wa?.initDataUnsafe?.user ?? null);
  const [initData] = useState<string | null>(wa?.initData ?? null);
  const [isReady, setIsReady] = useState(!isTelegramMiniApp); // non-TMA is ready immediately
  const location = useLocation();
  const navigate = useNavigate();

  // Initialize TMA SDK — runs once
  useEffect(() => {
    if (!isTMA || !wa) {
      setIsReady(true);
      return;
    }

    // Add CSS class for fixed-position layout
    document.documentElement.classList.add("tma-mode");

    // Boot the SDK
    wa.ready();

    // Dark theme
    try {
      wa.setHeaderColor("#09090b");
      wa.setBackgroundColor("#09090b");
    } catch { /* older versions */ }

    // Apply safe area insets as CSS custom properties
    const applySafeAreaInsets = () => {
      const root = document.documentElement;
      const sa = wa.safeAreaInset ?? { top: 0, bottom: 0, left: 0, right: 0 };
      const csa = wa.contentSafeAreaInset ?? { top: 0, bottom: 0, left: 0, right: 0 };
      // Total top inset = OS safe area + Telegram content safe area (native nav bar)
      root.style.setProperty("--tma-safe-top", `${sa.top + csa.top}px`);
      root.style.setProperty("--tma-safe-bottom", `${sa.bottom + csa.bottom}px`);
      root.style.setProperty("--tma-safe-left", `${sa.left + csa.left}px`);
      root.style.setProperty("--tma-safe-right", `${sa.right + csa.right}px`);
    };

    applySafeAreaInsets();

    // Listen for safe area changes (e.g. fullscreen toggle, orientation)
    wa.onEvent?.("safeAreaChanged", applySafeAreaInsets);
    wa.onEvent?.("contentSafeAreaChanged", applySafeAreaInsets);

    // Immersive mode: expand + disable vertical swipes + fullscreen
    const enforceImmersive = () => {
      try { wa.expand(); } catch { /* ignore */ }
      try { wa.disableVerticalSwipes?.(); } catch { /* ignore */ }
      try { wa.requestFullscreen?.(); } catch { /* ignore */ }
      // Re-apply insets after mode changes
      applySafeAreaInsets();
    };

    enforceImmersive();

    // Re-enforce after delays (Telegram sometimes resets state)
    const timeouts = [250, 1000, 2000, 3500].map((delay) =>
      window.setTimeout(enforceImmersive, delay),
    );

    // Touch guard: prevent pull-down when at scroll top
    let touchStartY = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) touchStartY = e.touches[0].clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const deltaY = e.touches[0].clientY - touchStartY;
      const scrollTop = document.getElementById("root")?.scrollTop ?? 0;
      if (deltaY > 10 && scrollTop <= 0) e.preventDefault();
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });

    // Re-enforce on visibility/focus changes
    const onVisChange = () => { if (!document.hidden) enforceImmersive(); };
    const onFocus = () => enforceImmersive();
    wa.onEvent?.("viewportChanged", enforceImmersive);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisChange);

    setIsReady(true);

    return () => {
      timeouts.forEach((id) => window.clearTimeout(id));
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      wa.offEvent?.("viewportChanged", enforceImmersive);
      wa.offEvent?.("safeAreaChanged", applySafeAreaInsets);
      wa.offEvent?.("contentSafeAreaChanged", applySafeAreaInsets);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisChange);
      document.documentElement.classList.remove("tma-mode");
    };
  }, [isTMA]);

  // Handle back button
  useEffect(() => {
    if (!isTMA || !wa) return;

    const isRoot = location.pathname === "/" || location.pathname === "/dashboard";
    if (isRoot) {
      wa.BackButton.hide();
    } else {
      wa.BackButton.show();
    }

    const handleBack = () => navigate(-1);
    wa.BackButton.onClick(handleBack);
    return () => { wa.BackButton.offClick(handleBack); };
  }, [isTMA, location.pathname, navigate]);

  const close = useCallback(() => { window.Telegram?.WebApp?.close(); }, []);

  const showAlert = useCallback((message: string) => {
    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.showAlert(message);
    } else {
      alert(message);
    }
  }, []);

  const haptic = useCallback((type: "light" | "medium" | "heavy" | "success" | "error" | "warning") => {
    const hf = window.Telegram?.WebApp?.HapticFeedback;
    if (!hf) return;
    if (type === "success" || type === "error" || type === "warning") {
      hf.notificationOccurred(type);
    } else {
      hf.impactOccurred(type);
    }
  }, []);

  return (
    <TMAContext.Provider value={{ isTMA, tmaUser, initData, isReady, close, showAlert, haptic }}>
      {children}
    </TMAContext.Provider>
  );
}

export function useTMA() {
  return useContext(TMAContext);
}
