import TonConnect from "@tonconnect/sdk";
import type { IStorage, SendTransactionRequest } from "@tonconnect/sdk";
import { Address } from "@ton/core";

const MANIFEST_URL = "https://nexusflowtech.pro/tonconnect-manifest.json";
const STORAGE_PREFIX = "nf-wallet-";
const SESSION_REGISTRY_KEY = "nf-wallet-sessions";

/**
 * localStorage wrapper that namespaces all keys per wallet address,
 * implementing the IStorage interface required by TonConnect SDK.
 */
class PrefixedStorage implements IStorage {
  private readonly prefix: string;

  constructor(walletAddress: string) {
    // Use raw address for consistent key naming
    this.prefix = `${STORAGE_PREFIX}${walletAddress}-`;
  }

  async setItem(key: string, value: string): Promise<void> {
    localStorage.setItem(this.prefix + key, value);
  }

  async getItem(key: string): Promise<string | null> {
    return localStorage.getItem(this.prefix + key);
  }

  async removeItem(key: string): Promise<void> {
    localStorage.removeItem(this.prefix + key);
  }

  /** Remove all keys belonging to this wallet */
  clearAll(): void {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(this.prefix)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  }
}

/**
 * Keys used by the TonConnect UI provider in default localStorage
 */
export const TC_STORAGE_KEYS = [
  "ton-connect-storage_bridge-connection",
  "ton-connect-storage_last-event-id",
  "ton-connect-storage_http-bridge-gateway",
  "ton-connect-ui_wallet-info",
  "ton-connect-ui_preferred-wallet",
  "ton-connect-ui_last-selected-wallet-info",
];

/**
 * Clear the TonConnect UI provider's localStorage keys WITHOUT sending
 * a disconnect RPC to the wallet app.  This preserves any captured
 * per-wallet sessions that share the same bridge session keys.
 */
export function clearUIProviderStorage(): void {
  TC_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
}

export type SessionStatus = "connected" | "disconnected" | "restoring";

interface SessionEntry {
  connector: TonConnect;
  storage: PrefixedStorage;
  status: SessionStatus;
  unsubscribe: (() => void) | null;
}

type StatusChangeCallback = (
  address: string,
  status: SessionStatus
) => void;

/**
 * Manages multiple independent TonConnect SDK instances — one per wallet.
 * Each instance uses isolated PrefixedStorage, allowing parallel bridge sessions.
 */
export class WalletSessionManager {
  private sessions = new Map<string, SessionEntry>();
  private statusListeners = new Set<StatusChangeCallback>();

  /** Normalise address for map key — always raw hex format */
  private normalizeKey(address: string): string {
    return normalizeAddressToRaw(address);
  }

  /** Subscribe to status changes for any wallet */
  onStatusChange(cb: StatusChangeCallback): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  private notifyStatusChange(address: string, status: SessionStatus): void {
    this.statusListeners.forEach((cb) => cb(address, status));
  }

  /** Get list of all registered wallet addresses */
  getRegisteredAddresses(): string[] {
    return this.loadRegistry();
  }

  /** Get all addresses with active (connected) sessions */
  getActiveAddresses(): string[] {
    const active: string[] = [];
    this.sessions.forEach((entry, key) => {
      if (entry.status === "connected") active.push(key);
    });
    return active;
  }

  /** Check if a specific wallet has an active session */
  isSessionActive(address: string): boolean {
    const key = this.normalizeKey(address);
    const entry = this.sessions.get(key);
    return entry ? entry.status === "connected" : false;
  }

  /** Get session status for a wallet */
  getSessionStatus(address: string): SessionStatus {
    const key = this.normalizeKey(address);
    return this.sessions.get(key)?.status ?? "disconnected";
  }

  /** Get the TonConnect connector for a specific wallet */
  getConnector(address: string): TonConnect | null {
    const key = this.normalizeKey(address);
    return this.sessions.get(key)?.connector ?? null;
  }

  /**
   * Capture the current TonConnect UI provider session and create
   * a dedicated SDK instance for the given wallet address.
   */
  async captureCurrentSession(walletAddress: string): Promise<boolean> {
    const key = this.normalizeKey(walletAddress);

    try {
      // 1. Create prefixed storage for this wallet
      const storage = new PrefixedStorage(key);

      // 2. MOVE UI provider session data to the prefixed storage
      //    (copy then delete originals so the UI provider loses its
      //     session without sending a disconnect RPC to the wallet app)
      for (const storageKey of TC_STORAGE_KEYS) {
        const value = localStorage.getItem(storageKey);
        if (value !== null) {
          await storage.setItem(storageKey, value);
        }
      }
      // Delete originals – the UI provider no longer owns this session
      clearUIProviderStorage();

      // 3. Create a new TonConnect SDK instance with the prefixed storage
      const connector = new TonConnect({
        manifestUrl: MANIFEST_URL,
        storage,
      });

      // 4. Restore the connection from the copied data
      const entry: SessionEntry = {
        connector,
        storage,
        status: "restoring",
        unsubscribe: null,
      };

      // Subscribe to status changes on this connector
      const unsub = connector.onStatusChange(
        (wallet) => {
          const newStatus: SessionStatus = wallet ? "connected" : "disconnected";
          entry.status = newStatus;
          this.notifyStatusChange(key, newStatus);
        },
        (err) => {
          console.error(`[WalletSessionManager] Error for ${key}:`, err);
          entry.status = "disconnected";
          this.notifyStatusChange(key, "disconnected");
        }
      );
      entry.unsubscribe = unsub;

      this.sessions.set(key, entry);
      this.saveToRegistry(key);

      await connector.restoreConnection();

      // Check if restore succeeded
      if (connector.connected) {
        entry.status = "connected";
        this.notifyStatusChange(key, "connected");
      } else {
        entry.status = "disconnected";
        this.notifyStatusChange(key, "disconnected");
      }

      console.log(
        `[WalletSessionManager] Session captured for ${walletAddress}: ${entry.status}`
      );
      return entry.status === "connected";
    } catch (err) {
      console.error(
        `[WalletSessionManager] Failed to capture session for ${walletAddress}:`,
        err
      );
      return false;
    }
  }

  /**
   * Restore all previously saved sessions on app startup.
   */
  async restoreAllSessions(): Promise<void> {
    const addresses = this.loadRegistry();
    console.log(
      `[WalletSessionManager] Restoring ${addresses.length} sessions...`
    );

    const promises = addresses.map(async (address) => {
      try {
        const storage = new PrefixedStorage(address);
        const connector = new TonConnect({
          manifestUrl: MANIFEST_URL,
          storage,
        });

        const entry: SessionEntry = {
          connector,
          storage,
          status: "restoring",
          unsubscribe: null,
        };

        const unsub = connector.onStatusChange(
          (wallet) => {
            const newStatus: SessionStatus = wallet
              ? "connected"
              : "disconnected";
            entry.status = newStatus;
            this.notifyStatusChange(address, newStatus);
          },
          (err) => {
            console.error(
              `[WalletSessionManager] Restore error for ${address}:`,
              err
            );
            entry.status = "disconnected";
            this.notifyStatusChange(address, "disconnected");
          }
        );
        entry.unsubscribe = unsub;

        this.sessions.set(address, entry);

        await connector.restoreConnection();

        if (connector.connected) {
          entry.status = "connected";
        } else {
          entry.status = "disconnected";
        }

        console.log(
          `[WalletSessionManager] Restored ${address}: ${entry.status}`
        );
      } catch (err) {
        console.error(
          `[WalletSessionManager] Failed to restore ${address}:`,
          err
        );
      }
    });

    await Promise.allSettled(promises);
  }

  /**
   * Send a transaction through a specific wallet's SDK instance.
   * Includes a timeout to prevent the promise from hanging forever
   * when the TonConnect bridge connection has silently dropped.
   */
  async sendTransaction(
    walletAddress: string,
    transaction: SendTransactionRequest
  ): Promise<{ boc: string }> {
    const key = this.normalizeKey(walletAddress);
    const entry = this.sessions.get(key);

    if (!entry?.connector) {
      throw new Error(`No session found for wallet ${walletAddress}`);
    }

    if (!entry.connector.connected) {
      throw new Error(`Wallet ${walletAddress} is not connected`);
    }

    // Race the actual send against a timeout.
    // TonConnect bridge connections can silently drop, causing the
    // sendTransaction promise to hang indefinitely.
    const SEND_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes (matches validUntil)

    const sendPromise = entry.connector.sendTransaction(transaction);

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(
          new Error(
            "Transaction request timed out. The wallet may not have received the request. " +
            "Please check your wallet app — if you already approved the transaction, " +
            "it may still be processing on-chain."
          )
        );
      }, SEND_TIMEOUT_MS);
    });

    const result = await Promise.race([sendPromise, timeoutPromise]);
    return { boc: result.boc };
  }

  /**
   * Remove a wallet session (cleanup on wallet deletion).
   */
  async removeSession(walletAddress: string): Promise<void> {
    const key = this.normalizeKey(walletAddress);
    const entry = this.sessions.get(key);

    if (entry) {
      // Unsubscribe from status changes
      entry.unsubscribe?.();

      // Disconnect if connected
      try {
        if (entry.connector.connected) {
          await entry.connector.disconnect();
        }
      } catch {
        // Ignore disconnect errors during cleanup
      }

      // Clear prefixed storage
      entry.storage.clearAll();

      // Remove from map
      this.sessions.delete(key);
    }

    // Remove from registry
    this.removeFromRegistry(key);

    console.log(`[WalletSessionManager] Session removed for ${walletAddress}`);
  }

  /**
   * Get the wallet app's universal URL for opening the app.
   * Reads from the stored TonConnect UI wallet info captured during session setup.
   */
  getWalletAppUrl(address: string): string | null {
    const key = this.normalizeKey(address);
    const prefix = `${STORAGE_PREFIX}${key}-`;
    try {
      const raw =
        localStorage.getItem(prefix + "ton-connect-ui_last-selected-wallet-info") ??
        localStorage.getItem(prefix + "ton-connect-ui_wallet-info");
      if (!raw) return null;
      const info = JSON.parse(raw);
      return info.universalLink ?? info.universalUrl ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Open the wallet application via universal link.
   * MUST be called synchronously from a user-gesture handler
   * to avoid popup blockers.
   */
  openWalletApp(address: string): boolean {
    let url = this.getWalletAppUrl(address);

    // Fallback: try the UI provider's default (non-prefixed) storage.
    // This covers wallets connected via UI provider whose session hasn't
    // been captured to the session manager yet.
    if (!url) {
      try {
        const raw =
          localStorage.getItem("ton-connect-ui_last-selected-wallet-info") ??
          localStorage.getItem("ton-connect-ui_wallet-info");
        if (raw) {
          const info = JSON.parse(raw);
          url = info.universalLink ?? info.universalUrl ?? null;
        }
      } catch {
        // ignore
      }
    }

    if (!url) {
      console.warn("[WalletSessionManager] No wallet app URL found for", address);
      return false;
    }

    // Telegram Wallet: ensure attach=wallet is present to open the
    // mini-app directly instead of the intermediate bot page.
    if (url.includes("t.me/wallet") && !url.includes("attach=wallet")) {
      url += url.includes("?") ? "&attach=wallet" : "?attach=wallet";
    }

    const target = url.includes("?") ? `${url}&ret=back` : `${url}?ret=back`;
    console.log("[WalletSessionManager] Opening wallet app:", target);

    // Use a disposable <a> element instead of window.open to avoid
    // popup-blocker issues and ensure the opener page is never navigated.
    // noopener prevents the new tab from referencing/navigating this page.
    try {
      const a = document.createElement("a");
      a.href = target;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      // Ultimate fallback
      window.open(target, "_blank", "noopener,noreferrer");
    }
    return true;
  }

  /** Persist address to localStorage registry */
  private saveToRegistry(address: string): void {
    const addresses = this.loadRegistry();
    if (!addresses.includes(address)) {
      addresses.push(address);
      localStorage.setItem(SESSION_REGISTRY_KEY, JSON.stringify(addresses));
    }
  }

  /** Load address list from registry */
  private loadRegistry(): string[] {
    try {
      const raw = localStorage.getItem(SESSION_REGISTRY_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  /** Remove address from registry */
  private removeFromRegistry(address: string): void {
    const addresses = this.loadRegistry().filter((a) => a !== address);
    localStorage.setItem(SESSION_REGISTRY_KEY, JSON.stringify(addresses));
  }

  /** Destroy all sessions (for testing / cleanup) */
  async destroyAll(): Promise<void> {
    for (const [, entry] of this.sessions) {
      entry.unsubscribe?.();
      try {
        if (entry.connector.connected) {
          await entry.connector.disconnect();
        }
      } catch {
        // ignore
      }
      entry.storage.clearAll();
    }
    this.sessions.clear();
    localStorage.removeItem(SESSION_REGISTRY_KEY);
  }
}

/**
 * Normalize any TON address format (user-friendly or raw) to a
 * canonical lowercase raw hex string for consistent map lookups.
 */
export function normalizeAddressToRaw(address: string): string {
  try {
    return Address.parse(address).toRawString().toLowerCase();
  } catch {
    return address.toLowerCase();
  }
}

/** Singleton instance */
export const walletSessionManager = new WalletSessionManager();
