import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Send, Loader2, AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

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
    TelegramLoginWidget?: {
      dataOnauth: (user: TelegramAuthData) => void;
    };
    onTelegramAuth?: (user: TelegramAuthData) => void;
  }
}

interface TelegramLoginButtonProps {
  botName?: string;
}

export const TelegramLoginButton = React.forwardRef<HTMLDivElement, TelegramLoginButtonProps>(function TelegramLoginButton({ botName }, ref) {
  const [isLoading, setIsLoading] = useState(false);
  const [showSetupDialog, setShowSetupDialog] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const navigate = useNavigate();
  const widgetRef = useRef<HTMLDivElement>(null);
  const scriptLoaded = useRef(false);

  const handleTelegramAuth = async (user: TelegramAuthData) => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("telegram-auth", {
        body: user,
      });

      if (error) {
        throw error;
      }

      if (data.setup_required) {
        setSetupError(data.error);
        setShowSetupDialog(true);
        return;
      }

      if (data.redirect_url) {
        // Use the magic link to complete authentication
        window.location.href = data.redirect_url;
      } else {
        toast.success("Successfully authenticated with Telegram!");
        navigate("/dashboard");
      }
    } catch (error) {
      console.error("Telegram auth error:", error);
      
      if (error instanceof Error && error.message.includes("not configured")) {
        setSetupError("Telegram authentication is not yet configured.");
        setShowSetupDialog(true);
      } else {
        toast.error("Failed to authenticate with Telegram. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const loadTelegramWidget = (name: string) => {
    if (!name || scriptLoaded.current) return;

    // Set up the callback
    window.onTelegramAuth = handleTelegramAuth;

    // Create and append the Telegram widget script
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", name);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-radius", "8");
    script.setAttribute("data-onauth", "onTelegramAuth(user)");
    script.setAttribute("data-request-access", "write");
    script.async = true;

    if (widgetRef.current) {
      widgetRef.current.innerHTML = "";
      widgetRef.current.appendChild(script);
      scriptLoaded.current = true;
    }
  };

  const handleClick = async () => {
    // First check if Telegram auth is configured
    setIsLoading(true);
    
    try {
      const { data, error } = await supabase.functions.invoke("telegram-auth", {
        method: "GET",
      });

      if (data?.setup_required) {
        setSetupError(data.error);
        setShowSetupDialog(true);
        return;
      }

      const effectiveBotName = (botName?.trim() || (data?.bot_name as string) || "").trim();

      // If configured but no bot name provided, show error
      if (!effectiveBotName) {
        setSetupError("Telegram Bot name is not configured in the application.");
        setShowSetupDialog(true);
        return;
      }

      // Load the widget
      loadTelegramWidget(effectiveBotName);
      
      // Show a toast to guide the user
      toast.info("Click the Telegram widget below to authenticate", {
        duration: 5000,
      });
      
    } catch (error) {
      // Check if it's a setup error
      if (error instanceof Error && error.message.includes("503")) {
        setSetupError("Telegram authentication is not yet configured.");
        setShowSetupDialog(true);
      } else {
        // For other errors, still try to show the widget if bot name exists
        if (botName) {
          loadTelegramWidget(botName);
          toast.info("Click the Telegram widget to authenticate");
        } else {
          setSetupError("Telegram authentication is not yet configured.");
          setShowSetupDialog(true);
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <div className="space-y-3">
        <Button
          variant="outline"
          size="lg"
          className="w-full h-12"
          onClick={handleClick}
          disabled={isLoading}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Send className="h-4 w-4 mr-2" />
          )}
          Continue with Telegram
        </Button>
        
        {/* Hidden widget container that appears after clicking */}
        <div ref={widgetRef} className="flex justify-center" />
      </div>

      <Dialog open={showSetupDialog} onOpenChange={setShowSetupDialog}>
        <DialogContent className="glass-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-accent" />
              Telegram Setup Required
            </DialogTitle>
            <DialogDescription className="space-y-4 pt-4">
              <p>
                To enable Telegram authentication, you need to:
              </p>
              <ol className="list-decimal list-inside space-y-2 text-sm">
                <li>
                  Create a Telegram Bot via{" "}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    @BotFather
                  </a>
                </li>
                <li>Set the bot domain to your app URL in BotFather</li>
                <li>
                  Add the <code className="px-1 py-0.5 bg-muted rounded text-xs">TELEGRAM_BOT_TOKEN</code> secret in your project settings
                </li>
                <li>
                  Update the app with your bot username
                </li>
              </ol>
              <p className="text-xs text-muted-foreground mt-4">
                {setupError}
              </p>
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => setShowSetupDialog(false)}>
              Got it
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
});

TelegramLoginButton.displayName = "TelegramLoginButton";
