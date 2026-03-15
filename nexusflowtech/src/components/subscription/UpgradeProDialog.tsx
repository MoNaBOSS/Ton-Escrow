import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Crown, Sparkles, Check } from "lucide-react";

type UpgradeFeature = "wallets" | "telegram" | "nfts" | "nft_value" | "renew" | "queue" | "passkey";

interface UpgradeProDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feature: UpgradeFeature;
  onStartPayment?: () => void;
}

const featureContent: Record<
  UpgradeFeature,
  { title: string; message: string }
> = {
  wallets: {
    title: "Unlock Unlimited Wallets",
    message:
      "You've reached the free plan limit of 1 wallet. Upgrade to Pro for unlimited wallet connections and tracking.",
  },
  telegram: {
    title: "Unlock Unlimited Goodies Accounts",
    message:
      "You've reached the free plan limit of 1 Goodies account. Upgrade to Pro for unlimited Goodies account linking.",
  },
  nfts: {
    title: "Unlock Batch NFT Transfers",
    message:
      "Free plan allows sending 1 NFT at a time. Upgrade to Pro for batch NFT transfers of up to 3 per transaction.",
  },
  nft_value: {
    title: "Unlock NFT Portfolio Valuation",
    message:
      "See the floor-price value of every NFT across your wallets and Goodies accounts. Upgrade to Pro for full portfolio insights.",
  },
  renew: {
    title: "Renew Your Pro Subscription",
    message:
      "Your Pro subscription has expired. Renew now to keep your extra wallets, Telegram accounts, and all Pro features.",
  },
  queue: {
    title: "Unlock Batch Goodies Actions",
    message:
      "Free plan allows queuing 1 action at a time per Goodies account. Upgrade to Pro for batch minting, sending, and more.",
  },
  passkey: {
    title: "Unlock Pass-Key Security Protection",
    message:
      "Protect your transactions with a pass-key. Upgrade to Pro for enhanced security on all wallet and Goodies actions.",
  },
};

const proBenefits = [
  "Unlimited wallet connections",
  "Unlimited tracked wallets",
  "Batch NFT transfers",
  "Unlimited Goodies accounts",
  "Batch Goodies actions queue",
  "NFT portfolio value calculation",
  "Pass-key security protection",
  "Reduced service fees",
  "Advanced analytics",
];

export function UpgradeProDialog({
  open,
  onOpenChange,
  feature,
  onStartPayment,
}: UpgradeProDialogProps) {
  const navigate = useNavigate();
  const content = featureContent[feature];

  const handleUpgrade = () => {
    if (onStartPayment) {
      onStartPayment();
    } else {
      onOpenChange(false);
      navigate("/settings?tab=subscription");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-center items-center">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-primary to-accent flex items-center justify-center mb-2">
            <Crown className="h-7 w-7 text-primary-foreground" />
          </div>
          <DialogTitle className="font-display text-xl">
            {content.title}
          </DialogTitle>
          <DialogDescription className="text-center">
            {content.message}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-4">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Pro includes
          </p>
          <ul className="space-y-2">
            {proBenefits.map((benefit) => (
              <li key={benefit} className="flex items-center gap-2 text-sm">
                <Check className="h-4 w-4 text-primary flex-shrink-0" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <Button onClick={handleUpgrade} className="w-full glow-effect">
            <Sparkles className="h-4 w-4 mr-2" />
            {feature === "renew" ? "Renew Pro" : "Upgrade to Pro"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="w-full text-muted-foreground"
          >
            Maybe Later
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
