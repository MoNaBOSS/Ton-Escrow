import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";

type Status = "loading" | "success" | "error" | "denied";

export default function GoodiesCallback() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState<Status>("loading");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const error = searchParams.get("error");
    const code = searchParams.get("code");
    const state = searchParams.get("state");

    if (error === "access_denied") {
      setStatus("denied");
      setTimeout(() => window.close(), 2000);
      return;
    }

    if (!code || !state) {
      setStatus("error");
      setErrorMsg("Missing authorization code or state.");
      return;
    }

    (async () => {
      try {
        // Call edge function directly without auth header — state is the proof of identity
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

        const res = await fetch(`${supabaseUrl}/functions/v1/goodies-oauth`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: anonKey,
          },
          body: JSON.stringify({ action: "exchange_code", code, state }),
        });

        const data = await res.json();
        const tmaReturnUrl = typeof data?.tmaReturnUrl === "string" ? data.tmaReturnUrl : null;

        if (data?.error) {
          setStatus("error");
          setErrorMsg(data.error);
          return;
        }

        setStatus("success");
        // Notify the dashboard window
        try {
          localStorage.setItem("goodies_oauth_complete", Date.now().toString());
        } catch { /* ignore storage errors */ }
        try {
          if (window.opener) {
            window.opener.postMessage({ type: "goodies_oauth_complete" }, "*");
          }
        } catch { /* cross-origin — ignore */ }

        // Try closing first; if blocked (common in system browser), deep-link back to Telegram/TMA
        setTimeout(() => {
          try {
            window.close();
          } catch {
            /* ignore */
          }

          // If close was ignored and we're still visible, force return to Telegram
          window.setTimeout(() => {
            if (document.visibilityState !== "visible") return;
            if (tmaReturnUrl) {
              window.location.replace(tmaReturnUrl);
              return;
            }
            window.location.replace("https://t.me");
          }, 250);
        }, 1500);
      } catch (err: any) {
        setStatus("error");
        setErrorMsg(err?.message || "Unexpected error");
      }
    })();
  }, [searchParams]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="glass-card rounded-2xl p-8 max-w-sm w-full text-center space-y-4">
        {status === "loading" && (
          <>
            <Loader2 className="h-12 w-12 text-primary animate-spin mx-auto" />
            <p className="text-muted-foreground">Connecting your Goodies account…</p>
          </>
        )}
        {status === "success" && (
          <>
            <CheckCircle className="h-12 w-12 text-green-500 mx-auto" />
            <p className="font-semibold text-lg">Connected!</p>
            <p className="text-sm text-muted-foreground">This window will close automatically.</p>
          </>
        )}
        {status === "denied" && (
          <>
            <XCircle className="h-12 w-12 text-muted-foreground mx-auto" />
            <p className="font-semibold">Authorization denied</p>
            <p className="text-sm text-muted-foreground">This window will close automatically.</p>
          </>
        )}
        {status === "error" && (
          <>
            <XCircle className="h-12 w-12 text-destructive mx-auto" />
            <p className="font-semibold">Connection failed</p>
            <p className="text-sm text-muted-foreground">{errorMsg}</p>
            <button
              onClick={() => window.close()}
              className="mt-4 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
            >
              Close
            </button>
          </>
        )}
      </div>
    </div>
  );
}
