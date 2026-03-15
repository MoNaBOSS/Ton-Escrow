import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Crown,
  Loader2,
  Check,
  AlertCircle,
  Coins,
  Wallet,
  Gift,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useTonConnect } from "@/hooks/useTonConnect";
import { useWalletSessions } from "@/hooks/useWalletSessions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { WalletData } from "@/components/wallets/types";
import { shortenFriendlyAddress } from "@/lib/ton/address";
import { useAdminSettings } from "@/hooks/useAdminSettings";

const TREASURY_WALLET = "UQBhnI0KmF4ycXQHDVNDGTsJSL61eFjpx7wpUyCjhlyEATP7";
const ANNUAL_DISCOUNT = 0.10; // 10% discount
const ANNUAL_MONTHS = 12;
const REFERRAL_DISCOUNT = 0.10; // 10% referral discount
const TEDDIE_DISCOUNT = 0.10; // 10% Teddie Ultimate holder discount
const MAX_DISCOUNT_FACTOR = 0.70; // 30% max discount cap

type PaymentStep = "select" | "sending" | "verifying" | "success" | "error";
type PaymentToken = "TON" | "USDT";
type PlanDuration = "monthly" | "annual";

interface PayProDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  /** Pre-select a wallet by address (e.g. for renewal flows) */
  preselectedWalletAddress?: string;
  /** Pre-select a plan duration (e.g. for renewal flows) */
  preselectedPlanDuration?: PlanDuration;
}

function getBasePrice(duration: PlanDuration, monthlyPrice: number, yearlyPrice: number): number {
  if (duration === "annual") {
    return yearlyPrice;
  }
  return monthlyPrice;
}

function getSubscriptionDays(duration: PlanDuration): number {
  return duration === "annual" ? 365 : 30;
}

function getCommentLabel(duration: PlanDuration): string {
  return duration === "annual" ? "Pro 12-months" : "Pro 1-month";
}

export function PayProDialog({ open, onOpenChange, onSuccess, preselectedWalletAddress, preselectedPlanDuration }: PayProDialogProps) {
  const { user } = useAuth();
  const { sendRawTransaction, isWalletConnectedToTonConnect, connectWallet, connectedAddress } = useTonConnect();
  const { captureSession } = useWalletSessions();
  const { settings } = useAdminSettings();

  const [step, setStep] = useState<PaymentStep>("select");
  const [paymentToken, setPaymentToken] = useState<PaymentToken>("TON");
  const [planDuration, setPlanDuration] = useState<PlanDuration>(preselectedPlanDuration || "annual");
  const [selectedWalletId, setSelectedWalletId] = useState("");
  const [wallets, setWallets] = useState<WalletData[]>([]);
  const [tonPrice, setTonPrice] = useState<number | null>(null);
  const [usdtInfo, setUsdtInfo] = useState<{ balance: number; jettonWalletAddress: string | null } | null>(null);
  const [isLoadingPrice, setIsLoadingPrice] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  // Referral discount state
  const [hasReferralDiscount, setHasReferralDiscount] = useState(false);
  const [hasTeddieDiscount, setHasTeddieDiscount] = useState(false);
  const [referralCodeInput, setReferralCodeInput] = useState("");
  const [isApplyingCode, setIsApplyingCode] = useState(false);
  const [referralOpen, setReferralOpen] = useState(false);
  const [waitingForConnect, setWaitingForConnect] = useState(false);

  const monthlyPrice = settings.pro_discounted_price_usd;
  const originalMonthlyPrice = settings.pro_base_price_usd;
  const yearlyPrice = settings.pro_yearly_price_usd;
  const basePrice = getBasePrice(planDuration, monthlyPrice, yearlyPrice);
  const rawDiscountFactor = (hasReferralDiscount ? 1 - REFERRAL_DISCOUNT : 1) * (hasTeddieDiscount ? 1 - TEDDIE_DISCOUNT : 1);
  const discountFactor = Math.max(MAX_DISCOUNT_FACTOR, rawDiscountFactor);
  const priceUsd = parseFloat((basePrice * discountFactor).toFixed(2));
  const subscriptionDays = getSubscriptionDays(planDuration);

  useEffect(() => {
    if (open && user) {
      fetchWallets();
      fetchPrice();
      checkReferralDiscount();
      checkTeddieDiscount();
      setStep("select");
      setErrorMessage(null);
      setExpiresAt(null);
      setReferralCodeInput("");
      // Don't reset waitingForConnect here — it must persist across dialog close/reopen
    }
  }, [open, user]);

  // Auto-save wallet when TON Connect completes during the payment flow
  useEffect(() => {
    if (!waitingForConnect || !connectedAddress || !user) return;

    const saveAndRefresh = async () => {
      setWaitingForConnect(false);

      // Check if already saved
      const { data: existing } = await supabase
        .from("wallets")
        .select("id")
        .eq("user_id", user.id)
        .eq("wallet_address", connectedAddress)
        .maybeSingle();

      if (existing) {
        await fetchWallets();
        onOpenChange(true); // Reopen the dialog
        return;
      }

      // Capture session before saving
      await captureSession(connectedAddress);

      // Check if first linked wallet → auto primary
      const { count } = await supabase
        .from("wallets")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("connection_type", "linked");

      const { error } = await supabase.from("wallets").insert({
        user_id: user.id,
        wallet_address: connectedAddress,
        chain: "TON",
        connection_type: "linked",
        is_primary: (count ?? 0) === 0,
      });

      if (error) {
        if (error.code !== "23505") {
          toast.error("Failed to save wallet");
          console.error("Wallet insert error:", error);
        }
      } else {
        toast.success("Wallet connected!");
      }

      await fetchWallets();
      onOpenChange(true); // Reopen the dialog with the new wallet
    };

    saveAndRefresh();
  }, [waitingForConnect, connectedAddress, user]);

  const checkReferralDiscount = async () => {
    if (!user) return;
    const { data } = await supabase
      .from("profiles")
      .select("referral_code_used, first_pro_discount_used")
      .eq("user_id", user.id)
      .maybeSingle();

    if (data?.referral_code_used && !data?.first_pro_discount_used) {
      setHasReferralDiscount(true);
    } else {
      setHasReferralDiscount(false);
    }
  };

  const checkTeddieDiscount = async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase.functions.invoke("verify-subscription-payment", {
        body: { action: "check_teddie_discount" },
      });
      if (!error && data?.hasTeddieDiscount) {
        setHasTeddieDiscount(true);
      } else {
        setHasTeddieDiscount(false);
      }
    } catch {
      setHasTeddieDiscount(false);
    }
  };

  const fetchWallets = async () => {
    const { data } = await supabase
      .from("wallets")
      .select("*")
      .eq("user_id", user?.id)
      .eq("connection_type", "linked")
      .order("display_order", { ascending: true });

    const list = (data || []) as WalletData[];
    setWallets(list);
    if (list.length > 0 && !selectedWalletId) {
      // Pre-select by address if provided, otherwise first wallet
      const preselected = preselectedWalletAddress
        ? list.find(w => w.wallet_address === preselectedWalletAddress)
        : null;
      setSelectedWalletId(preselected?.id || list[0].id);
    }
  };

  const fetchPrice = async () => {
    setIsLoadingPrice(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-subscription-payment", {
        body: { action: "get_price" },
      });
      if (error) throw error;
      setTonPrice(data.tonPriceUsd);
    } catch (err) {
      console.error("Failed to fetch price:", err);
      toast.error("Failed to fetch current prices");
    } finally {
      setIsLoadingPrice(false);
    }
  };

  useEffect(() => {
    if (paymentToken === "USDT" && selectedWalletId) {
      fetchUsdtInfo();
    }
  }, [paymentToken, selectedWalletId]);

  const fetchUsdtInfo = async () => {
    const wallet = wallets.find(w => w.id === selectedWalletId);
    if (!wallet) return;

    try {
      const { data, error } = await supabase.functions.invoke("verify-subscription-payment", {
        body: { action: "get_jetton_info", wallet_address: wallet.wallet_address },
      });
      if (error) throw error;
      setUsdtInfo({ balance: data.balance, jettonWalletAddress: data.jettonWalletAddress });
    } catch {
      setUsdtInfo({ balance: 0, jettonWalletAddress: null });
    }
  };

  const handleApplyReferralCode = async () => {
    if (!referralCodeInput.trim()) return;
    setIsApplyingCode(true);
    try {
      const { data, error } = await supabase.functions.invoke("referral-api", {
        body: { action: "apply_code", code: referralCodeInput.trim() },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setHasReferralDiscount(true);
      setReferralOpen(false);
      toast.success("Referral code applied! 10% discount active.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to apply code");
    } finally {
      setIsApplyingCode(false);
    }
  };

  const selectedWallet = wallets.find(w => w.id === selectedWalletId);
  const tonAmount = tonPrice ? (priceUsd / tonPrice).toFixed(4) : null;
  const isWalletConnected = selectedWallet
    ? isWalletConnectedToTonConnect(selectedWallet.wallet_address)
    : false;

  const isSubmittingRef = useRef(false);

  const canPay =
    step === "select" &&
    !isSubmittingRef.current &&
    tonPrice &&
    selectedWallet &&
    isWalletConnected &&
    (paymentToken === "TON" || (usdtInfo && usdtInfo.balance >= priceUsd && (usdtInfo as any).jettonWalletAddress));

  const handlePay = async () => {
    if (!selectedWallet || !user) return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    try {
      setStep("sending");

      const transactionId = `NF-${crypto.randomUUID().slice(0, 8)}`;
      const commentLabel = getCommentLabel(planDuration);
      const comment = `NexusFlow - ${commentLabel} ${transactionId}`;
      const amountToken = paymentToken === "TON" ? parseFloat(tonAmount!) : priceUsd;

      const { data: paymentData, error: createError } = await supabase.functions.invoke(
        "verify-subscription-payment",
        {
          body: {
            action: "create_payment",
            transaction_id: transactionId,
            payment_token: paymentToken,
            amount_token: amountToken,
            wallet_address: selectedWallet.wallet_address,
            subscription_days: subscriptionDays,
          },
        }
      );

      if (createError || !paymentData?.paymentId) {
        throw new Error("Failed to create payment record");
      }

      // Send transaction — subscription payments have NO service fee
      // skipOpenWallet=true: let TonConnect UI provider handle wallet opening
      // to avoid racing the bridge (fixes @wallet not receiving tx)
      let result;
      if (paymentToken === "TON") {
        const { beginCell } = await import("@ton/core");
        const { toTonConnectWalletAddress } = await import("@/lib/ton/address");
        const { tonToNano } = await import("@/lib/ton/nftTransfer");

        const commentCell = beginCell()
          .storeUint(0, 32)
          .storeStringTail(comment)
          .endCell();

        result = await sendRawTransaction(
          {
            validUntil: Math.floor(Date.now() / 1000) + 300,
            messages: [
              {
                address: toTonConnectWalletAddress(TREASURY_WALLET),
                amount: tonToNano(tonAmount!),
                payload: commentCell.toBoc().toString("base64"),
              },
            ],
          },
          selectedWallet.wallet_address,
          true // skipOpenWallet
        );
      } else {
        const jettonWalletAddr = (usdtInfo as any)?.jettonWalletAddress;
        if (!jettonWalletAddr) throw new Error("USDT wallet not found");

        const { beginCell, Address, toNano } = await import("@ton/core");
        const { toTonConnectContractAddress } = await import("@/lib/ton/address");

        const forwardPayload = beginCell()
          .storeUint(0, 32)
          .storeStringTail(comment)
          .endCell();

        const jettonBody = beginCell()
          .storeUint(0xf8a7ea5, 32)
          .storeUint(0, 64)
          .storeCoins(BigInt(Math.round(priceUsd * 1_000_000)))
          .storeAddress(Address.parse(TREASURY_WALLET))
          .storeAddress(Address.parse(selectedWallet.wallet_address))
          .storeBit(false)
          .storeCoins(toNano("0.01"))
          .storeBit(true)
          .storeRef(forwardPayload)
          .endCell();

        const payload = jettonBody.toBoc().toString("base64");

        result = await sendRawTransaction(
          {
            validUntil: Math.floor(Date.now() / 1000) + 300,
            messages: [
              {
                address: toTonConnectContractAddress(jettonWalletAddr),
                amount: toNano("0.065").toString(),
                payload,
              },
            ],
          },
          selectedWallet.wallet_address,
          true // skipOpenWallet
        );
      }

      // Proceed to verification even if result is null — the wallet may have
      // signed & broadcast the tx itself (e.g. MyTonWallet). The on-chain
      // comment-matching verification will detect it.
      setStep("verifying");

      for (const delay of [10000, 10000, 15000, 15000]) {
        await new Promise(r => setTimeout(r, delay));

        const { data: verifyData } = await supabase.functions.invoke(
          "verify-subscription-payment",
          { body: { action: "verify_payment", payment_id: paymentData.paymentId } }
        );

        if (verifyData?.verified) {
          setExpiresAt(verifyData.expiresAt);
          setStep("success");
          toast.success("Pro subscription activated!");
          onSuccess?.();
          return;
        }
      }

      // If we never got a signed result AND verification failed, it was likely cancelled
      if (!result) {
        setStep("error");
        setErrorMessage("Transaction was cancelled or failed. If you already approved the transaction, Pro will activate automatically once confirmed on-chain.");
      } else {
        setStep("error");
        setErrorMessage(
          "Payment verification is taking longer than expected. Your payment was sent — Pro will activate automatically once confirmed on-chain."
        );
      }
    } catch (error) {
      console.error("Payment error:", error);
      setStep("error");
      setErrorMessage(error instanceof Error ? error.message : "Payment failed");
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleClose = () => {
    if (step === "sending" || step === "verifying") return;
    // After successful payment, reload the page so all Pro-gated features
    // (floor prices, portfolio valuation, "Get Pro" button) refresh properly
    if (step === "success") {
      onOpenChange(false);
      window.location.reload();
      return;
    }
    onOpenChange(false);
  };

  const annualMonthlyPrice = (getBasePrice("annual", monthlyPrice, yearlyPrice) / ANNUAL_MONTHS).toFixed(2);
  const hasAnyDiscount = hasReferralDiscount || hasTeddieDiscount;
  const discountedAnnualMonthlyPrice = hasAnyDiscount
    ? (priceUsd / ANNUAL_MONTHS).toFixed(2)
    : null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md max-h-[95dvh] overflow-y-auto">
        {step === "select" && (
          <>
            <DialogHeader className="text-center items-center">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-primary to-accent flex items-center justify-center mb-2">
                <Crown className="h-7 w-7 text-primary-foreground" />
              </div>
              <DialogTitle className="font-display text-xl">
                Pro Subscription
              </DialogTitle>
              <DialogDescription>Pay with TON or USDT</DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              {/* Discount badges */}
              {hasReferralDiscount && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-primary/10 border border-primary/20">
                  <Gift className="h-4 w-4 text-primary shrink-0" />
                  <span className="text-sm text-primary font-medium">
                    Referral discount applied — 10% off!
                  </span>
                </div>
              )}
              {hasTeddieDiscount && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-accent/10 border border-accent/20">
                  <Crown className="h-4 w-4 text-accent shrink-0" />
                  <span className="text-sm text-accent font-medium">
                    Teddie Ultimate Holder — 10% off!
                  </span>
                </div>
              )}

              {/* Plan duration toggle */}
              <div className="flex gap-2">
                <Button
                  variant={planDuration === "monthly" ? "default" : "outline"}
                  className="flex-1"
                  onClick={() => setPlanDuration("monthly")}
                >
                  Monthly
                </Button>
                <Button
                  variant={planDuration === "annual" ? "default" : "outline"}
                  className="flex-1 relative"
                  onClick={() => setPlanDuration("annual")}
                >
                  Annual
                  <span className={`ml-1.5 rounded text-[10px] font-bold px-1.5 py-0.5 uppercase tracking-wide ${
                    planDuration === "annual"
                      ? "bg-accent text-accent-foreground"
                      : "bg-primary/20 text-primary"
                  }`}>
                    Save 10%
                  </span>
                </Button>
              </div>

              {/* Token selection */}
              <div className="flex gap-2">
                {(["TON", "USDT"] as PaymentToken[]).map(token => (
                  <Button
                    key={token}
                    variant={paymentToken === token ? "default" : "outline"}
                    className="flex-1"
                    onClick={() => setPaymentToken(token)}
                  >
                    <Coins className="h-4 w-4 mr-2" />
                    {token}
                  </Button>
                ))}
              </div>

              {/* Wallet selection */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-muted-foreground">Pay from</label>
                {wallets.length === 0 ? (
                  <div className="flex items-center gap-3 p-3 rounded-lg bg-destructive/5 border border-destructive/20">
                    <AlertCircle className="h-4 w-4 text-destructive shrink-0" />
                    <p className="text-sm text-destructive flex-1">
                      No linked wallets found.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setWaitingForConnect(true);
                        onOpenChange(false); // Close PayProDialog so TON Connect modal is not blocked
                        connectWallet();
                      }}
                    >
                      <Wallet className="h-3.5 w-3.5 mr-1.5" />
                      Connect
                    </Button>
                  </div>
                ) : (
                  <Select value={selectedWalletId} onValueChange={setSelectedWalletId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select wallet" />
                    </SelectTrigger>
                    <SelectContent>
                      {wallets.map(w => (
                        <SelectItem key={w.id} value={w.id}>
                          <div className="flex items-center gap-2">
                            <Wallet className="h-3 w-3" />
                            <span>{w.wallet_name || shortenFriendlyAddress(w.wallet_address)}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {selectedWallet && !isWalletConnected && (
                  <p className="text-xs text-destructive flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" />
                    This wallet is not connected via TON Connect. Please reconnect it first.
                  </p>
                )}
              </div>

              {/* Price breakdown */}
              <div className="glass-card rounded-lg p-4 space-y-2">
                {isLoadingPrice ? (
                  <div className="flex items-center justify-center py-2">
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    <span className="text-sm text-muted-foreground">Fetching price...</span>
                  </div>
                ) : (
                  <>
                    {/* Duration */}
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Duration</span>
                      <span>{planDuration === "annual" ? "12 months (365 days)" : "30 days"}</span>
                    </div>

                    {/* Subtotal */}
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Subtotal</span>
                      {(() => {
                        // For monthly: compare base vs discounted admin price
                        // For annual: show original monthly × 12 as reference (annual discount shown separately)
                        const subtotalFull = originalMonthlyPrice * (planDuration === "annual" ? ANNUAL_MONTHS : 1);
                        const subtotalEffective = planDuration === "annual"
                          ? subtotalFull // annual discount is shown as a separate line
                          : monthlyPrice;
                        const hasPromoDiscount = subtotalEffective < subtotalFull;
                        return (
                          <span className="flex items-center gap-1.5">
                            {hasPromoDiscount && (
                              <span className="line-through text-muted-foreground">${subtotalFull.toFixed(2)}</span>
                            )}
                            <span>${(hasPromoDiscount ? subtotalEffective : subtotalFull).toFixed(2)}</span>
                          </span>
                        );
                      })()}
                    </div>

                    {/* Annual discount line */}
                    {planDuration === "annual" && (
                      <div className="flex justify-between text-sm text-primary">
                        <span className="flex items-center gap-1.5">
                          Annual discount
                          <span className="text-[10px] font-bold uppercase tracking-wide rounded bg-primary/15 text-primary px-1.5 py-0.5">
                            −10%
                          </span>
                        </span>
                        <span>−${(originalMonthlyPrice * ANNUAL_MONTHS - yearlyPrice).toFixed(2)}</span>
                      </div>
                    )}

                    {/* Referral discount line */}
                    {hasReferralDiscount && (
                      <div className="flex justify-between text-sm text-accent">
                        <span className="flex items-center gap-1.5">
                          <Gift className="h-3.5 w-3.5" />
                          Referral discount
                          <span className="text-[10px] font-bold uppercase tracking-wide rounded bg-accent/15 text-accent px-1.5 py-0.5">
                            −10%
                          </span>
                        </span>
                        <span>−${(basePrice * REFERRAL_DISCOUNT).toFixed(2)}</span>
                      </div>
                    )}

                    {/* Teddie Ultimate discount line */}
                    {hasTeddieDiscount && (
                      <div className="flex justify-between text-sm text-accent">
                        <span className="flex items-center gap-1.5">
                          <Crown className="h-3.5 w-3.5" />
                          Teddie Ultimate
                          <span className="text-[10px] font-bold uppercase tracking-wide rounded bg-accent/15 text-accent px-1.5 py-0.5">
                            −10%
                          </span>
                        </span>
                        <span>−${(basePrice * (hasReferralDiscount ? 1 - REFERRAL_DISCOUNT : 1) * TEDDIE_DISCOUNT).toFixed(2)}</span>
                      </div>
                    )}

                    {/* Separator before total */}
                    {(planDuration === "annual" || hasReferralDiscount || hasTeddieDiscount) && (
                      <div className="border-t border-border my-1" />
                    )}

                    {/* Total */}
                    <div className="flex justify-between text-sm font-semibold">
                      <span>Total</span>
                      <span>${priceUsd.toFixed(2)}</span>
                    </div>

                    {/* Payment amount in token */}
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">
                        {paymentToken === "TON" ? "Amount in TON" : "Amount in USDT"}
                      </span>
                      <span className="font-semibold">
                        {paymentToken === "TON"
                          ? `${tonAmount} TON`
                          : `${priceUsd.toFixed(2)} USDT`}
                      </span>
                    </div>

                    {/* Per month cost for annual */}
                    {planDuration === "annual" && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Per month</span>
                        <span className="text-primary font-medium">
                          ${discountedAnnualMonthlyPrice || annualMonthlyPrice}/mo
                        </span>
                      </div>
                    )}

                    {paymentToken === "USDT" && usdtInfo !== null && usdtInfo.balance < priceUsd && (
                      <p className="text-xs text-destructive pt-1">
                        Insufficient USDT balance ({usdtInfo.balance.toFixed(2)} USDT)
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* Referral code input (only if no code applied yet) */}
              {!hasReferralDiscount && (
                <Collapsible open={referralOpen} onOpenChange={setReferralOpen}>
                  <CollapsibleTrigger className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors w-full">
                    <Gift className="h-3.5 w-3.5" />
                    <span>Have a referral code?</span>
                    <ChevronDown className={`h-3.5 w-3.5 ml-auto transition-transform ${referralOpen ? "rotate-180" : ""}`} />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-2">
                    <div className="flex gap-2">
                      <Input
                        placeholder="Enter code"
                        value={referralCodeInput}
                        onChange={(e) => setReferralCodeInput(e.target.value.replace(/[^a-zA-Z0-9]/g, ""))}
                        className="bg-input text-sm"
                        maxLength={20}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleApplyReferralCode}
                        disabled={isApplyingCode || referralCodeInput.length < 3}
                        className="shrink-0"
                      >
                        {isApplyingCode ? <Loader2 className="h-3 w-3 animate-spin" /> : "Apply"}
                      </Button>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}

              {/* Comment preview */}
              <div className="text-xs text-muted-foreground">
                <span className="font-medium">Transaction comment:</span>
                <br />
                NexusFlow - {getCommentLabel(planDuration)} NF-xxxxxxxx
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <Button onClick={handlePay} disabled={!canPay} className="w-full glow-effect">
                Pay ${priceUsd.toFixed(2)}
              </Button>
              <Button variant="ghost" onClick={handleClose} className="w-full text-muted-foreground">
                Cancel
              </Button>
            </div>
          </>
        )}

        {(step === "sending" || step === "verifying") && (
          <div className="py-12 text-center space-y-4">
            <Loader2 className="h-12 w-12 animate-spin mx-auto text-primary" />
            <div>
              <p className="font-display font-semibold text-lg">
                {step === "sending" ? "Confirm in Wallet" : "Verifying Payment"}
              </p>
              <p className="text-sm text-muted-foreground mt-1">
                {step === "sending"
                  ? "Please confirm the transaction in your wallet app"
                  : "Checking transaction on blockchain..."}
              </p>
            </div>
          </div>
        )}

        {step === "success" && (
          <div className="py-12 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-primary/20 flex items-center justify-center mx-auto">
              <Check className="h-8 w-8 text-primary" />
            </div>
            <div>
              <p className="font-display font-semibold text-lg">Payment Confirmed!</p>
              <p className="text-sm text-muted-foreground mt-1">
                Pro activated until{" "}
                {expiresAt
                  ? new Date(expiresAt).toLocaleDateString("en-US", {
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                    })
                  : planDuration === "annual" ? "12 months from now" : "30 days from now"}
              </p>
            </div>
            <Button onClick={handleClose} className="w-full">
              Done
            </Button>
          </div>
        )}

        {step === "error" && (
          <div className="py-12 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-destructive/20 flex items-center justify-center mx-auto">
              <AlertCircle className="h-8 w-8 text-destructive" />
            </div>
            <div>
              <p className="font-display font-semibold text-lg">Payment Issue</p>
              <p className="text-sm text-muted-foreground mt-1">{errorMessage}</p>
            </div>
            <div className="flex flex-col gap-2">
              <Button onClick={() => setStep("select")} variant="outline" className="w-full">
                Try Again
              </Button>
              <Button onClick={handleClose} variant="ghost" className="w-full text-muted-foreground">
                Close
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
