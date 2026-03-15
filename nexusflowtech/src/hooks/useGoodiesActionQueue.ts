import { useState, useCallback, useRef, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface QueueItem {
  id: string;
  action_type: string;
  action_params: Record<string, unknown>;
  status: "pending" | "in_progress" | "completed" | "failed" | "cancelled";
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  estimated_duration_seconds: number;
  display_order: number;
  telegram_account_id?: string;
}

interface QueueCompletionEvent {
  action_type: string;
  action_params: Record<string, unknown>;
  status: string;
}

export function useGoodiesActionQueue() {
  const [queueByAccount, setQueueByAccount] = useState<Record<string, QueueItem[]>>({});
  const pollIntervals = useRef<Record<string, ReturnType<typeof setInterval>>>({});
  const processingRef = useRef<Set<string>>(new Set());
  const completionHandlersRef = useRef<Record<string, Set<(item: QueueCompletionEvent) => void>>>({});
  const queueRef = useRef<Record<string, QueueItem[]>>({});
  queueRef.current = queueByAccount;

  const fetchQueue = useCallback(async (telegramAccountId: string) => {
    const { data, error } = await supabase.functions.invoke("goodies-api", {
      body: { action: "get_queue", telegramAccountId },
    });

    if (!error && data?.queue) {
      const now = Date.now();
      const STALE_MS = 60_000; // ignore completed/failed items older than 60s
      const normalized = (data.queue as QueueItem[])
        .map((item) => ({
          ...item,
          telegram_account_id: item.telegram_account_id ?? telegramAccountId,
        }))
        .filter((item) => {
          if (item.status === "pending" || item.status === "in_progress") return true;
          const completedAt = item.completed_at ? new Date(item.completed_at).getTime() : 0;
          return completedAt > 0 && now - completedAt < STALE_MS;
        });
      normalized.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setQueueByAccount((prev) => ({ ...prev, [telegramAccountId]: normalized }));
    }
  }, []);

  const executeAction = useCallback(async (
    telegramAccountId: string,
    actionType: string,
    actionParams: Record<string, unknown> = {}
  ) => {
    const { data, error } = await supabase.functions.invoke("goodies-api", {
      body: { action: "execute_action", telegramAccountId, actionType, actionParams },
    });

    if (error || data?.error) {
      throw new Error(data?.error || "Action failed");
    }

    return data;
  }, []);

  const stopPolling = useCallback((telegramAccountId: string) => {
    if (pollIntervals.current[telegramAccountId]) {
      clearInterval(pollIntervals.current[telegramAccountId]);
      delete pollIntervals.current[telegramAccountId];
    }
  }, []);

  const notifyCompletion = useCallback((telegramAccountId: string, item: QueueCompletionEvent) => {
    const handlers = completionHandlersRef.current[telegramAccountId];
    if (!handlers || handlers.size === 0) return;
    handlers.forEach((handler) => {
      try {
        handler(item);
      } catch (error) {
        console.warn("Queue completion handler failed", error);
      }
    });
  }, []);

  const processLoop = useCallback(async (telegramAccountId: string) => {
    if (processingRef.current.has(telegramAccountId)) return;
    processingRef.current.add(telegramAccountId);

    try {
      while (true) {
        const { data } = await supabase.functions.invoke("goodies-api", {
          body: { action: "process_queue", telegramAccountId },
        });

        await fetchQueue(telegramAccountId);

        const status = data?.result?.status;

        if (status === "completed" || status === "failed") {
          if (status === "completed" && data?.result) {
            const rawActionParams = data.result.action_params;
            const normalizedActionParams =
              rawActionParams && typeof rawActionParams === "object"
                ? (rawActionParams as Record<string, unknown>)
                : {};

            notifyCompletion(telegramAccountId, {
              action_type: data.result.action_type || "",
              action_params: { ...normalizedActionParams, telegramAccountId },
              status,
            });
          }
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }

        if (status === "retry") {
          await new Promise((r) => setTimeout(r, 10000));
          continue;
        }

        if (status === "in_progress") {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }

        if (status === "cancelled") {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }

        break;
      }
    } finally {
      processingRef.current.delete(telegramAccountId);
    }

    const queue = queueRef.current[telegramAccountId] || [];
    const hasActive = queue.some((q) => q.status === "pending" || q.status === "in_progress");
    if (!hasActive) {
      stopPolling(telegramAccountId);
    }
  }, [fetchQueue, notifyCompletion, stopPolling]);

  const startPolling = useCallback((telegramAccountId: string) => {
    if (pollIntervals.current[telegramAccountId]) return;

    processLoop(telegramAccountId);

    pollIntervals.current[telegramAccountId] = setInterval(async () => {
      await fetchQueue(telegramAccountId);

      const queue = queueRef.current[telegramAccountId] || [];
      const hasActive = queue.some((q) => q.status === "pending" || q.status === "in_progress");

      if (!hasActive) {
        stopPolling(telegramAccountId);
      } else if (!processingRef.current.has(telegramAccountId)) {
        processLoop(telegramAccountId);
      }
    }, 8000);
  }, [fetchQueue, stopPolling, processLoop]);

  const registerCompletionHandler = useCallback((
    telegramAccountId: string,
    handler: (item: QueueCompletionEvent) => void,
  ) => {
    if (!completionHandlersRef.current[telegramAccountId]) {
      completionHandlersRef.current[telegramAccountId] = new Set();
    }
    completionHandlersRef.current[telegramAccountId].add(handler);

    return () => {
      completionHandlersRef.current[telegramAccountId]?.delete(handler);
      if (completionHandlersRef.current[telegramAccountId]?.size === 0) {
        delete completionHandlersRef.current[telegramAccountId];
      }
    };
  }, []);

  const enqueueAction = useCallback(async (
    telegramAccountId: string,
    actionType: string,
    actionParams: Record<string, unknown> = {}
  ) => {
    const { data, error } = await supabase.functions.invoke("goodies-api", {
      body: { action: "enqueue_action", telegramAccountId, actionType, actionParams },
    });

    if (error || data?.error) {
      throw new Error(data?.error || "Enqueue failed");
    }

    await fetchQueue(telegramAccountId);
    startPolling(telegramAccountId);
    return data;
  }, [fetchQueue, startPolling]);

  const cancelQueueItem = useCallback(async (telegramAccountId: string, queueItemId: string) => {
    const { data, error } = await supabase.functions.invoke("goodies-api", {
      body: { action: "cancel_queue_item", queueItemId },
    });

    if (error || data?.error) {
      console.warn("Cancel queue item warning:", data?.error || error);
    }

    await fetchQueue(telegramAccountId);
  }, [fetchQueue]);

  const cancelAllQueue = useCallback(async (telegramAccountId: string) => {
    const { data, error } = await supabase.functions.invoke("goodies-api", {
      body: { action: "cancel_all_queue", telegramAccountId },
    });

    if (error || data?.error) {
      throw new Error(data?.error || "Cancel all failed");
    }

    await fetchQueue(telegramAccountId);
  }, [fetchQueue]);

  const retryQueueItem = useCallback(async (telegramAccountId: string, queueItemId: string) => {
    const { data, error } = await supabase.functions.invoke("goodies-api", {
      body: { action: "retry_queue_item", telegramAccountId, queueItemId },
    });

    if (error || data?.error) {
      throw new Error(data?.error || "Retry failed");
    }

    await fetchQueue(telegramAccountId);
    startPolling(telegramAccountId);
  }, [fetchQueue, startPolling]);

  const getQueue = useCallback((telegramAccountId: string): QueueItem[] => {
    return (queueByAccount[telegramAccountId] || []).filter((item) => item.action_type !== "sync_nfts" && item.status !== "cancelled");
  }, [queueByAccount]);

  const getEstimatedTime = useCallback((telegramAccountId: string): number => {
    const queue = queueByAccount[telegramAccountId] || [];
    return queue
      .filter((q) => q.status === "pending" || q.status === "in_progress")
      .reduce((sum, item) => {
        if (item.status === "in_progress" && item.started_at) {
          const elapsed = (Date.now() - new Date(item.started_at).getTime()) / 1000;
          return sum + Math.max(0, item.estimated_duration_seconds - elapsed);
        }
        return sum + item.estimated_duration_seconds;
      }, 0);
  }, [queueByAccount]);

  const hasActiveActions = useCallback((telegramAccountId: string): boolean => {
    const queue = queueByAccount[telegramAccountId] || [];
    return queue.some((q) => q.status === "pending" || q.status === "in_progress");
  }, [queueByAccount]);

  const getAllQueueItems = useCallback((): QueueItem[] => {
    return Object.entries(queueByAccount)
      .flatMap(([accountId, items]) =>
        items.map((item) => ({ ...item, telegram_account_id: item.telegram_account_id ?? accountId }))
      )
      .filter((item) => item.action_type !== "sync_nfts" && item.status !== "cancelled");
  }, [queueByAccount]);

  const getTotalEstimatedTime = useCallback((): number => {
    return Object.keys(queueByAccount).reduce((sum, accountId) => sum + getEstimatedTime(accountId), 0);
  }, [queueByAccount, getEstimatedTime]);

  useEffect(() => {
    return () => {
      Object.values(pollIntervals.current).forEach(clearInterval);
    };
  }, []);

  return {
    fetchQueue,
    executeAction,
    enqueueAction,
    cancelQueueItem,
    cancelAllQueue,
    retryQueueItem,
    processQueue: processLoop,
    getQueue,
    getEstimatedTime,
    hasActiveActions,
    startPolling,
    registerCompletionHandler,
    getAllQueueItems,
    getTotalEstimatedTime,
  };
}
