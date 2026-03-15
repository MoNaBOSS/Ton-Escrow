import React, { useMemo } from "react";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  Image,
  Wallet,
  Send,
  Loader2,
  Receipt,
  Fuel,
  BadgeDollarSign,
  ExternalLink,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CopyableAddress } from "@/components/ui/copyable-address";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { addressesEqual } from "@/lib/ton/nftTransfer";
import type { TransactionRecord, TransactionSummary } from "@/hooks/useTransactionHistory";

interface WalletInfo {
  id: string;
  wallet_name: string | null;
  wallet_address: string;
  connection_type: string;
}

interface TelegramInfo {
  id: string;
  telegram_username: string | null;
  telegram_first_name: string | null;
}

interface NftDetailMeta {
  address: string;
  name: string;
  image: string | null;
  collection?: string | null;
}

interface TransactionHistoryProps {
  transactions: TransactionRecord[];
  summary: TransactionSummary;
  isLoading: boolean;
  wallets: WalletInfo[];
  telegramAccounts: TelegramInfo[];
  byWallet: Map<string, TransactionRecord[]>;
  byTelegram: Map<string, TransactionRecord[]>;
}

/** Try to find a wallet name for a given address */
function resolveWalletName(address: string, wallets: WalletInfo[]): string | null {
  try {
    const match = wallets.find((w) => {
      try {
        return addressesEqual(w.wallet_address, address);
      } catch {
        return false;
      }
    });
    return match?.wallet_name || null;
  } catch {
    return null;
  }
}

/** Extract nftDetails array from transaction metadata */
function getNftDetails(tx: TransactionRecord): NftDetailMeta[] {
  const meta = tx.metadata as Record<string, unknown> | null;
  if (!meta || !Array.isArray(meta.nftDetails)) return [];
  return meta.nftDetails as NftDetailMeta[];
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="glass-card rounded-xl p-4 flex items-center gap-3">
      <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
        <Icon className="h-5 w-5 text-primary" />
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-lg font-semibold">{value}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

/** Inline address display with optional wallet name */
function AddressWithName({
  address,
  walletName,
}: {
  address: string;
  walletName: string | null;
}) {
  if (walletName) {
    return (
      <span className="inline-flex items-center gap-1">
        <span className="text-[10px] font-medium text-foreground">{walletName}</span>
        <CopyableAddress address={address} className="text-[10px] opacity-60" />
      </span>
    );
  }
  return <CopyableAddress address={address} className="text-[10px]" />;
}

/** Small NFT preview strip shown for NFT transactions */
function NftPreviewStrip({ details }: { details: NftDetailMeta[] }) {
  if (details.length === 0) return null;

  return (
    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
      {details.map((nft, idx) => (
        <div key={nft.address || idx} className="flex items-center gap-1 bg-muted/40 rounded px-1 py-0.5">
          {nft.image && (
            <img
              src={nft.image}
              alt={nft.name}
              className="w-4 h-4 rounded-sm object-cover shrink-0"
              loading="lazy"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
            />
          )}
          <span className="text-[9px] text-muted-foreground">
            {nft.name}
          </span>
        </div>
      ))}
    </div>
  );
}

function TransactionTableRow({
  tx,
  wallets,
}: {
  tx: TransactionRecord;
  wallets: WalletInfo[];
}) {
  const fromName = useMemo(() => resolveWalletName(tx.from_address, wallets), [tx.from_address, wallets]);
  const toName = useMemo(() => resolveWalletName(tx.to_address, wallets), [tx.to_address, wallets]);
  const nftDetails = useMemo(() => getNftDetails(tx), [tx]);
  const isNft = tx.transaction_type === "nft_transfer";

  return (
    <TableRow>
      <TableCell className="text-xs">
        <Badge
          variant="outline"
          className={`text-[10px] h-5 ${
            isNft ? "border-accent/30 text-accent" : "border-primary/30 text-primary"
          }`}
        >
          {isNft ? "NFT" : "TON"}
        </Badge>
      </TableCell>
      <TableCell className="text-xs">
        <div className="flex items-center gap-1">
          <AddressWithName address={tx.from_address} walletName={fromName} />
          <ArrowUpRight className="h-3 w-3 text-muted-foreground shrink-0" />
          <AddressWithName address={tx.to_address} walletName={toName} />
        </div>
        {isNft && <NftPreviewStrip details={nftDetails} />}
      </TableCell>
      <TableCell className="text-xs text-right">
        {isNft
          ? `${tx.nft_count || 0} NFT${(tx.nft_count || 0) !== 1 ? "s" : ""}`
          : `${(tx.amount_ton || 0).toFixed(2)} TON`}
      </TableCell>
      <TableCell className="text-xs text-right text-muted-foreground">
        {tx.gas_fee_ton.toFixed(4)}
      </TableCell>
      <TableCell className="text-xs text-right text-muted-foreground">
        {tx.service_fee_ton.toFixed(4)}
      </TableCell>
      <TableCell className="text-xs text-right text-muted-foreground whitespace-nowrap">
        {new Date(tx.created_at).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}
      </TableCell>
      <TableCell className="text-xs text-right">
        {tx.transaction_boc ? (
          <a
            href={`https://tonviewer.com/transaction/${tx.transaction_boc}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-primary hover:text-primary/80 transition-colors"
            title="View on Tonviewer"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          <span className="text-muted-foreground/40">—</span>
        )}
      </TableCell>
    </TableRow>
  );
}

function GroupSection({
  title,
  icon: Icon,
  records,
  wallets,
}: {
  title: string;
  icon: React.ElementType;
  records: TransactionRecord[];
  wallets: WalletInfo[];
}) {
  if (records.length === 0) return null;

  const groupGas = records.reduce((s, t) => s + t.gas_fee_ton, 0);
  const groupService = records.reduce((s, t) => s + t.service_fee_ton, 0);
  const tonTransfers = records.filter((t) => t.transaction_type === "ton_transfer");
  const nftTransfers = records.filter((t) => t.transaction_type === "nft_transfer");

  return (
    <div className="glass-card rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="font-medium text-sm">{title}</h3>
        <Badge variant="outline" className="text-[10px] h-5">
          {records.length} txn{records.length !== 1 ? "s" : ""}
        </Badge>
      </div>

      <div className="flex gap-4 text-xs text-muted-foreground">
        {tonTransfers.length > 0 && (
          <span>
            {tonTransfers.length} TON transfer{tonTransfers.length !== 1 ? "s" : ""} ·{" "}
            {tonTransfers.reduce((s, t) => s + (t.amount_ton || 0), 0).toFixed(2)} TON
          </span>
        )}
        {nftTransfers.length > 0 && (
          <span>
            {nftTransfers.length} NFT transfer{nftTransfers.length !== 1 ? "s" : ""} ·{" "}
            {nftTransfers.reduce((s, t) => s + (t.nft_count || 0), 0)} NFTs
          </span>
        )}
      </div>

      <div className="flex gap-4 text-xs">
        <span className="text-muted-foreground">
          <Fuel className="h-3 w-3 inline mr-1" />
          Gas: {groupGas.toFixed(4)} TON
        </span>
        <span className="text-muted-foreground">
          <BadgeDollarSign className="h-3 w-3 inline mr-1" />
          Service: {groupService.toFixed(4)} TON
        </span>
      </div>

      <div className="overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs w-[80px]">Type</TableHead>
              <TableHead className="text-xs">From → To</TableHead>
              <TableHead className="text-xs text-right">Amount</TableHead>
              <TableHead className="text-xs text-right">Gas</TableHead>
              <TableHead className="text-xs text-right">Fee</TableHead>
              <TableHead className="text-xs text-right">Date</TableHead>
              <TableHead className="text-xs text-right w-[40px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.map((tx) => (
              <TransactionTableRow key={tx.id} tx={tx} wallets={wallets} />
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function TransactionHistory({
  transactions,
  summary,
  isLoading,
  wallets,
  telegramAccounts,
  byWallet,
  byTelegram,
}: TransactionHistoryProps) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="glass-card rounded-xl p-12 text-center"
      >
        <Receipt className="h-12 w-12 mx-auto mb-3 text-muted-foreground opacity-30" />
        <p className="text-muted-foreground text-sm">
          No transactions yet. Transfers made through NexusFlow will appear here.
        </p>
      </motion.div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <SummaryCard
          icon={ArrowUpRight}
          label="TON Transfers"
          value={String(summary.totalTonTransfers)}
          sub={`${summary.totalTonSent.toFixed(2)} TON sent`}
        />
        <SummaryCard
          icon={Image}
          label="NFT Transfers"
          value={String(summary.totalNftTransfers)}
          sub={`${summary.totalNftsSent} NFTs sent`}
        />
        <SummaryCard
          icon={Receipt}
          label="Total Txns"
          value={String(transactions.length)}
        />
        <SummaryCard
          icon={Fuel}
          label="Gas Spent"
          value={`${summary.totalGasFees.toFixed(4)}`}
          sub="TON"
        />
        <SummaryCard
          icon={BadgeDollarSign}
          label="Service Fees"
          value={`${summary.totalServiceFees.toFixed(4)}`}
          sub="TON"
        />
        <SummaryCard
          icon={Wallet}
          label="Accounts"
          value={String(byWallet.size + byTelegram.size)}
          sub={`${byWallet.size} wallets`}
        />
      </div>

      {/* Per-wallet breakdown */}
      {Array.from(byWallet.entries()).map(([walletId, records]) => {
        const wallet = wallets.find((w) => w.id === walletId);
        const title = wallet
          ? wallet.wallet_name || `Wallet ${wallet.wallet_address.slice(0, 6)}...${wallet.wallet_address.slice(-4)}`
          : `Wallet ${walletId.slice(0, 8)}`;
        return (
          <GroupSection
            key={walletId}
            title={title}
            icon={Wallet}
            records={records}
            wallets={wallets}
          />
        );
      })}

      {/* Per-telegram breakdown */}
      {Array.from(byTelegram.entries()).map(([telegramId, records]) => {
        const tg = telegramAccounts.find((t) => t.id === telegramId);
        const title = tg
          ? tg.telegram_first_name || tg.telegram_username || `Telegram ${telegramId.slice(0, 8)}`
          : `Telegram ${telegramId.slice(0, 8)}`;
        return (
          <GroupSection
            key={telegramId}
            title={title}
            icon={Send}
            records={records}
            wallets={wallets}
          />
        );
      })}

      {/* Transactions not associated with any wallet/telegram */}
      {(() => {
        const unlinked = transactions.filter((t) => !t.wallet_id && !t.telegram_account_id);
        if (unlinked.length === 0) return null;
        return (
          <GroupSection
            title="Other Transactions"
            icon={Receipt}
            records={unlinked}
            wallets={wallets}
          />
        );
      })()}
    </div>
  );
}
