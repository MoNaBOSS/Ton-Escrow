import React, { useState, useMemo } from "react";
import { Copy, Check } from "lucide-react";
import { toast } from "sonner";
import { toFriendlyAddress } from "@/lib/ton/address";

interface CopyableAddressProps {
  address: string;
  /** Number of characters to show at start */
  startChars?: number;
  /** Number of characters to show at end */
  endChars?: number;
  className?: string;
}
const CopyableAddress = React.forwardRef<HTMLDivElement, CopyableAddressProps>(
  ({ address, startChars = 6, endChars = 4, className = "" }, ref) => {
    const [copied, setCopied] = useState(false);

    // Convert to user-friendly format
    const friendlyAddress = useMemo(() => toFriendlyAddress(address), [address]);
    
    const shortenedAddress = `${friendlyAddress.slice(0, startChars)}...${friendlyAddress.slice(-endChars)}`;

    const handleCopy = async (e: React.MouseEvent) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(friendlyAddress);
        setCopied(true);
        toast.success("Address copied to clipboard");
        setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        toast.error("Failed to copy address");
      }
    };

    return (
      <div
        ref={ref}
        className={`inline-flex items-center gap-1.5 text-muted-foreground font-mono cursor-pointer hover:text-foreground transition-colors ${className}`}
        onClick={handleCopy}
        title={friendlyAddress}
      >
        <span className="truncate">{shortenedAddress}</span>
        {copied ? (
          <Check className="h-3 w-3 text-primary flex-shrink-0" />
        ) : (
          <Copy className="h-3 w-3 flex-shrink-0" />
        )}
      </div>
    );
  }
);

CopyableAddress.displayName = "CopyableAddress";

export { CopyableAddress };
