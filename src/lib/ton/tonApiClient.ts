/**
 * Shared TonAPI fetch helper with automatic fallback
 * when the configured API key is invalid (401 responses).
 */

let _keyDisabled = false;

function getAuthHeaders(): HeadersInit {
  if (_keyDisabled) return {};
  const key = typeof import.meta !== "undefined" ? import.meta.env?.VITE_TONAPI_KEY : undefined;
  if (key) return { Authorization: `Bearer ${key}` };
  return {};
}

/**
 * Fetch from TonAPI with automatic retry on 401 (bad key).
 * Once a 401 is detected, the key is disabled for the session.
 */
export async function fetchTonApi(url: string, extraHeaders?: HeadersInit): Promise<Response> {
  const headers = { ...getAuthHeaders(), ...extraHeaders };
  const res = await fetch(url, { headers });

  if (res.status === 401 && !_keyDisabled) {
    console.warn("[tonApiClient] TonAPI returned 401 — disabling invalid key, retrying without auth");
    _keyDisabled = true;
    return fetch(url, { headers: extraHeaders });
  }

  return res;
}

/** Get current auth headers (respects disabled state) */
export function tonApiHeaders(): HeadersInit {
  return getAuthHeaders();
}
