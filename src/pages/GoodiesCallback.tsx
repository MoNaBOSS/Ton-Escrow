import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";

type Status = "loading" | "success" | "error" | "denied" | "unauthenticated";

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
        // Task 5: Auth-gate — verify session before exchange
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData?.session) {
          setStatus("unauthenticated");
          return;
        }

        const { data, error: fnErr } = await supabase.functions.invoke("goodies-oauth", {
          body: { action: "exchange_code", code, state },
        });

        if (fnErr || data?.error) {
          setStatus("error");
          setErrorMsg(data?.error || fnErr?.message || "Token exchange failed");
          return;
        }

        setStatus("success");
        // Notify the dashboard window even if window.opener is unavailable after OAuth redirects
        try {
          localStorage.setItem("goodies_oauth_complete", Date.now().toString());
        } catch { /* ignore storage errors */ }
        try {
          if (window.opener) {
            window.opener.postMessage({ type: "goodies_oauth_complete" }, "*");
          }
        } catch { /* cross-origin — ignore */ }
        setTimeout(() => window.close(), 1500);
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
        {status === "unauthenticated" && (
          <>
            <XCircle className="h-12 w-12 text-destructive mx-auto" />
            <p className="font-semibold">Not logged in</p>
            <p className="text-sm text-muted-foreground">
              You must be logged in to complete this action.
            </p>
            <button
              onClick={() => window.close()}
              className="mt-4 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
            >
              Close
            </button>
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
