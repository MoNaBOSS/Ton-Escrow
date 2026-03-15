import { useState, useMemo, useEffect, useRef } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Image as ImageIcon,
  Coins,
  Clock,
  Shield,
  Loader2,
  Check,
  AlertCircle,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { shortenFriendlyAddress } from "@/lib/ton/address";
import type { WalletData, NFTData } from "@/components/wallets/types";

interface PendingOfferParams {
  walletId: string;
  walletAddress: string;
  selectedNfts: NFTData[];
  askingPrice: number;
  receiverEscrowKey: string | null;
  expirationMinutes: number;
}

interface CreateOfferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  linkedWallets: WalletData[];
  getNftsForWallet: (walletId: string) => NFTData[];
  isLoadingNfts?: boolean;
  onSubmit: (params: PendingOfferParams) => Promise<void>;
  isSubmitting: boolean;
  creationStep?: string | null;
  isPro?: boolean;
  getFloorPrice?: (collectionAddress: string) => number | undefined;
  pendingParams?: PendingOfferParams | null;
}

export function CreateOfferDialog({
  open,
  onOpenChange,
  linkedWallets,
  getNftsForWallet,
  isLoadingNfts = false,
  onSubmit,
  isSubmitting,
  creationStep,
  isPro = false,
  getFloorPrice,
  pendingParams,
}: CreateOfferDialogProps) {
  const [selectedWalletId, setSelectedWalletId] = useState<string>("");
  const [selectedNftIds, setSelectedNftIds] = useState<Set<string>>(new Set());
  const [askingPrice, setAskingPrice] = useState("");
  const [receiverEscrowKey, setReceiverEscrowKey] = useState("");
  const [receiverResolved, setReceiverResolved] = useState<{ name: string } | null>(null);
  const [isResolvingKey, setIsResolvingKey] = useState(false);
  const [expirationMinutes, setExpirationMinutes] = useState("60");
  const [step, setStep] = useState<"select" | "configure">("select");
  const pendingRestoredRef = useRef(false);

  // Restore state from pendingParams when reopening after wallet reconnect
  useEffect(() => {
    if (open && pendingParams && !pendingRestoredRef.current) {
      pendingRestoredRef.current = true;
      setSelectedWalletId(pendingParams.walletId);
      setSelectedNftIds(new Set(pendingParams.selectedNfts.map((n) => n.id)));
      setAskingPrice(String(pendingParams.askingPrice));
      setReceiverEscrowKey(pendingParams.receiverEscrowKey || "");
      setExpirationMinutes(String(pendingParams.expirationMinutes));
      setStep("configure");
    }
    if (!open) {
      pendingRestoredRef.current = false;
    }
  }, [open, pendingParams]);

  const walletNfts = useMemo(
    () => (selectedWalletId ? getNftsForWallet(selectedWalletId) : []),
    [selectedWalletId, getNftsForWallet]
  );

  const selectedNfts = useMemo(
    () => walletNfts.filter((n) => selectedNftIds.has(n.id)),
    [walletNfts, selectedNftIds]
  );

  const nftFloorPrice = (nft: NFTData): number | undefined => {
    if (!isPro || !getFloorPrice || !nft.collectionAddress) return undefined;
    return getFloorPrice(nft.collectionAddress);
  };

  const totalFloorValue = useMemo(() => {
    if (!isPro || !getFloorPrice) return 0;
    return selectedNfts.reduce((sum, nft) => {
      const fp = nft.collectionAddress ? getFloorPrice(nft.collectionAddress) : undefined;
      return sum + (fp ?? 0);
    }, 0);
  }, [selectedNfts, isPro, getFloorPrice]);

  const toggleNft = (id: string) => {
    setSelectedNftIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleWalletChange = (walletId: string) => {
    setSelectedWalletId(walletId);
    setSelectedNftIds(new Set());
  };

  const handleReset = () => {
    setSelectedWalletId("");
    setSelectedNftIds(new Set());
    setAskingPrice("");
    setReceiverEscrowKey("");
    setReceiverResolved(null);
    setExpirationMinutes("60");
    setStep("select");
  };

  const handleClose = (open: boolean) => {
    if (isSubmitting) return; // Prevent closing while submitting
    if (!open) handleReset();
    onOpenChange(open);
  };

  const canProceed = selectedNftIds.size > 0;

  // Resolve escrow key to user
  const handleResolveKey = async () => {
    const key = receiverEscrowKey.trim().toUpperCase();
    if (key.length !== 8) {
      toast.error("Escrow Key must be exactly 8 characters");
      return;
    }
    setIsResolvingKey(true);
    try {
      const { data, error } = await supabase.functions.invoke("escrow-api", {
        body: { action: "resolve_escrow_key", escrow_key: key },
      });
      if (error || data?.error) {
        toast.error("No user found with that Escrow Key. Please double-check and try again.");
        setReceiverResolved(null);
      } else {
        setReceiverResolved({ name: data.display_name });
        toast.success(`Receiver found: ${data.display_name}`);
      }
    } catch {
      toast.error("Failed to verify Escrow Key");
      setReceiverResolved(null);
    } finally {
      setIsResolvingKey(false);
    }
  };

  const handleSubmit = async () => {
    const price = parseFloat(askingPrice);
    if (isNaN(price) || price < 1) {
      toast.error("Minimum asking price is 1 TON");
      return;
    }

    let resolvedKey: string | null = null;
    if (receiverEscrowKey.trim()) {
      const key = receiverEscrowKey.trim().toUpperCase();
      if (key.length !== 8) {
        toast.error("Escrow Key must be exactly 8 characters");
        return;
      }
      if (!receiverResolved) {
        toast.error("Please verify the Escrow Key first");
        return;
      }
      resolvedKey = key;
    }

    const minutes = parseInt(expirationMinutes);
    if (isNaN(minutes) || minutes < 1) {
      toast.error("Invalid expiration");
      return;
    }

    const wallet = linkedWallets.find((w) => w.id === selectedWalletId);
    if (!wallet) return;

    try {
      await onSubmit({
        walletId: selectedWalletId,
        walletAddress: wallet.wallet_address,
        selectedNfts,
        askingPrice: price,
        receiverEscrowKey: resolvedKey,
        expirationMinutes: minutes,
      });
      // Do NOT call handleReset() here — the parent controls dialog closure
      // via onOpenChange(false). Resetting here causes the dialog to flash back
      // to "Select NFTs" when the parent returns early (e.g. contract pending).
    } catch {
      // Error handled by parent
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="glass-card max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            {step === "select" ? "Select NFTs" : "Configure Trade"}
          </DialogTitle>
          <DialogDescription>
            {step === "select"
              ? "Choose which NFTs to include in your escrow trade."
              : "Set the price, receiver, and expiration for your trade."}
          </DialogDescription>
        </DialogHeader>

        {step === "select" && (
          <div className="space-y-4">
            {/* Wallet selector */}
            <div className="space-y-2">
              <Label>From Wallet</Label>
              <Select value={selectedWalletId} onValueChange={handleWalletChange}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a linked wallet" />
                </SelectTrigger>
                <SelectContent>
                  {linkedWallets.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.wallet_name || shortenFriendlyAddress(w.wallet_address)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* NFT grid — 2 columns with full name + optional floor price */}
            {selectedWalletId && (
              <div className="space-y-2">
                <Label>
                  Select NFTs{" "}
                  {selectedNftIds.size > 0 && (
                    <Badge variant="secondary" className="ml-1 text-[10px]">
                      {selectedNftIds.size} selected
                    </Badge>
                  )}
                </Label>
                {walletNfts.length === 0 ? (
                  <div className="text-sm text-muted-foreground text-center py-8 flex flex-col items-center gap-2">
                    {isLoadingNfts ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        <span>Loading NFTs…</span>
                      </>
                    ) : (
                      "No NFTs found in this wallet"
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 max-h-[300px] overflow-y-auto pr-1">
                    {walletNfts.map((nft) => {
                      const isSelected = selectedNftIds.has(nft.id);
                      const fp = nftFloorPrice(nft);
                      return (
                        <button
                          key={nft.id}
                          onClick={() => toggleNft(nft.id)}
                          className={`relative flex items-center gap-2 rounded-lg border-2 p-1.5 transition-all text-left ${
                            isSelected
                              ? "border-primary ring-1 ring-primary/30 bg-primary/5"
                              : "border-border/50 hover:border-border bg-background/50"
                          }`}
                        >
                          {/* Thumbnail */}
                          <div className="w-12 h-12 rounded-md overflow-hidden bg-muted shrink-0">
                            {nft.image ? (
                              <img src={nft.image} alt={nft.name} className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <ImageIcon className="h-5 w-5 text-muted-foreground" />
                              </div>
                            )}
                          </div>
                          {/* Name + floor price */}
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-medium text-foreground leading-tight line-clamp-2">
                              {nft.name}
                            </p>
                            {isPro && fp !== undefined ? (
                              <p className="text-[10px] text-primary mt-0.5">
                                ≈ {fp.toFixed(2)} TON
                              </p>
                            ) : nft.collection ? (
                              <p className="text-[9px] text-muted-foreground mt-0.5 truncate">
                                {nft.collection}
                              </p>
                            ) : null}
                          </div>
                          {/* Checkbox indicator */}
                          {isSelected && (
                            <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center shrink-0">
                              <Check className="h-3 w-3 text-primary-foreground" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <Button
              className="w-full"
              disabled={!canProceed}
              onClick={() => setStep("configure")}
            >
              Continue with {selectedNftIds.size} NFT{selectedNftIds.size !== 1 ? "s" : ""}
            </Button>
          </div>
        )}

        {step === "configure" && (
          <div className="space-y-4">
            {/* Selected NFTs detail list */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Selected NFTs</Label>
                <Button variant="ghost" size="sm" className="text-xs h-6 px-2" onClick={() => setStep("select")} disabled={isSubmitting}>
                  Change
                </Button>
              </div>
              <div className="rounded-lg border border-border/50 divide-y divide-border/30 max-h-[180px] overflow-y-auto">
                {selectedNfts.map((nft) => {
                  const fp = nftFloorPrice(nft);
                  return (
                    <div key={nft.id} className="flex items-center gap-2.5 p-2">
                      <div className="w-9 h-9 rounded-md overflow-hidden bg-muted shrink-0">
                        {nft.image ? (
                          <img src={nft.image} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <ImageIcon className="h-4 w-4 text-muted-foreground" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-foreground truncate">{nft.name}</p>
                        {nft.collection && (
                          <p className="text-[9px] text-muted-foreground truncate">{nft.collection}</p>
                        )}
                      </div>
                      {isPro && fp !== undefined && (
                        <span className="text-[10px] text-primary font-medium shrink-0">
                          ≈ {fp.toFixed(2)} TON
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              {/* Total floor value for Pro */}
              {isPro && totalFloorValue > 0 && (
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] text-muted-foreground">Estimated floor value</span>
                  <span className="text-[11px] font-semibold text-primary">
                    ≈ {totalFloorValue.toFixed(2)} TON
                  </span>
                </div>
              )}
            </div>

            {/* Asking Price */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Coins className="h-3.5 w-3.5 text-primary" />
                Asking Price (TON)
              </Label>
              <Input
                type="number"
                step="0.01"
                min="1"
                placeholder="e.g. 10"
                value={askingPrice}
                onChange={(e) => setAskingPrice(e.target.value)}
                disabled={isSubmitting}
              />
              {parseFloat(askingPrice) > 0 && (
                <p className="text-[10px] text-muted-foreground">
                  1% fee ({(parseFloat(askingPrice) * 0.01).toFixed(4)} TON) deducted on completion
                </p>
              )}
            </div>

            {/* Receiver Escrow Key (optional) */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-primary" />
                Receiver Escrow Key (optional)
              </Label>
              <div className="flex gap-2">
                <Input
                  placeholder="e.g. AB3X9K7M"
                  value={receiverEscrowKey}
                  onChange={(e) => {
                    setReceiverEscrowKey(e.target.value.toUpperCase());
                    setReceiverResolved(null);
                  }}
                  maxLength={8}
                  className="font-mono tracking-wider uppercase"
                  disabled={isSubmitting}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  disabled={receiverEscrowKey.trim().length !== 8 || isResolvingKey || isSubmitting}
                  onClick={handleResolveKey}
                >
                  {isResolvingKey ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : receiverResolved ? (
                    <Check className="h-3.5 w-3.5 text-green-500" />
                  ) : (
                    "Verify"
                  )}
                </Button>
              </div>
              {receiverResolved && (
                <p className="text-[10px] text-green-500 flex items-center gap-1">
                  <UserCheck className="h-3 w-3" />
                  Receiver: {receiverResolved.name}
                </p>
              )}
              <p className="text-[10px] text-muted-foreground">
                Enter the receiver's Escrow Key to send them this trade directly. Leave empty for an open trade anyone can accept.
              </p>
            </div>

            {/* Expiration */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-primary" />
                Expires in
              </Label>
              <Select value={expirationMinutes} onValueChange={setExpirationMinutes} disabled={isSubmitting}>
                <SelectTrigger disabled={isSubmitting}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="15">15 minutes</SelectItem>
                  <SelectItem value="30">30 minutes</SelectItem>
                  <SelectItem value="60">1 hour</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Info box */}
            <div className="rounded-lg bg-primary/5 border border-primary/10 p-3 space-y-1">
              <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                After creating, you'll transfer your NFTs to the escrow contract. They'll be returned if the trade expires or is rejected.
              </p>
            </div>

            {/* Submit */}
            <Button
              className="w-full glow-effect"
              onClick={handleSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span className="truncate text-sm">
                    {creationStep || "Creating Trade..."}
                  </span>
                </span>
              ) : (
                <>
                  <Shield className="h-4 w-4 mr-2" />
                  Create Escrow Trade
                </>
              )}
            </Button>
            <p className="text-[10px] text-muted-foreground text-center leading-tight">
              By continuing, you confirm this trade is non-commercial and acknowledge that NexusFlow is not responsible for covering any royalties.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
