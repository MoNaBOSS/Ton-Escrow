import { useState, useEffect, useCallback } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

const COOLDOWN_SECONDS = 60;

interface GoodiesServiceErrorProps {
  onRetry: () => Promise<void> | void;
}

export function GoodiesServiceError({ onRetry }: GoodiesServiceErrorProps) {
  const [cooldown, setCooldown] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleRetry = useCallback(async () => {
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setIsRetrying(false);
      setCooldown(COOLDOWN_SECONDS);
    }
  }, [onRetry]);

  return (
    <div className="glass-card p-8 rounded-xl text-center">
      <div className="w-12 h-12 mx-auto mb-3 rounded-xl bg-destructive/10 flex items-center justify-center">
        <AlertTriangle className="h-6 w-6 text-destructive" />
      </div>
      <h3 className="font-display text-base font-semibold mb-1">
        Goodies service unavailable
      </h3>
      <p className="text-muted-foreground text-sm mb-4 max-w-xs mx-auto">
        We couldn't reach the Goodies service. Your linked accounts are safe — please try again later.
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={cooldown > 0 || isRetrying}
        onClick={handleRetry}
      >
        {isRetrying ? (
          <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <RefreshCw className="h-4 w-4 mr-2" />
        )}
        {cooldown > 0 ? `Retry in ${cooldown}s` : "Retry"}
      </Button>
    </div>
  );
}
