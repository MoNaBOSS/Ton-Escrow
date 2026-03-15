/**
 * Maps raw technical / SDK error strings to user-friendly messages.
 * Falls back to a generic message so users never see stack traces or SDK codes.
 */

const patterns: [RegExp, string][] = [
  // --- user-initiated cancellations ---
  [/user\s*reject/i, "You cancelled the transaction in your wallet."],
  [/user\s*declined/i, "You cancelled the transaction in your wallet."],
  [/cancelled\s*by\s*user/i, "You cancelled the transaction in your wallet."],

  // --- wallet / connection issues ---
  [/BadRequestError|wallet\s*declined/i, "Your wallet rejected the transaction. This wallet may not support smart contract interactions. Try using Tonkeeper or another non-custodial wallet."],
  [/TON_CONNECT_SDK.*(?!BadRequest)/i, "Wallet connection error. Please reconnect your wallet and try again."],
  [/bridge.*disconnect/i, "Lost connection to your wallet. Please reconnect and try again."],
  [/wallet.*not.*connected/i, "Your wallet is not connected. Please connect it first."],
  [/connect.*modal/i, "Could not open wallet connection. Please try again."],

  // --- buffer / internal ---
  [/buffer/i, "An internal error occurred. Please refresh the page and try again."],

  // --- network / API ---
  [/fetch|network|timeout|ECONNREFUSED/i, "Network error. Please check your connection and try again."],
  [/rate\s*limit/i, "Too many requests. Please wait a moment and try again."],
  [/unauthorized|401/i, "Session expired. Please sign in again."],
  [/403|forbidden/i, "You don't have permission to perform this action."],
  [/500|internal\s*server/i, "Something went wrong on our end. Please try again shortly."],

  // --- payment ---
  [/invalid\s*payment/i, "Payment could not be verified. Please try again."],
  [/insufficient\s*funds/i, "Insufficient funds in your wallet."],
];

/**
 * Convert an error (string, Error, or unknown) into a short, user-facing message.
 *
 * @param error  The raw error value caught in a try/catch or returned from an API.
 * @param fallback  Optional custom fallback message if no pattern matches.
 */
export function friendlyError(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error ?? "");

  for (const [regex, friendly] of patterns) {
    if (regex.test(raw)) return friendly;
  }

  return fallback;
}

/** Returns true when the error indicates the user intentionally cancelled. */
export function isUserCancellation(error: unknown): boolean {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error ?? "");
  return /user\s*(reject|declined|cancel)/i.test(raw);
}
