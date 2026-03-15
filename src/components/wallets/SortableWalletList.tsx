import React, { useRef, useCallback } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { GripVertical } from "lucide-react";
import { WalletCard } from "./WalletCard";
import type { WalletData, NFTData, WalletBalance } from "./types";
import type { GoodiesWallet } from "@/hooks/useGoodiesWallets";
import type { CollectionStats } from "@/hooks/useLatestFloorPrices";

interface SortableWalletListProps {
  wallets: WalletData[];
  onReorder: (wallets: WalletData[]) => void;
  getWalletBalance: (walletId: string) => WalletBalance | undefined;
  getWalletNfts: (walletId: string) => NFTData[];
  allWallets: WalletData[];
  isNftNew: (nft: NFTData) => boolean;
  formatUsdValue: (ton: number) => string;
  isTrackedList?: boolean;
  onToggleFavourite?: (walletId: string, isFavourite: boolean) => void;
  onSyncAssets?: () => void;
  gracePeriodExcessIds?: Set<string>;
  gracePeriodEndsAt?: string | null;
  onSetPrimary?: (walletId: string) => void;
  onRenew?: () => void;
  getFloorPrice?: (collectionAddress: string) => number | undefined;
  collectionStats?: Map<string, CollectionStats>;
  goodiesWallets?: GoodiesWallet[];
  onTransferComplete?: (recipientAddress: string) => void;
  onRemoveNfts?: (nftAddresses: string[]) => void;
  /** Whether wallet assets are currently being synced */
  isSyncing?: boolean;
}

export function SortableWalletList({
  wallets,
  onReorder,
  getWalletBalance,
  getWalletNfts,
  allWallets,
  isNftNew,
  formatUsdValue,
  isTrackedList = false,
  onToggleFavourite,
  onSyncAssets,
  gracePeriodExcessIds,
  gracePeriodEndsAt,
  onSetPrimary,
  onRenew,
  getFloorPrice,
  collectionStats,
  goodiesWallets,
  onTransferComplete,
  onRemoveNfts,
  isSyncing,
}: SortableWalletListProps) {
  return (
    <Reorder.Group
      axis="y"
      values={wallets}
      onReorder={onReorder}
      className="space-y-3"
    >
      {wallets.map((wallet) => (
        <SortableWalletItem
          key={wallet.id}
          wallet={wallet}
          balance={getWalletBalance(wallet.id)}
          nfts={getWalletNfts(wallet.id)}
          allWallets={allWallets}
          isNftNew={isNftNew}
          formatUsdValue={formatUsdValue}
          isTrackedWallet={isTrackedList}
          onToggleFavourite={isTrackedList ? undefined : onToggleFavourite}
          onSyncAssets={onSyncAssets}
          gracePeriodExcessIds={gracePeriodExcessIds}
          gracePeriodEndsAt={gracePeriodEndsAt}
          onSetPrimary={onSetPrimary}
          onRenew={onRenew}
          getFloorPrice={getFloorPrice}
          collectionStats={collectionStats}
          goodiesWallets={goodiesWallets}
          onTransferComplete={onTransferComplete}
          onRemoveNfts={onRemoveNfts}
          isSyncing={isSyncing}
        />
      ))}
    </Reorder.Group>
  );
}

interface SortableWalletItemProps {
  wallet: WalletData;
  balance: WalletBalance | undefined;
  nfts: NFTData[];
  allWallets: WalletData[];
  isNftNew: (nft: NFTData) => boolean;
  formatUsdValue: (ton: number) => string;
  isTrackedWallet?: boolean;
  onToggleFavourite?: (walletId: string, isFavourite: boolean) => void;
  onSyncAssets?: () => void;
  gracePeriodExcessIds?: Set<string>;
  gracePeriodEndsAt?: string | null;
  onSetPrimary?: (walletId: string) => void;
  onRenew?: () => void;
  getFloorPrice?: (collectionAddress: string) => number | undefined;
  collectionStats?: Map<string, CollectionStats>;
  goodiesWallets?: GoodiesWallet[];
  onTransferComplete?: (recipientAddress: string) => void;
  onRemoveNfts?: (nftAddresses: string[]) => void;
  isSyncing?: boolean;
}

function SortableWalletItem({
  wallet,
  balance,
  nfts,
  allWallets,
  isNftNew,
  formatUsdValue,
  isTrackedWallet,
  onToggleFavourite,
  onSyncAssets,
  gracePeriodExcessIds,
  gracePeriodEndsAt,
  onSetPrimary,
  onRenew,
  getFloorPrice,
  collectionStats,
  goodiesWallets,
  onTransferComplete,
  onRemoveNfts,
  isSyncing,
}: SortableWalletItemProps) {
  const controls = useDragControls();
  const isDraggingRef = useRef(false);

  const suppressClick = useCallback(() => isDraggingRef.current, []);

  return (
    <Reorder.Item
      value={wallet}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => { isDraggingRef.current = true; }}
      onDragEnd={() => { setTimeout(() => { isDraggingRef.current = false; }, 150); }}
      className="relative"
    >
      <div>
        <WalletCard
          wallet={wallet}
          balance={balance}
          nfts={nfts}
          allWallets={allWallets}
          isNftNew={isNftNew}
          formatUsdValue={formatUsdValue}
          isTrackedWallet={isTrackedWallet}
          onToggleFavourite={isTrackedWallet ? undefined : onToggleFavourite}
          onSyncAssets={onSyncAssets}
          gracePeriodExcessIds={gracePeriodExcessIds}
          gracePeriodEndsAt={gracePeriodEndsAt}
          onSetPrimary={onSetPrimary}
          onRenew={onRenew}
          getFloorPrice={getFloorPrice}
          collectionStats={collectionStats}
          goodiesWallets={goodiesWallets?.filter(g => g.address).map(g => ({
            telegramAccountId: g.telegramAccountId,
            address: g.address,
            displayName: g.telegramFirstName || (g.telegramUsername ? `@${g.telegramUsername}` : "Goodies User"),
          }))}
          onTransferComplete={onTransferComplete}
          onRemoveNfts={onRemoveNfts}
          isSyncing={isSyncing}
          shouldSuppressClick={suppressClick}
          inDragContext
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
    </Reorder.Item>
  );
}
