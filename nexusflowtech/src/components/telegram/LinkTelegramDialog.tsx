import { useState, useRef, useCallback, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Send, Loader2, AlertCircle, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useDeepLinkFlow } from "@/hooks/useDeepLinkFlow";

interface TelegramAuthData {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

declare global {
  interface Window {
    onTelegramLinkAuth?: (user: TelegramAuthData) => void;
  }
}

interface LinkTelegramDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLinked: () => void;
  trigger?: React.ReactNode;
  /** When true, uses bot deep link flow instead of widget */
  requiresSessionSwitch?: boolean;
}

export function LinkTelegramDialog({
  open,
  onOpenChange,
  onLinked,
  trigger,
  requiresSessionSwitch = false,
}: LinkTelegramDialogProps) {
  const [isLinking, setIsLinking] = useState(false);
  const [botName, setBotName] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [widgetLoaded, setWidgetLoaded] = useState(false);
  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const widgetWrapperRef = useRef<HTMLDivElement | null>(null);
  const scriptLoadedRef = useRef(false);

  const deepLinkFlow = useDeepLinkFlow({ open, onLinked, onOpenChange });

  const handleTelegramAuth = useCallback(
    async (user: TelegramAuthData) => {
      setIsLinking(true);
      try {
        const { data, error } = await supabase.functions.invoke("link-telegram", {
          body: user,
        });

        if (error) {
          const errorBody = typeof error === "object" && "message" in error ? error.message : String(error);
          if (errorBody.includes("already linked")) {
            toast.error("This Goodies account is already linked.");
          } else {
            throw error;
          }
          return;
        }

        if (data?.error) {
          toast.error(data.error);
          return;
        }

        toast.success("Telegram account linked successfully!");
        onOpenChange(false);
        onLinked();
      } catch (error) {
        console.error("Link Goodies error:", error);
        toast.error("Failed to link Goodies account. Please try again.");
      } finally {
        setIsLinking(false);
      }
    },
    [onLinked, onOpenChange],
  );

  // Cleanup: remove the isolated widget wrapper from the DOM
  const cleanupWidget = useCallback(() => {
    if (widgetWrapperRef.current) {
      widgetWrapperRef.current.remove();
      widgetWrapperRef.current = null;
    }
    scriptLoadedRef.current = false;
    setWidgetLoaded(false);
  }, []);

  const loadWidget = useCallback(
    (name: string) => {
      if (!widgetContainerRef.current || scriptLoadedRef.current) return;

      window.onTelegramLinkAuth = handleTelegramAuth;

      const wrapper = document.createElement("div");
      wrapper.style.display = "flex";
      wrapper.style.justifyContent = "center";
      widgetWrapperRef.current = wrapper;

      const script = document.createElement("script");
      script.src = "https://telegram.org/js/telegram-widget.js?22";
      script.setAttribute("data-telegram-login", name);
      script.setAttribute("data-size", "large");
      script.setAttribute("data-radius", "8");
      script.setAttribute("data-onauth", "onTelegramLinkAuth(user)");
      script.setAttribute("data-request-access", "write");
      script.async = true;
      script.onload = () => setWidgetLoaded(true);

      wrapper.appendChild(script);
      widgetContainerRef.current.appendChild(wrapper);
      scriptLoadedRef.current = true;
    },
    [handleTelegramAuth],
  );

  // Fetch bot name when dialog opens; cleanup when it closes
  useEffect(() => {
    if (!open) {
      cleanupWidget();
      setSetupError(null);
      setBotName(null);
      return;
    }

    const fetchBotName = async () => {
      try {
        const { data, error } = await supabase.functions.invoke("telegram-auth", {
          method: "GET",
        });

        if (error || data?.setup_required) {
          setSetupError(
            data?.error || "Telegram authentication is not configured. Please set up TELEGRAM_BOT_TOKEN.",
          );
          return;
        }

        const name = data?.bot_name as string;
        if (!name) {
          setSetupError("Telegram Bot name is not configured.");
          return;
        }

        setBotName(name);

        // Auto-start deep link flow for session switch mode
        if (requiresSessionSwitch) {
          deepLinkFlow.createLinkRequest();
        }
      } catch {
        setSetupError("Failed to load Telegram configuration.");
      }
    };

    fetchBotName();
  }, [open, cleanupWidget, requiresSessionSwitch]);

  // Load widget once bot name is available (only for non-session-switch mode)
  useEffect(() => {
    if (botName && open && !requiresSessionSwitch && widgetContainerRef.current && !scriptLoadedRef.current) {
      loadWidget(botName);
    }
  }, [botName, open, requiresSessionSwitch, loadWidget]);

  // Keep callback reference up to date
  useEffect(() => {
    window.onTelegramLinkAuth = handleTelegramAuth;
  }, [handleTelegramAuth]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupWidget();
      delete window.onTelegramLinkAuth;
    };
  }, [cleanupWidget]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="glass-card border-border">
        <DialogHeader>
          <DialogTitle className="font-display">Link Goodies Account</DialogTitle>
          <DialogDescription>
            {requiresSessionSwitch
              ? "Link a different Goodies account via the Telegram bot"
              : "Connect your Goodies account to access your custodial wallet"}
          </DialogDescription>
        </DialogHeader>
        <div className="py-4">
          {isLinking ? (
            <div className="text-center py-6">
              <Loader2 className="h-10 w-10 mx-auto mb-3 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Linking your Goodies account...</p>
            </div>
          ) : setupError ? (
            <div className="glass-card p-6 rounded-lg text-center space-y-3">
              <AlertCircle className="h-10 w-10 mx-auto text-accent" />
              <p className="text-sm font-medium">Setup Required</p>
              <p className="text-xs text-muted-foreground">{setupError}</p>
            </div>
          ) : requiresSessionSwitch ? (
            <DeepLinkContent
              status={deepLinkFlow.status}
              deepLink={deepLinkFlow.deepLink}
              error={deepLinkFlow.error}
              onRetry={deepLinkFlow.createLinkRequest}
            />
          ) : (
            <div className="glass-card p-6 rounded-lg text-center space-y-4">
              <Send className="h-10 w-10 mx-auto text-primary" />
              <p className="text-sm text-muted-foreground">
                Click the Telegram button below to authenticate and link your account
              </p>
              <div
                ref={widgetContainerRef}
                className="flex justify-center min-h-[44px] items-center"
              >
                {!widgetLoaded && (
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DeepLinkContent({
  status,
  deepLink,
  error,
  onRetry,
}: {
  status: string;
  deepLink: string | null;
  error: string | null;
  onRetry: () => void;
}) {
  if (status === "loading") {
    return (
      <div className="glass-card p-6 rounded-lg text-center space-y-3">
        <Loader2 className="h-10 w-10 mx-auto animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Generating link...</p>
      </div>
    );
  }

  if (status === "error" || error) {
    return (
      <div className="glass-card p-6 rounded-lg text-center space-y-4">
        <AlertCircle className="h-10 w-10 mx-auto text-destructive" />
        <p className="text-sm text-muted-foreground">{error || "Something went wrong"}</p>
        <Button onClick={onRetry} variant="outline" size="sm">
          Try Again
        </Button>
      </div>
    );
  }

  if (status === "waiting" && deepLink) {
    return (
      <div className="glass-card p-6 rounded-lg text-center space-y-4">
        <Send className="h-10 w-10 mx-auto text-primary" />
        <div className="space-y-2">
          <p className="text-sm font-medium">Open in Telegram</p>
          <p className="text-xs text-muted-foreground">
            Click the button below to open Telegram. Choose which account you want to link, then tap <strong>Start</strong> in the bot chat.
          </p>
        </div>
        <Button asChild className="w-full gap-2">
          <a href={deepLink} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" />
            Open in Telegram
          </a>
        </Button>
        <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground pt-2">
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>Waiting for confirmation...</span>
        </div>
      </div>
    );
  }

  return null;
}
