import { supabase } from "@/integrations/supabase/client";

interface LogTonTransferParams {
  userId: string;
  walletId?: string;
  fromAddress: string;
  toAddress: string;
  amountTon: number;
  gasFee: number;
  serviceFee: number;
  boc?: string;
  metadata?: Record<string, unknown>;
}

interface LogNftTransferParams {
  userId: string;
  walletId?: string;
  fromAddress: string;
  toAddress: string;
  nftCount: number;
  gasFee: number;
  serviceFee: number;
  boc?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Log a TON transfer to the transaction history table.
 * Fire-and-forget — errors are logged but don't affect the UI.
 */
export async function logTonTransfer(params: LogTonTransferParams) {
  try {
    const { error } = await supabase.from("transaction_history").insert([{
      user_id: params.userId,
      wallet_id: params.walletId || null,
      transaction_type: "ton_transfer",
      amount_ton: params.amountTon,
      gas_fee_ton: params.gasFee,
      service_fee_ton: params.serviceFee,
      from_address: params.fromAddress,
      to_address: params.toAddress,
      transaction_boc: params.boc || null,
      status: "completed",
      metadata: (params.metadata as Record<string, string | number | boolean | null>) || null,
    }]);

    if (error) {
      console.error("[transactionLogger] Failed to log TON transfer:", error);
    }
  } catch (err) {
    console.error("[transactionLogger] Error logging TON transfer:", err);
  }
}

/**
 * Log an NFT transfer (single or batch) to the transaction history table.
 * Fire-and-forget — errors are logged but don't affect the UI.
 */
export async function logNftTransfer(params: LogNftTransferParams) {
  try {
    const { error } = await supabase.from("transaction_history").insert([{
      user_id: params.userId,
      wallet_id: params.walletId || null,
      transaction_type: "nft_transfer",
      nft_count: params.nftCount,
      gas_fee_ton: params.gasFee,
      service_fee_ton: params.serviceFee,
      from_address: params.fromAddress,
      to_address: params.toAddress,
      transaction_boc: params.boc || null,
      status: "completed",
      metadata: (params.metadata as Record<string, string | number | boolean | null>) || null,
    }]);

    if (error) {
      console.error("[transactionLogger] Failed to log NFT transfer:", error);
    }
  } catch (err) {
    console.error("[transactionLogger] Error logging NFT transfer:", err);
  }
}
