// Ensure Buffer polyfill is available globally BEFORE any other imports
import { Buffer } from "buffer";
if (typeof globalThis.Buffer === "undefined") {
  globalThis.Buffer = Buffer;
}

// Suppress noisy console errors from third-party libs
{
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    const first = typeof args[0] === "string" ? args[0] : "";
    // React 18.3 dev-mode forwardRef warnings
    if (import.meta.env.DEV && first.includes("Function components cannot be given refs")) {
      return;
    }
    // TON Connect SDK internal analytics noise (fires on every page load)
    if (first.includes("TON_CONNECT_SDK")) return;
    origConsoleError.apply(console, args);
  };
}

import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);
