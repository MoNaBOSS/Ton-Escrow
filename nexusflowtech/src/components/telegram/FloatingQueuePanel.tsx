import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Clock, GripVertical, Loader2, CheckCircle2, XCircle, Minimize2, Maximize2, RotateCcw, Trash2 } from "lucide-react";
import type { QueueItem } from "@/hooks/useGoodiesActionQueue";
import { cn } from "@/lib/utils";

export interface AccountInfo {
  telegramAccountId: string;
  label: string; // e.g. "@username" or first name
}

interface FloatingQueuePanelProps {
  items: QueueItem[];
  totalEstimatedSeconds: number;
  onCancelQueueItem: (telegramAccountId: string, queueItemId: string) => void;
  onCancelAllQueue: (telegramAccountId: string) => void;
  onRetryQueueItem?: (telegramAccountId: string, queueItemId: string) => void;
  accounts?: AccountInfo[];
}

function formatEta(seconds: number) {
  if (seconds <= 0) return "~0s";
  if (seconds < 60) return `~${Math.ceil(seconds)}s`;
  return `~${Math.ceil(seconds / 60)}m`;
}

function actionLabel(item: QueueItem) {
  const params = item.action_params as Record<string, unknown>;
  switch (item.action_type) {
    case "mint": {
      const name = params.assetName as string | undefined;
      return name ? `Mint — ${name}` : "Mint NFT";
    }
    case "withdraw_nft": {
      const name = params.assetName as string | undefined;
      return name ? `Send NFT — ${name}` : "Send NFT";
    }
    case "withdraw_external_nft": {
      const name = params.assetName as string | undefined;
      return name ? `Send NFT — ${name}` : "Send External NFT";
    }
    case "withdraw_ton": {
      const amount = params.amount as string | undefined;
      return amount ? `Send ${amount} TON` : "Send TON";
    }
    case "sync_nfts": return "Sync NFTs";
    default: return item.action_type;
  }
}

function friendlyError(raw: string | null): string {
  if (!raw) return "Failed";
  const cleaned = raw.replace(/^[A-Za-z ]+failed \(\d+\):\s*/i, "").trim();
  if (
    cleaned.startsWith("[") ||
    cleaned.startsWith("{") ||
    cleaned.includes('"statusCode"') ||
    cleaned.includes('"timestamp"')
  ) {
    return "Something went wrong";
  }
  const lower = cleaned.toLowerCase();
  if (lower.includes("another operation is in progress")) return "Waiting for previous action…";
  if (lower.includes("insufficient") || lower.includes("not enough")) return "Insufficient balance";
  if (lower.includes("timeout") || lower.includes("timed out")) return "Request timed out";
  if (lower.includes("unauthorized") || lower.includes("401")) return "Session expired — please reconnect";
  if (lower.includes("not found") || lower.includes("404")) return "Item no longer available";
  if (lower.includes("rate limit") || lower.includes("429")) return "Too many requests — retrying shortly";
  if (lower.includes("504") || lower.includes("gateway timeout")) return "Action unavailable, try again later";
  if (lower.includes("network") || lower.includes("fetch")) return "Network error — check connection";
  if (lower.includes("unexpected end of json")) return "Server returned an empty response";
  if (lower.includes("multiple attempts") || lower.includes("unsuccessful")) return cleaned;
  return cleaned.length > 80 ? cleaned.slice(0, 77) + "…" : cleaned || "Something went wrong";
}

const PANEL_WIDTH = 360;
const PANEL_RIGHT_GAP = 24;
const PANEL_BOTTOM_GAP = 16;

const PANEL_STATE_STORAGE_KEY = "goodies_queue_panel_state_v1";

function getDefaultPanelPosition() {
  if (typeof window === "undefined") return { x: 24, y: 140 };
  return {
    x: Math.max(8, window.innerWidth - PANEL_WIDTH - PANEL_RIGHT_GAP),
    y: Math.max(8, window.innerHeight - PANEL_BOTTOM_GAP),
  };
}

function loadStoredPanelState(): { position?: { x: number; y: number }; isMinimized?: boolean } {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PANEL_STATE_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as { position?: { x: number; y: number }; isMinimized?: boolean };
  } catch {
    return {};
  }
}

function QueueItemRow({
  item,
  onCancel,
  onRetry,
}: {
  item: QueueItem;
  onCancel?: () => void;
  onRetry?: () => void;
}) {
  const isPending = item.status === "pending";
  const isProgress = item.status === "in_progress";
  const isDone = item.status === "completed";
  const isFailed = item.status === "failed";

  return (
    <div className="rounded-md border border-border bg-muted/20 p-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" /> : null}
          {isPending ? <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> : null}
          {isDone ? <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" /> : null}
          {isFailed ? <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" /> : null}
          <span className="text-xs truncate">{actionLabel(item)}</span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {isFailed && onRetry ? (
            <Button size="icon" variant="ghost" className="h-5 w-5" title="Retry" onClick={onRetry}>
              <RotateCcw className="h-3 w-3" />
            </Button>
          ) : null}
          {(isPending || isFailed) && onCancel ? (
            <Button size="icon" variant="ghost" className="h-5 w-5 text-muted-foreground hover:text-destructive" title="Remove" onClick={onCancel}>
              <Trash2 className="h-3 w-3" />
            </Button>
          ) : null}
        </div>
      </div>
      <p className="text-[10px] text-muted-foreground mt-1 break-words overflow-hidden line-clamp-2">
        {isProgress ? "In progress…" : isDone ? "Completed" : isFailed ? friendlyError(item.error_message) : item.status === "cancelled" ? "Cancelled" : "Queued"}
      </p>
    </div>
  );
}

export function FloatingQueuePanel({ items, totalEstimatedSeconds, onCancelQueueItem, onCancelAllQueue, onRetryQueueItem, accounts = [] }: FloatingQueuePanelProps) {
  const storedPanelState = useMemo(loadStoredPanelState, []);
  const [position, setPosition] = useState(() => storedPanelState.position ?? getDefaultPanelPosition());
  const [isDragging, setIsDragging] = useState(false);
  const [isMinimized, setIsMinimized] = useState(() => storedPanelState.isMinimized ?? false);
  const [dismissedTerminalIds, setDismissedTerminalIds] = useState<Set<string>>(new Set());
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const dragOffset = useRef({ x: 0, y: 0 });

  const filteredItems = useMemo(
    () => items.filter((item) => item.action_type !== "sync_nfts" && item.status !== "cancelled"),
    [items]
  );

  const activeItems = useMemo(
    () => filteredItems.filter((item) => item.status === "pending" || item.status === "in_progress"),
    [filteredItems]
  );

  const visibleItems = useMemo(
    () => filteredItems.filter((item) => !dismissedTerminalIds.has(item.id)),
    [filteredItems, dismissedTerminalIds]
  );

  // Derive which accounts actually have visible items
  const accountsWithItems = useMemo(() => {
    const ids = new Set(visibleItems.map(i => i.telegram_account_id).filter(Boolean));
    return [...ids] as string[];
  }, [visibleItems]);

  const showTabs = accountsWithItems.length > 1;

  // Auto-select first account tab
  useEffect(() => {
    if (showTabs && (!selectedAccountId || !accountsWithItems.includes(selectedAccountId))) {
      setSelectedAccountId(accountsWithItems[0]);
    }
  }, [showTabs, accountsWithItems, selectedAccountId]);

  const displayedItems = useMemo(() => {
    if (!showTabs || !selectedAccountId) return visibleItems;
    return visibleItems.filter(i => i.telegram_account_id === selectedAccountId);
  }, [visibleItems, showTabs, selectedAccountId]);

  

  useEffect(() => {
    const completed = filteredItems.filter((item) => item.status === "completed");
    if (completed.length === 0) return;

    const timers = completed.map((item) =>
      window.setTimeout(() => {
        setDismissedTerminalIds((prev) => new Set(prev).add(item.id));
      }, 15000)
    );

    return () => timers.forEach(window.clearTimeout);
  }, [filteredItems]);

  const onMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    setIsDragging(true);
    dragOffset.current = { x: e.clientX - position.x, y: e.clientY - position.y };
  };

  useEffect(() => {
    if (!isDragging) return;

    const onMove = (e: MouseEvent) => {
      const maxX = window.innerWidth - (isMinimized ? 200 : 380);
      const maxY = window.innerHeight - 16;
      setPosition({
        x: Math.min(Math.max(8, e.clientX - dragOffset.current.x), Math.max(8, maxX)),
        y: Math.min(Math.max(60, e.clientY - dragOffset.current.y), Math.max(60, maxY)),
      });
    };

    const onUp = () => setIsDragging(false);

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isDragging, isMinimized]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      PANEL_STATE_STORAGE_KEY,
      JSON.stringify({ position, isMinimized })
    );
  }, [position, isMinimized]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const clampToViewport = () => {
      const maxX = window.innerWidth - (isMinimized ? 220 : 380);
      const maxY = window.innerHeight - 16;
      setPosition((prev) => ({
        x: Math.min(Math.max(8, prev.x), Math.max(8, maxX)),
        y: Math.min(Math.max(60, prev.y), Math.max(60, maxY)),
      }));
    };

    clampToViewport();
    window.addEventListener("resize", clampToViewport);
    return () => window.removeEventListener("resize", clampToViewport);
  }, [isMinimized]);

  if (visibleItems.length === 0) return null;

  if (isMinimized) {
    return (
      <div
        className="fixed z-50 glass-card rounded-lg border border-border shadow-lg cursor-move bg-background/95 backdrop-blur-md"
        style={{ left: position.x, bottom: window.innerHeight - position.y }}
        onMouseDown={onMouseDown}
      >
        <div className="flex items-center gap-2 px-3 py-2">
          <GripVertical className="h-3 w-3 text-muted-foreground" />
          <span className="text-xs font-medium">Queue</span>
          {activeItems.length > 0 && (
            <Badge variant="outline" className="text-[10px] h-4 px-1">
              {activeItems.length}
            </Badge>
          )}
          {totalEstimatedSeconds > 0 && (
            <span className="text-[10px] text-muted-foreground">{formatEta(totalEstimatedSeconds)}</span>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5 ml-1"
            onClick={(e) => {
              e.stopPropagation();
              setIsMinimized(false);
              setPosition(prev => ({
                x: Math.min(Math.max(8, prev.x), window.innerWidth - 380),
                y: Math.min(prev.y, window.innerHeight - 16),
              }));
            }}
          >
            <Maximize2 className="h-3 w-3" />
          </Button>
        </div>
      </div>
    );
  }

  const getAccountLabel = (id: string) => {
    const info = accounts.find(a => a.telegramAccountId === id);
    return info?.label || id.slice(0, 8);
  };

  const activeAccountIds = [...new Set(activeItems.map(i => i.telegram_account_id).filter(Boolean))] as string[];

  return (
    <div
      className="fixed z-50 w-[360px] max-w-[calc(100vw-16px)] rounded-xl border border-border shadow-lg overflow-hidden bg-background/95 backdrop-blur-md"
      style={{ left: position.x, bottom: Math.max(8, window.innerHeight - position.y) }}
    >
      {/* Account tabs — only when multiple accounts have items */}
      {showTabs && (
        <div className="flex items-center gap-1 px-2 pt-2 pb-1 overflow-x-auto">
          {accountsWithItems.map(accountId => {
            const accountActive = activeItems.filter(i => i.telegram_account_id === accountId).length;
            return (
              <button
                key={accountId}
                onClick={() => setSelectedAccountId(accountId)}
                className={cn(
                  "flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0",
                  selectedAccountId === accountId
                    ? "bg-primary/10 text-primary border border-primary/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                )}
              >
                {getAccountLabel(accountId)}
                {accountActive > 0 && (
                  <Badge variant="outline" className="text-[9px] h-3.5 px-1 ml-0.5">
                    {accountActive}
                  </Badge>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Content area */}
      <div className="max-h-[45vh] overflow-y-auto p-2 space-y-1.5">
        {displayedItems.map((item) => (
          <QueueItemRow
            key={item.id}
            item={item}
            onCancel={
              (item.status === "pending" || item.status === "failed") && item.telegram_account_id
                ? () => onCancelQueueItem(item.telegram_account_id!, item.id)
                : undefined
            }
            onRetry={
              item.status === "failed" && onRetryQueueItem && item.telegram_account_id
                ? () => onRetryQueueItem(item.telegram_account_id!, item.id)
                : undefined
            }
          />
        ))}
      </div>

      {/* Header pinned at bottom — drag handle */}
      <div
        className="flex items-center justify-between px-3 py-2 border-t border-border cursor-move"
        onMouseDown={onMouseDown}
      >
        <div className="flex items-center gap-2">
          <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-sm font-medium">Goodies Queue</span>
          <Badge variant="outline" className="text-[10px] h-5">ETA {formatEta(totalEstimatedSeconds)}</Badge>
        </div>
        <div className="flex items-center gap-1">
          {activeItems.some(i => i.status === "pending") && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-[10px] text-destructive hover:text-destructive"
              onClick={() => {
                // Cancel only pending items for the selected account (or all if no tabs)
                if (showTabs && selectedAccountId) {
                  onCancelAllQueue(selectedAccountId);
                } else {
                  activeAccountIds.forEach(id => onCancelAllQueue(id));
                }
              }}
            >
              Cancel All
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5"
            onClick={() => setIsMinimized(true)}
          >
            <Minimize2 className="h-3 w-3" />
          </Button>
        </div>
      </div>
    </div>
  );
}
