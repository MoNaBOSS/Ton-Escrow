import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useUserTelegram } from "@/hooks/useUserTelegram";
import { useGoodiesActionQueue } from "@/hooks/useGoodiesActionQueue";
import { FloatingQueuePanel } from "@/components/telegram/FloatingQueuePanel";

const GoodiesQueueContext = createContext<ReturnType<typeof useGoodiesActionQueue> | null>(null);

export function GoodiesQueueProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { accounts, fetchAccounts } = useUserTelegram(user?.id);
  const queue = useGoodiesActionQueue();
  const { fetchQueue, startPolling, getAllQueueItems, getTotalEstimatedTime, cancelQueueItem, cancelAllQueue, retryQueueItem } = queue;

  useEffect(() => {
    if (!user?.id) return;
    fetchAccounts();
  }, [user?.id, fetchAccounts]);

  useEffect(() => {
    if (!user?.id || accounts.length === 0) return;

    accounts.forEach((account) => {
      fetchQueue(account.id);
      startPolling(account.id);
    });
  }, [user?.id, accounts, fetchQueue, startPolling]);

  const queueAccountInfos = useMemo(
    () =>
      accounts.map((a) => ({
        telegramAccountId: a.id,
        label: a.telegram_username ? `@${a.telegram_username}` : a.telegram_first_name || a.telegram_id,
      })),
    [accounts],
  );

  const allQueueItems = getAllQueueItems();
  const totalQueueEta = getTotalEstimatedTime();

  return (
    <GoodiesQueueContext.Provider value={queue}>
      {children}
      <FloatingQueuePanel
        items={allQueueItems}
        totalEstimatedSeconds={totalQueueEta}
        onCancelQueueItem={cancelQueueItem}
        onCancelAllQueue={cancelAllQueue}
        onRetryQueueItem={retryQueueItem}
        accounts={queueAccountInfos}
      />
    </GoodiesQueueContext.Provider>
  );
}

export function useGoodiesQueue() {
  const ctx = useContext(GoodiesQueueContext);
  if (!ctx) {
    throw new Error("useGoodiesQueue must be used within GoodiesQueueProvider");
  }
  return ctx;
}
