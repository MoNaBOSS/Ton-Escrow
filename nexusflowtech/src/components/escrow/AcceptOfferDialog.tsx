import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Shield,
  Coins,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
  Clock,
  XCircle,
} from "lucide-react";
import { useState, useRef } from "react";
import { shortenFriendlyAddress } from "@/lib/ton/address";
import type { EscrowOffer } from "@/hooks/useEscrowOffers";
import type { WalletData } from "@/components/wallets/types";

interface AcceptOfferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offer: EscrowOffer | null;
  onAccept: (offer: EscrowOffer, walletAddress: string) => Promise<void>;
  onReject: (offer: EscrowOffer) => Promise<void>;
  isAccepting: boolean;
  isRejecting: boolean;
  linkedWallets: WalletData[];
  isReceiver: boolean;
  escrowKeyMap?: Record<string, string>;
  currentUserId?: string;
}

export function AcceptOfferDialog({
  open,
  onOpenChange,
  offer,
  onAccept,
  onReject,
  isAccepting,
  isRejecting,
  linkedWallets,
  isReceiver,
  escrowKeyMap = {},
  currentUserId,
}: AcceptOfferDialogProps) {
  const [selectedWalletAddress, setSelectedWalletAddress] = useState<string>("");
  const [cooldown, setCooldown] = useState(false);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (!offer) return null;

  const fee = offer.asking_price_ton * 0.01;
  const creatorReceives = offer.asking_price_ton - fee;
  const GAS_RESERVE = 0.2; // Must match contract GAS_RESERVE constant
  const totalPayment = offer.asking_price_ton + GAS_RESERVE;
  const isExpired = new Date(offer.expiration_timestamp) < new Date();
  const timeLeft = new Date(offer.expiration_timestamp).getTime() - Date.now();
  const minutesLeft = Math.max(0, Math.floor(timeLeft / (1000 * 60)));
  const walletToUse = selectedWalletAddress || linkedWallets[0]?.wallet_address || "";

  const buttonsDisabled = cooldown || isAccepting || isRejecting || isExpired || offer.status !== "active";

  const startCooldown = () => {
    setCooldown(true);
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(() => setCooldown(false), 5000);
  };

  const handleAccept = () => {
    if (buttonsDisabled || !walletToUse) return;
    startCooldown();
    onAccept(offer, walletToUse);
  };

  const handleReject = () => {
    if (buttonsDisabled) return;
    startCooldown();
    onReject(offer);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-card max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            Accept Trade
          </DialogTitle>
          <DialogDescription>
            Review the trade details before sending payment.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* NFT Preview */}
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              From {offer.user_id === currentUserId ? "You" : (escrowKeyMap[offer.user_id] || shortenFriendlyAddress(offer.creator_wallet_address))}
            </p>
            <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto pr-1">
              {offer.nft_addresses.map((_, i) => (
                <div key={i} className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-lg border border-border overflow-hidden bg-muted shrink-0">
                    {offer.nft_images[i] ? (
                      <img src={offer.nft_images[i]} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageIcon className="h-4 w-4 text-muted-foreground" />
                      </div>
                    )}
                  </div>
                  <a
                    href={`https://tonviewer.com/${offer.nft_addresses[i]}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm truncate hover:text-primary hover:underline transition-colors"
                  >
                    {offer.nft_names[i] || `NFT #${i + 1}`}
                  </a>
                </div>
              ))}
            </div>
          </div>

          {/* Wallet Selector */}
          <div className="space-y-2">
            <Label className="text-xs">Pay & receive NFTs with</Label>
            <Select value={walletToUse} onValueChange={setSelectedWalletAddress}>
              <SelectTrigger>
                <SelectValue placeholder="Select a linked wallet" />
              </SelectTrigger>
              <SelectContent>
                {linkedWallets.map((w) => (
                  <SelectItem key={w.wallet_address} value={w.wallet_address}>
                    {w.wallet_name || shortenFriendlyAddress(w.wallet_address)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {linkedWallets.length === 0 && (
              <p className="text-[10px] text-destructive">No linked wallets. Connect a wallet first.</p>
            )}
          </div>

          {/* Price breakdown */}
          <div className="rounded-lg bg-card border border-border p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Asking Price</span>
              <span className="text-sm font-semibold flex items-center gap-1">
                <Coins className="h-3.5 w-3.5 text-primary" />
                {offer.asking_price_ton} TON
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Creator receives</span>
              <span>{creatorReceives.toFixed(4)} TON</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Protocol fee (1%)</span>
              <span>{fee.toFixed(4)} TON</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Gas reserve (refundable)</span>
              <span>{GAS_RESERVE} TON</span>
            </div>
            <div className="border-t border-border pt-2 flex items-center justify-between">
              <span className="text-sm font-medium">You pay</span>
              <span className="text-sm font-bold flex items-center gap-1">
                <Coins className="h-3.5 w-3.5 text-primary" />
                {totalPayment} TON
              </span>
            </div>
          </div>

          {/* Expiration */}
          {!isExpired && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              <span>Expires in {minutesLeft > 0 ? `${minutesLeft}m` : "< 1m"}</span>
            </div>
          )}

          {isExpired && (
            <Badge variant="destructive" className="w-full justify-center">
              This trade has expired
            </Badge>
          )}

          {/* Info */}
          <div className="rounded-lg bg-primary/5 border border-primary/10 p-3">
            <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
              Payment is sent to the escrow contract. NFTs are transferred to your wallet atomically upon settlement.
            </p>
          </div>

          {/* Actions */}
          <div className="flex gap-2">
            {isReceiver && (
              <Button
                variant="destructive"
                className="flex-1"
                onClick={handleReject}
                disabled={buttonsDisabled}
              >
                {isRejecting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Rejecting...
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 mr-2" />
                    Reject
                  </>
                )}
              </Button>
            )}
            <Button
              className="flex-1 glow-effect"
              onClick={handleAccept}
              disabled={buttonsDisabled || !walletToUse}
            >
              {isAccepting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Sending Payment...
                </>
              ) : (
                <>
                  <Coins className="h-4 w-4 mr-2" />
                  Pay {totalPayment} TON
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
