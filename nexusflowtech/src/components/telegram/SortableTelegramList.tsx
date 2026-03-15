import React, { useRef } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { GripVertical } from "lucide-react";
import { CustodialWalletCard } from "@/components/wallets/CustodialWalletCard";
import { GracePeriodOverlay } from "@/components/subscription/GracePeriodOverlay";
import type { GoodiesWallet } from "@/hooks/useGoodiesWallets";
import type { GoodiesNftAsset, GoodiesOffchainAsset } from "@/hooks/useGoodiesAssets";
import type { QueueItem } from "@/hooks/useGoodiesActionQueue";
import type { WalletData } from "@/components/wallets/types";
import type { CollectionStats } from "@/hooks/useLatestFloorPrices";

interface TelegramAccountRef {
  id: string;
  telegram_id: string;
}

interface SortableTelegramListProps {
  wallets: GoodiesWallet[];
  onReorder: (wallets: GoodiesWallet[]) => void;
  formatUsdValue: (ton: number) => string;
  excessTelegramIds?: Set<string>;
  telegramAccounts?: TelegramAccountRef[];
  gracePeriodEndsAt?: string | null;
  onRenew?: () => void;
  onConnectGoodies?: (telegramAccountId: string) => void;
  onReconnectGoodies?: (telegramAccountId: string) => void;
  onRefresh?: () => void;
  // Asset props
  getAssets?: (telegramAccountId: string) => { nfts: GoodiesNftAsset[]; offchain: GoodiesOffchainAsset[]; isLoading: boolean };
  onFetchAssets?: (telegramAccountId: string) => void;
  // Action props
  onMint?: (telegramAccountId: string, packId: string, assetName?: string) => void | Promise<void>;
  onWithdrawNft?: (telegramAccountId: string, packId: string, isExternal: boolean, recipientAddress: string, assetName?: string) => void | Promise<void>;
  onWithdrawTon?: (telegramAccountId: string, address: string, amount: string) => void | Promise<void>;
  onSyncNfts?: (telegramAccountId: string) => void;
  // Queue props
  getQueue?: (telegramAccountId: string) => QueueItem[];
  getEstimatedTime?: (telegramAccountId: string) => number;
  hasActiveActions?: (telegramAccountId: string) => boolean;
  onCancelQueueItem?: (telegramAccountId: string, queueItemId: string) => void;
  onCancelAllQueue?: (telegramAccountId: string) => void;
  isPro?: boolean;
  linkedWallets?: WalletData[];
  allGoodiesWallets?: GoodiesWallet[];
  getFloorPrice?: (collectionAddress: string) => number | undefined;
  collectionStats?: Map<string, CollectionStats>;
  onRequestPasskeyAccess?: (onSuccess: () => void) => void;
}

export function SortableTelegramList({
  wallets,
  onReorder,
  formatUsdValue,
  excessTelegramIds,
  telegramAccounts,
  gracePeriodEndsAt,
  onRenew,
  onConnectGoodies,
  onReconnectGoodies,
  onRefresh,
  getAssets,
  onFetchAssets,
  onMint,
  onWithdrawNft,
  onWithdrawTon,
  onSyncNfts,
  getQueue,
  getEstimatedTime,
  hasActiveActions,
  onCancelQueueItem,
  onCancelAllQueue,
  isPro,
  linkedWallets,
  allGoodiesWallets,
  getFloorPrice,
  collectionStats,
  onRequestPasskeyAccess,
}: SortableTelegramListProps) {
  return (
    <Reorder.Group axis="y" values={wallets} onReorder={onReorder} className="space-y-3">
      {wallets.map((wallet, i) => {
        const telegramAccount = telegramAccounts?.find(a => a.telegram_id === wallet.telegramId);
        const isExcess = telegramAccount ? excessTelegramIds?.has(telegramAccount.id) ?? false : false;
        const assets = getAssets?.(wallet.telegramAccountId);
        const queue = getQueue?.(wallet.telegramAccountId) || [];
        const estTime = getEstimatedTime?.(wallet.telegramAccountId) || 0;
        const active = hasActiveActions?.(wallet.telegramAccountId) || false;

        return (
          <SortableTelegramItem
            key={wallet.telegramAccountId}
            wallet={wallet}
            formatUsdValue={formatUsdValue}
            index={i}
            isExcess={isExcess}
            gracePeriodEndsAt={gracePeriodEndsAt}
            onRenew={onRenew}
            onConnectGoodies={onConnectGoodies}
            onReconnectGoodies={onReconnectGoodies}
            onRefresh={onRefresh}
            nftAssets={assets?.nfts}
            offchainAssets={assets?.offchain}
            isLoadingAssets={assets?.isLoading}
            onFetchAssets={onFetchAssets}
            onMint={onMint}
            onWithdrawNft={onWithdrawNft}
            onWithdrawTon={onWithdrawTon}
            onSyncNfts={onSyncNfts}
            queueItems={queue}
            estimatedTime={estTime}
            hasActiveActions={active}
            onCancelQueueItem={onCancelQueueItem}
            onCancelAllQueue={onCancelAllQueue}
            isPro={isPro}
            linkedWallets={linkedWallets}
            allGoodiesWallets={allGoodiesWallets}
            currentTelegramAccountId={wallet.telegramAccountId}
            getFloorPrice={getFloorPrice}
            collectionStats={collectionStats}
            onRequestPasskeyAccess={onRequestPasskeyAccess}
          />
        );
      })}
    </Reorder.Group>
  );
}

interface SortableTelegramItemProps {
  wallet: GoodiesWallet;
  formatUsdValue: (ton: number) => string;
  index: number;
  isExcess: boolean;
  gracePeriodEndsAt?: string | null;
  onRenew?: () => void;
  onConnectGoodies?: (telegramAccountId: string) => void;
  onReconnectGoodies?: (telegramAccountId: string) => void;
  onRefresh?: () => void;
  nftAssets?: GoodiesNftAsset[];
  offchainAssets?: GoodiesOffchainAsset[];
  isLoadingAssets?: boolean;
  onFetchAssets?: (telegramAccountId: string) => void;
  onMint?: (telegramAccountId: string, packId: string) => void;
  onWithdrawNft?: (telegramAccountId: string, packId: string, isExternal: boolean, recipientAddress: string, assetName?: string) => void;
  onWithdrawTon?: (telegramAccountId: string, address: string, amount: string) => void;
  onSyncNfts?: (telegramAccountId: string) => void;
  queueItems?: QueueItem[];
  estimatedTime?: number;
  hasActiveActions?: boolean;
  onCancelQueueItem?: (telegramAccountId: string, queueItemId: string) => void;
  onCancelAllQueue?: (telegramAccountId: string) => void;
  isPro?: boolean;
  linkedWallets?: WalletData[];
  allGoodiesWallets?: GoodiesWallet[];
  currentTelegramAccountId?: string;
  getFloorPrice?: (collectionAddress: string) => number | undefined;
  collectionStats?: Map<string, CollectionStats>;
  onRequestPasskeyAccess?: (onSuccess: () => void) => void;
}

function SortableTelegramItem({
  wallet,
  formatUsdValue,
  index,
  isExcess,
  gracePeriodEndsAt,
  onRenew,
  onConnectGoodies,
  onReconnectGoodies,
  onRefresh,
  nftAssets,
  offchainAssets,
  isLoadingAssets,
  onFetchAssets,
  onMint,
  onWithdrawNft,
  onWithdrawTon,
  onSyncNfts,
  queueItems,
  estimatedTime,
  hasActiveActions,
  onCancelQueueItem,
  onCancelAllQueue,
  isPro,
  linkedWallets,
  allGoodiesWallets,
  currentTelegramAccountId,
  getFloorPrice,
  collectionStats,
  onRequestPasskeyAccess,
}: SortableTelegramItemProps) {
  const controls = useDragControls();
  const isDraggingRef = useRef(false);

  return (
    <Reorder.Item
      value={wallet}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => { isDraggingRef.current = true; }}
      onDragEnd={() => { setTimeout(() => { isDraggingRef.current = false; }, 150); }}
      className="relative"
    >
      <div className="relative">
        {isExcess && (
          <GracePeriodOverlay
            gracePeriodEndsAt={gracePeriodEndsAt ?? null}
            onRenew={onRenew}
          />
        )}
        <div className={isExcess ? "pointer-events-none blur-sm select-none" : ""}>
          <CustodialWalletCard
            wallet={wallet}
            formatUsdValue={formatUsdValue}
            index={index}
            onConnectGoodies={onConnectGoodies}
            onReconnectGoodies={onReconnectGoodies}
            onRefresh={onRefresh}
            nftAssets={nftAssets}
            offchainAssets={offchainAssets}
            isLoadingAssets={isLoadingAssets}
            onFetchAssets={onFetchAssets}
            onMint={onMint}
            onWithdrawNft={onWithdrawNft}
            onWithdrawTon={onWithdrawTon}
            onSyncNfts={onSyncNfts}
            queueItems={queueItems}
            estimatedTime={estimatedTime}
            hasActiveActions={hasActiveActions}
            onCancelQueueItem={onCancelQueueItem}
            onCancelAllQueue={onCancelAllQueue}
            isPro={isPro}
            linkedWallets={linkedWallets}
            otherGoodiesWallets={allGoodiesWallets?.filter(g => g.telegramAccountId !== currentTelegramAccountId)}
            getFloorPrice={getFloorPrice}
            collectionStats={collectionStats}
            onRequestPasskeyAccess={onRequestPasskeyAccess}
            dragHandle={
              <button
                className="flex items-center justify-center w-4 self-stretch cursor-grab active:cursor-grabbing text-muted-foreground/50 hover:text-muted-foreground transition-colors touch-none flex-shrink-0 -ml-1"
                onPointerDown={(e) => { e.stopPropagation(); controls.start(e); }}
              >
                <GripVertical className="h-3.5 w-3.5" />
              </button>
            }
          />
        </div>
      </div>
    </Reorder.Item>
  );
}
