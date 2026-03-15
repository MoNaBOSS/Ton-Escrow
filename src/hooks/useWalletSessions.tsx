import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
} from "react";
import {
  walletSessionManager,
  normalizeAddressToRaw,
  type SessionStatus,
} from "@/lib/ton/walletSessionManager";
import type { SendTransactionRequest } from "@tonconnect/sdk";

interface WalletSessionsContextValue {
  /** Capture the current TonConnect UI session for a wallet */
  captureSession: (walletAddress: string) => Promise<boolean>;
  /** Check if a wallet has an active session */
  isConnected: (walletAddress: string) => boolean;
  /** Get session status for a wallet */
  getStatus: (walletAddress: string) => SessionStatus;
  /** Send a transaction through a specific wallet's session */
  sendTransaction: (
    walletAddress: string,
    transaction: SendTransactionRequest
  ) => Promise<{ boc: string }>;
  /** Remove a wallet session (cleanup) */
  removeSession: (walletAddress: string) => Promise<void>;
  /** Map of address -> status for triggering re-renders */
  sessionStatuses: Map<string, SessionStatus>;
  /** Whether sessions have been restored on startup */
  isRestored: boolean;
}

const WalletSessionsContext = createContext<WalletSessionsContextValue | null>(
  null
);

export function WalletSessionsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sessionStatuses, setSessionStatuses] = useState<
    Map<string, SessionStatus>
  >(new Map());
  const [isRestored, setIsRestored] = useState(false);
  const restoredRef = useRef(false);

  // Restore all saved sessions on mount
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;

    const restore = async () => {
      await walletSessionManager.restoreAllSessions();

      // Build initial status map
      const addresses = walletSessionManager.getRegisteredAddresses();
      const statusMap = new Map<string, SessionStatus>();
      addresses.forEach((addr) => {
        statusMap.set(addr, walletSessionManager.getSessionStatus(addr));
      });
      setSessionStatuses(statusMap);
      setIsRestored(true);
    };

    restore();
  }, []);

  // Subscribe to status changes
  useEffect(() => {
    const unsub = walletSessionManager.onStatusChange((address, status) => {
      setSessionStatuses((prev) => {
        const next = new Map(prev);
        next.set(address, status);
        return next;
      });
    });

    return unsub;
  }, []);

  const captureSession = useCallback(async (walletAddress: string) => {
    const result = await walletSessionManager.captureCurrentSession(walletAddress);
    // Update local status map using canonical raw address
    const key = normalizeAddressToRaw(walletAddress);
    setSessionStatuses((prev) => {
      const next = new Map(prev);
      next.set(key, walletSessionManager.getSessionStatus(key));
      return next;
    });
    return result;
  }, []);

  const isConnected = useCallback(
    (walletAddress: string) => {
      const key = normalizeAddressToRaw(walletAddress);
      return sessionStatuses.get(key) === "connected";
    },
    [sessionStatuses]
  );

  const getStatus = useCallback(
    (walletAddress: string) => {
      const key = normalizeAddressToRaw(walletAddress);
      return sessionStatuses.get(key) ?? "disconnected";
    },
    [sessionStatuses]
  );

  const sendTransaction = useCallback(
    async (walletAddress: string, transaction: SendTransactionRequest) => {
      return walletSessionManager.sendTransaction(walletAddress, transaction);
    },
    []
  );

  const removeSession = useCallback(async (walletAddress: string) => {
    await walletSessionManager.removeSession(walletAddress);
    const key = normalizeAddressToRaw(walletAddress);
    setSessionStatuses((prev) => {
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  }, []);

  const value = useMemo<WalletSessionsContextValue>(
    () => ({
      captureSession,
      isConnected,
      getStatus,
      sendTransaction,
      removeSession,
      sessionStatuses,
      isRestored,
    }),
    [
      captureSession,
      isConnected,
      getStatus,
      sendTransaction,
      removeSession,
      sessionStatuses,
      isRestored,
    ]
  );

  return (
    <WalletSessionsContext.Provider value={value}>
      {children}
    </WalletSessionsContext.Provider>
  );
}

export function useWalletSessions(): WalletSessionsContextValue {
  const ctx = useContext(WalletSessionsContext);
  if (!ctx) {
    throw new Error(
      "useWalletSessions must be used within a WalletSessionsProvider"
    );
  }
  return ctx;
}
