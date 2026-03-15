export interface WalletData {
  id: string;
  wallet_address: string;
  wallet_name: string | null;
  chain: string;
  is_active: boolean;
  connected_at?: string;
  connection_type: "linked" | "tracked";
  display_order: number;
  is_favourite: boolean;
  is_primary: boolean;
}

export interface NFTData {
  id: string;
  name: string;
  image: string | null;
  walletId: string;
  address: string;
  collection?: string;
  collectionAddress?: string;
  addedAt?: string;
  trust?: string;
  isSbt?: boolean;
  contractBroken?: boolean;
}

export interface WalletBalance {
  walletId: string;
  balance: number;
  nftCount: number;
}

export interface CachedAsset {
  id: string;
  wallet_id: string;
  asset_type: "nft" | "jetton" | "ton";
  asset_address: string | null;
  asset_name: string | null;
  asset_symbol: string | null;
  asset_image_url: string | null;
  asset_metadata: Record<string, unknown> | null;
  balance: number | null;
  last_synced_at: string;
}
