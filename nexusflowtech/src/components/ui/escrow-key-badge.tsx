import { Copy, Check, Key } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

interface EscrowKeyBadgeProps {
  escrowKey: string | null;
  className?: string;
  /** compact = inline badge, full = labeled card-style */
  variant?: "compact" | "full";
}

export function EscrowKeyBadge({ escrowKey, className = "", variant = "compact" }: EscrowKeyBadgeProps) {
  const [copied, setCopied] = useState(false);

  if (!escrowKey) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(escrowKey);
    setCopied(true);
    toast.success("Escrow Key copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  if (variant === "full") {
    return (
      <div className={`rounded-lg border border-border bg-muted/30 p-3 space-y-1 ${className}`}>
        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
          <Key className="h-3 w-3 text-primary" />
          Your Escrow Key
        </p>
        <button
          onClick={handleCopy}
          className="flex items-center gap-2 group"
        >
          <span className="font-mono text-base font-semibold tracking-[0.2em] text-foreground">
            {escrowKey}
          </span>
          {copied ? (
            <Check className="h-3.5 w-3.5 text-green-500" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
          )}
        </button>
        <p className="text-[10px] text-muted-foreground">
          Share this key so others can send you escrow trades
        </p>
      </div>
    );
  }

  return (
    <button
      onClick={handleCopy}
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-primary/10 border border-primary/20 hover:bg-primary/15 transition-colors ${className}`}
    >
      <Key className="h-3 w-3 text-primary" />
      <span className="font-mono text-xs font-semibold tracking-wider text-foreground">
        {escrowKey}
      </span>
      {copied ? (
        <Check className="h-3 w-3 text-green-500" />
      ) : (
        <Copy className="h-3 w-3 text-muted-foreground" />
      )}
    </button>
  );
}
