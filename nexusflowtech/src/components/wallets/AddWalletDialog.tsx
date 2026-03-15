import React, { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Wallet, RefreshCw, Link, PencilLine } from "lucide-react";
import { toast } from "sonner";
import { TooltipInfo } from "@/components/ui/tooltip-info";
import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import { useTonConnect } from "@/hooks/useTonConnect";
import { useWalletSessions } from "@/hooks/useWalletSessions";

const walletAddressSchema = z
  .string()
  .min(48, "TON address must be at least 48 characters")
  .max(66, "TON address is too long");

type AddWalletMode = "connect" | "track";

export interface AddWalletDialogProps {
  userId: string | undefined;
  canAddWallet: boolean;
  canAddTrackedWallet?: boolean;
  onWalletAdded: () => void | Promise<void>;
  onUpgradeNeeded?: (feature: "wallets") => void;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  existingWalletAddresses?: string[];
  /** Which tab to show by default: "linked" opens connect, "tracked" opens track */
  defaultTab?: "linked" | "tracked";
}

export function AddWalletDialog({
  userId,
  canAddWallet,
  canAddTrackedWallet = canAddWallet,
  onWalletAdded,
  onUpgradeNeeded,
  trigger,
  open,
  onOpenChange,
  existingWalletAddresses = [],
  defaultTab,
}: AddWalletDialogProps) {
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [mode, setMode] = useState<AddWalletMode>(defaultTab === "tracked" ? "track" : "connect");

  const [newWalletAddress, setNewWalletAddress] = useState("");
  const [newWalletName, setNewWalletName] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  
  // Track if we're waiting for TON Connect to complete
  const [waitingForTonConnect, setWaitingForTonConnect] = useState(false);
  
  // Ref to hold the wallet name across dialog close/reopen during connect flow
  const pendingWalletNameRef = useRef<string>("");

  const isControlled = open !== undefined;
  const dialogOpen = isControlled ? open : isAddDialogOpen;
  const setDialogOpen = isControlled ? onOpenChange! : setIsAddDialogOpen;

  const { isConnected, connectedAddress, connectWallet, isAvailable } =
    useTonConnect();

  const { captureSession } = useWalletSessions();

  // Track what was connected when dialog opened
  const addressOnOpenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!dialogOpen) {
      // Only reset if NOT waiting for TonConnect
      if (!waitingForTonConnect) {
        pendingWalletNameRef.current = "";
        addressOnOpenRef.current = null;
      }
      return;
    }

    addressOnOpenRef.current = connectedAddress || null;
    
    setMode("connect");
    setNewWalletAddress("");
    // Restore pending name if returning from TonConnect flow
    if (waitingForTonConnect && pendingWalletNameRef.current) {
      setNewWalletName(pendingWalletNameRef.current);
    } else {
      setNewWalletName("");
    }
  }, [dialogOpen]);
  
  // Auto-save wallet when TON Connect flow completes
  useEffect(() => {
    if (waitingForTonConnect && isConnected && connectedAddress) {
      // Check if this is a genuinely new connection (not the one present when dialog opened)
      if (addressOnOpenRef.current === connectedAddress) return;
      
      setWaitingForTonConnect(false);
      
      const isAlreadySaved = existingWalletAddresses.some(
        addr => addr.toLowerCase() === connectedAddress.toLowerCase()
      );
      if (isAlreadySaved) {
        toast.info("This wallet is already saved. Connect a different wallet to add it.");
        pendingWalletNameRef.current = "";
        setDialogOpen(true);
        return;
      }
      handleAutoSaveWallet(connectedAddress, pendingWalletNameRef.current);
    }
  }, [waitingForTonConnect, isConnected, connectedAddress, existingWalletAddresses]);

  const handleAutoSaveWallet = async (address: string, walletName: string) => {
    if (!userId) {
      toast.error("Please sign in first");
      setDialogOpen(true);
      return;
    }

    if (!canAddWallet) {
      if (onUpgradeNeeded) {
        onUpgradeNeeded("wallets");
      } else {
        toast.error("Upgrade to Pro to connect more wallets");
      }
      setDialogOpen(true);
      return;
    }

    setIsAdding(true);

    // Capture the session BEFORE disconnecting the UI provider
    let captured = false;
    try {
      captured = await captureSession(address);
      console.log(`Session captured for ${address}: ${captured}`);
    } catch (err) {
      console.warn("Session capture failed (non-fatal):", err);
    }

    // Check if this is the user's first linked wallet → auto-set as primary
    const { count } = await supabase
      .from("wallets")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("connection_type", "linked");

    const isPrimary = (count ?? 0) === 0;

    const { error } = await supabase.from("wallets").insert({
      user_id: userId,
      wallet_address: address,
      wallet_name: walletName || null,
      chain: "TON",
      connection_type: "linked",
      is_primary: isPrimary,
    });

    if (error) {
      if (error.code === "23505") {
        toast.error("This wallet is already connected");
      } else {
        toast.error("Failed to add wallet");
        console.error("Wallet insert error:", error);
      }
      setIsAdding(false);
      pendingWalletNameRef.current = "";
      setDialogOpen(true);
      return;
    }

    toast.success("Wallet linked successfully!");
    pendingWalletNameRef.current = "";
    await onWalletAdded();
    setIsAdding(false);
  };

  const handleAddTrackingWallet = async () => {
    if (!userId) {
      toast.error("Please sign in first");
      return;
    }

    if (!canAddTrackedWallet) {
      if (onUpgradeNeeded) {
        setDialogOpen(false);
        onUpgradeNeeded("wallets");
      } else {
        toast.error("Upgrade to Pro to track more wallets");
      }
      return;
    }

    const validation = walletAddressSchema.safeParse(newWalletAddress);
    if (!validation.success) {
      toast.error(validation.error.errors[0].message);
      return;
    }

    setIsAdding(true);

    const { error } = await supabase.from("wallets").insert({
      user_id: userId,
      wallet_address: newWalletAddress,
      wallet_name: newWalletName || null,
      chain: "TON",
      connection_type: "tracked",
    });

    if (error) {
      if (error.code === "23505") {
        toast.error("This wallet is already connected");
      } else {
        toast.error("Failed to add wallet");
      }
      setIsAdding(false);
      return;
    }

    toast.success("Wallet added for tracking!");
    await onWalletAdded();
    setDialogOpen(false);
    setIsAdding(false);
  };

  const handleDialogOpenChange = (open: boolean) => {
    setDialogOpen(open);
  };

  return (
    <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
        <DialogContent 
          className="glass-card border-border"
        >
          <DialogHeader>
            <DialogTitle className="font-display">Add TON Wallet</DialogTitle>
            <DialogDescription>
              Link your wallet via TON Connect (recommended) or track a wallet by address.
            </DialogDescription>
          </DialogHeader>

          <Tabs value={mode} onValueChange={(v) => setMode(v as AddWalletMode)}>
            <TabsList className="w-full">
              <TabsTrigger value="connect" className="flex-1">
                <Link className="h-4 w-4 mr-2" />
                Link wallet
              </TabsTrigger>
              <TabsTrigger value="track" className="flex-1">
                <PencilLine className="h-4 w-4 mr-2" />
                Track address
              </TabsTrigger>
            </TabsList>

            <TabsContent value="connect" className="mt-4">
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="wallet-name-connect">Wallet Name (optional)</Label>
                  <Input
                    id="wallet-name-connect"
                    placeholder="My Main Wallet"
                    value={newWalletName}
                    onChange={(e) => setNewWalletName(e.target.value)}
                    className="bg-input"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center space-x-2">
                    <span>Connection</span>
                    <TooltipInfo content="This will open your wallet app and ask you to approve connecting this app. The wallet will be saved automatically once connected." />
                  </Label>

                  <Button
                    type="button"
                    className="w-full"
                    onClick={async (e) => {
                      e.stopPropagation();
                      // Stash the name before dialog closes
                      pendingWalletNameRef.current = newWalletName;
                      setWaitingForTonConnect(true);
                      setDialogOpen(false);
                      connectWallet();
                    }}
                    disabled={!isAvailable || isAdding}
                  >
                    {isAdding ? (
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Wallet className="h-4 w-4 mr-2" />
                    )}
                    {isAdding ? "Saving..." : "Connect Wallet"}
                  </Button>

                  <p className="text-xs text-muted-foreground text-center">
                    Your wallet will be saved automatically after connecting
                  </p>
                </div>

                {!isAvailable && (
                  <p className="text-xs text-muted-foreground">
                    Wallet connection isn't available right now.
                  </p>
                )}
              </div>
            </TabsContent>

            <TabsContent value="track" className="mt-4">
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="wallet-address" className="flex items-center space-x-2">
                    <span>Wallet Address</span>
                    <TooltipInfo content="Tracking-only: no wallet approval is required, and you won't be able to send NFTs from this address unless you also link the same wallet via TON Connect." />
                  </Label>
                  <Input
                    id="wallet-address"
                    placeholder="EQ... / UQ..."
                    value={newWalletAddress}
                    onChange={(e) => setNewWalletAddress(e.target.value)}
                    className="font-mono bg-input"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="wallet-name">Wallet Name (optional)</Label>
                  <Input
                    id="wallet-name"
                    placeholder="My Watch Wallet"
                    value={newWalletName}
                    onChange={(e) => setNewWalletName(e.target.value)}
                    className="bg-input"
                  />
                </div>

                <Button
                  onClick={handleAddTrackingWallet}
                  className="w-full"
                  disabled={isAdding || !newWalletAddress}
                >
                  {isAdding ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Wallet className="h-4 w-4 mr-2" />
                  )}
                  {isAdding ? "Adding..." : "Add Tracking Wallet"}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
  );
}
