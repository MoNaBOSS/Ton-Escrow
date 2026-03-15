import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface UseDeepLinkFlowOptions {
  open: boolean;
  onLinked: () => void;
  onOpenChange: (open: boolean) => void;
}

type DeepLinkStatus = "idle" | "loading" | "waiting" | "completed" | "error";

export function useDeepLinkFlow({ open, onLinked, onOpenChange }: UseDeepLinkFlowOptions) {
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<DeepLinkStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  const createLinkRequest = useCallback(async () => {
    setStatus("loading");
    setError(null);

    try {
      const { data, error: fnError } = await supabase.functions.invoke("link-telegram", {
        body: { action: "create_link_request" },
      });

      if (fnError) {
        throw new Error(fnError.message || "Failed to create link request");
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      setDeepLink(data.deep_link);
      setToken(data.token);
      setStatus("waiting");
    } catch (err) {
      console.error("Create link request error:", err);
      setError(err instanceof Error ? err.message : "Failed to create link request");
      setStatus("error");
    }
  }, []);

  // Poll for completion when status is "waiting"
  useEffect(() => {
    if (status !== "waiting" || !token || !open) return;

    const pollInterval = setInterval(async () => {
      try {
        const { data, error: queryError } = await supabase
          .from("telegram_link_requests")
          .select("status")
          .eq("token", token)
          .maybeSingle();

        if (queryError) {
          console.error("Polling error:", queryError);
          return;
        }

        if (data?.status === "completed") {
          setStatus("completed");
          toast.success("Goodies account linked successfully!");
          onOpenChange(false);
          onLinked();
        } else if (data?.status === "expired") {
          setStatus("error");
          setError("Link request expired. Please try again.");
        }
      } catch (err) {
        console.error("Polling error:", err);
      }
    }, 2000);

    // Stop polling after 10 minutes
    const timeout = setTimeout(() => {
      clearInterval(pollInterval);
      if (status === "waiting") {
        setStatus("error");
        setError("Link request expired. Please try again.");
      }
    }, 10 * 60 * 1000);

    return () => {
      clearInterval(pollInterval);
      clearTimeout(timeout);
    };
  }, [status, token, open, onLinked, onOpenChange]);

  // Reset when dialog closes
  useEffect(() => {
    if (!open) {
      setDeepLink(null);
      setToken(null);
      setStatus("idle");
      setError(null);
    }
  }, [open]);

  return {
    deepLink,
    status,
    error,
    createLinkRequest,
  };
}
