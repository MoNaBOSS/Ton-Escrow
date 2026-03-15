import { Check, Loader2, X, CircleDot } from "lucide-react";
import { cn } from "@/lib/utils";

export type BatchStatus = "pending" | "active" | "done" | "failed";

export interface BatchStepperState {
  totalBatches: number;
  batchStatuses: BatchStatus[];
}

interface BatchProgressStepperProps {
  state: BatchStepperState;
  batchSize?: number;
  totalItems?: number;
}

export function BatchProgressStepper({
  state,
  batchSize = 3,
  totalItems,
}: BatchProgressStepperProps) {
  const { totalBatches, batchStatuses } = state;

  if (totalBatches <= 1) return null;

  return (
    <div className="p-3 rounded-lg bg-muted/30 border border-border space-y-2">
      <p className="text-xs font-medium text-muted-foreground">
        📦 Batch Progress — {totalItems ?? totalBatches * batchSize} NFTs across{" "}
        {totalBatches} transactions
      </p>
      <div className="flex items-center gap-1.5">
        {Array.from({ length: totalBatches }).map((_, idx) => {
          const status = batchStatuses[idx] ?? "pending";
          const itemsInBatch =
            totalItems != null
              ? Math.min(batchSize, totalItems - idx * batchSize)
              : batchSize;

          return (
            <div key={idx} className="flex items-center gap-1.5 flex-1">
              {/* Step indicator */}
              <div
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors w-full justify-center",
                  status === "done" && "bg-primary/15 text-primary border border-primary/30",
                  status === "active" && "bg-accent/15 text-accent-foreground border border-accent/40 animate-pulse",
                  status === "failed" && "bg-destructive/15 text-destructive border border-destructive/30",
                  status === "pending" && "bg-muted/50 text-muted-foreground border border-border/50"
                )}
              >
                {status === "done" && <Check className="h-3 w-3 shrink-0" />}
                {status === "active" && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
                {status === "failed" && <X className="h-3 w-3 shrink-0" />}
                {status === "pending" && <CircleDot className="h-3 w-3 shrink-0 opacity-40" />}
                <span className="truncate">
                  Tx {idx + 1}
                  <span className="hidden sm:inline"> ({itemsInBatch} NFT{itemsInBatch > 1 ? "s" : ""})</span>
                </span>
              </div>

              {/* Connector line between steps */}
              {idx < totalBatches - 1 && (
                <div
                  className={cn(
                    "h-px w-2 shrink-0",
                    batchStatuses[idx] === "done" ? "bg-primary/40" : "bg-border/50"
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Helper to initialise a fresh stepper state.
 */
export function createBatchStepperState(
  totalItems: number,
  batchSize = 3
): BatchStepperState {
  const totalBatches = Math.ceil(totalItems / batchSize);
  return {
    totalBatches,
    batchStatuses: Array.from({ length: totalBatches }, () => "pending" as BatchStatus),
  };
}

/**
 * Immutably update a single batch status.
 */
export function updateBatchStatus(
  state: BatchStepperState,
  batchIndex: number,
  status: BatchStatus
): BatchStepperState {
  const newStatuses = [...state.batchStatuses];
  newStatuses[batchIndex] = status;
  return { ...state, batchStatuses: newStatuses };
}
