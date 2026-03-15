import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { motion } from "framer-motion";
import { Key, Lock, Loader2, Check, Eye, EyeOff, Fingerprint, Trash2, Crown } from "lucide-react";
import { toast } from "sonner";
import { TooltipInfo } from "@/components/ui/tooltip-info";
import { PasskeyVerifyDialog } from "@/components/settings/PasskeyVerifyDialog";

interface SecurityTabProps {
  userId: string | undefined;
  subscriptionTier?: string;
  onUpgradePro?: () => void;
}

interface SecuritySettings {
  passkey_enabled: boolean;
  hasPasskey: boolean;
}

export function SecurityTab({ userId, subscriptionTier = "free", onUpgradePro }: SecurityTabProps) {
  const [isLoading, setIsLoading] = useState(true);
  const [settings, setSettings] = useState<SecuritySettings>({
    passkey_enabled: false,
    hasPasskey: false,
  });

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Passkey
  const [passkey, setPasskey] = useState("");
  const [confirmPasskey, setConfirmPasskey] = useState("");
  const [isSavingPasskey, setIsSavingPasskey] = useState(false);
  const [showPasskey, setShowPasskey] = useState(false);

  // Passkey verification dialog
  const [showVerifyDialog, setShowVerifyDialog] = useState(false);
  const [verifyDialogPurpose, setVerifyDialogPurpose] = useState<"disable" | "enable" | "change" | "remove">("disable");

  // Pending passkey change (stored after old passkey verified)
  const [pendingNewPasskey, setPendingNewPasskey] = useState<string | null>(null);

  useEffect(() => {
    if (userId) {
      fetchSecuritySettings();
    }
  }, [userId]);

  const fetchSecuritySettings = async () => {
    setIsLoading(true);
    // Use edge function to check status — never fetch hash to client
    const { data, error } = await supabase.functions.invoke("passkey-api", {
      body: { action: "check_status" },
    });

    if (data && !error) {
      setSettings({
        passkey_enabled: !!data.isEnabled,
        hasPasskey: !!data.hasPasskey,
      });
    }
    setIsLoading(false);
  };

  const handleChangePassword = async () => {
    if (!newPassword || !confirmPassword) {
      toast.error("Please fill in all password fields");
      return;
    }
    if (newPassword.length < 6) {
      toast.error("New password must be at least 6 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New passwords do not match");
      return;
    }

    setIsChangingPassword(true);
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Password changed successfully");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
    setIsChangingPassword(false);
  };

  const handleSavePasskey = async () => {
    if (!passkey) {
      toast.error("Please enter a pass-key");
      return;
    }
    if (passkey.length < 4) {
      toast.error("Pass-key must be at least 4 characters");
      return;
    }
    if (passkey !== confirmPasskey) {
      toast.error("Pass-keys do not match");
      return;
    }

    // If a passkey already exists, require old passkey verification first
    if (settings.hasPasskey) {
      setPendingNewPasskey(passkey);
      setVerifyDialogPurpose("change");
      setShowVerifyDialog(true);
      return;
    }

    await applyNewPasskey(passkey);
  };

  const applyNewPasskey = async (newPasskeyValue: string, currentPasskeyValue?: string) => {
    setIsSavingPasskey(true);

    const { data, error } = await supabase.functions.invoke("passkey-api", {
      body: {
        action: "set_passkey",
        passkey: newPasskeyValue,
        ...(currentPasskeyValue ? { current_passkey: currentPasskeyValue } : {}),
      },
    });

    if (error || data?.error) {
      toast.error(data?.error || "Failed to save pass-key");
    } else {
      toast.success("Pass-key set and enabled");
      setSettings({ passkey_enabled: true, hasPasskey: true });
      setPasskey("");
      setConfirmPasskey("");
    }
    setIsSavingPasskey(false);
  };

  const handleTogglePasskey = async (enabled: boolean) => {
    if (enabled && !settings.hasPasskey) {
      toast.error("Please set a pass-key first before enabling");
      return;
    }

    // Require verification to disable
    if (!enabled) {
      setVerifyDialogPurpose("disable");
      setShowVerifyDialog(true);
      return;
    }

    // Require verification to enable
    setVerifyDialogPurpose("enable");
    setShowVerifyDialog(true);
  };

  const applyPasskeyToggle = async (enabled: boolean, passkeyValue?: string) => {
    const { data, error } = await supabase.functions.invoke("passkey-api", {
      body: {
        action: "toggle_passkey",
        enabled,
        ...(passkeyValue ? { passkey: passkeyValue } : {}),
      },
    });

    if (error || data?.error) {
      toast.error(data?.error || "Failed to update pass-key setting");
    } else {
      setSettings((prev) => ({ ...prev, passkey_enabled: enabled }));
      toast.success(enabled ? "Pass-key protection enabled" : "Pass-key protection disabled");
    }
  };

  const handleRemovePasskey = () => {
    setVerifyDialogPurpose("remove");
    setShowVerifyDialog(true);
  };

  const applyRemovePasskey = async (passkeyValue: string) => {
    const { data, error } = await supabase.functions.invoke("passkey-api", {
      body: { action: "remove_passkey", passkey: passkeyValue },
    });

    if (error || data?.error) {
      toast.error(data?.error || "Failed to remove pass-key");
    } else {
      setSettings({ passkey_enabled: false, hasPasskey: false });
      toast.success("Pass-key removed successfully");
    }
  };

  // This stores the verified passkey value temporarily for the action
  const handleVerifyPasskey = async (enteredPasskey: string): Promise<boolean> => {
    // Verify server-side
    const { data, error } = await supabase.functions.invoke("passkey-api", {
      body: { action: "verify_passkey", passkey: enteredPasskey },
    });

    if (error || !data?.verified) {
      return false;
    }

    // Passkey verified — now perform the pending action
    setShowVerifyDialog(false);

    if (verifyDialogPurpose === "disable") {
      await applyPasskeyToggle(false, enteredPasskey);
    } else if (verifyDialogPurpose === "enable") {
      await applyPasskeyToggle(true);
    } else if (verifyDialogPurpose === "change" && pendingNewPasskey) {
      await applyNewPasskey(pendingNewPasskey, enteredPasskey);
      setPendingNewPasskey(null);
    } else if (verifyDialogPurpose === "remove") {
      await applyRemovePasskey(enteredPasskey);
    }

    return true;
  };

  const getVerifyDialogTitle = () => {
    switch (verifyDialogPurpose) {
      case "disable":
        return "Disable Pass-Key Protection";
      case "enable":
        return "Enable Pass-Key Protection";
      case "change":
        return "Verify Current Pass-Key";
      case "remove":
        return "Remove Pass-Key";
    }
  };

  const getVerifyDialogDescription = () => {
    switch (verifyDialogPurpose) {
      case "disable":
        return "Enter your current pass-key to disable protection.";
      case "enable":
        return "Enter your current pass-key to enable protection.";
      case "change":
        return "Enter your current pass-key to set a new one.";
      case "remove":
        return "Enter your current pass-key to permanently remove it.";
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      {/* Change Password */}
      <div className="glass-card p-6 rounded-xl">
        <h2 className="font-display text-xl font-semibold mb-1 flex items-center space-x-2">
          <Key className="h-5 w-5 text-primary" />
          <span>Change Password</span>
        </h2>
        <p className="text-muted-foreground text-sm mb-6">Update your account password</p>

        <div className="space-y-4 max-w-md">
          <div className="space-y-2">
            <Label htmlFor="current-password">Current Password</Label>
            <div className="relative">
              <Input
                id="current-password"
                type={showCurrentPassword ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="bg-input pr-10"
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                onClick={() => setShowCurrentPassword(!showCurrentPassword)}
              >
                {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-password">New Password</Label>
            <div className="relative">
              <Input
                id="new-password"
                type={showNewPassword ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="bg-input pr-10"
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                onClick={() => setShowNewPassword(!showNewPassword)}
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm New Password</Label>
            <Input
              id="confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="bg-input"
            />
          </div>

          <Button onClick={handleChangePassword} disabled={isChangingPassword}>
            {isChangingPassword ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Check className="h-4 w-4 mr-2" />
            )}
            Update Password
          </Button>
        </div>
      </div>

      {/* Transaction Pass-Key */}
      <div className="glass-card p-6 rounded-xl">
        {subscriptionTier !== "pro" ? (
          /* Locked state for free users */
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-display text-xl font-semibold flex items-center space-x-2">
                <Fingerprint className="h-5 w-5 text-muted-foreground" />
                <span>Transaction Pass-Key</span>
                <TooltipInfo content="Set a pass-key (PIN) to protect your account against unauthorized transactions. Available on Pro plan." />
              </h2>
            </div>
            <p className="text-muted-foreground text-sm mb-6">
              Protect your transactions with a pass-key — available exclusively on the Pro plan
            </p>
            <div className="p-4 rounded-lg bg-accent/10 border border-accent/30 flex items-center justify-between">
              <p className="text-sm flex items-center">
                <Crown className="h-4 w-4 mr-2 text-accent" />
                Upgrade to Pro to enable transaction pass-key protection
              </p>
              <Button size="sm" variant="default" onClick={() => onUpgradePro?.()}>
                Upgrade to Pro
              </Button>
            </div>
          </div>
        ) : (
          /* Full pass-key UI for Pro users */
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-display text-xl font-semibold flex items-center space-x-2">
                <Fingerprint className="h-5 w-5 text-primary" />
                <span>Transaction Pass-Key</span>
                <TooltipInfo content="Set a pass-key (PIN) to protect your account against unauthorized transactions. You'll be asked to enter this pass-key before any send transaction." />
              </h2>
              {settings.hasPasskey && (
                <div className="flex items-center space-x-3">
                  <Label htmlFor="passkey-toggle" className="text-sm text-muted-foreground">
                    {settings.passkey_enabled ? "Enabled" : "Disabled"}
                  </Label>
                  <Switch
                    id="passkey-toggle"
                    checked={settings.passkey_enabled}
                    onCheckedChange={handleTogglePasskey}
                  />
                </div>
              )}
            </div>
            <p className="text-muted-foreground text-sm mb-6">
              {settings.hasPasskey
                ? "Your pass-key is set. You can update, remove, or toggle protection below."
                : "Set a pass-key to require confirmation before sending transactions. Lost pass-key can't be restored!"}
            </p>

            <div className="space-y-4 max-w-md">
              <div className="space-y-2">
                <Label htmlFor="passkey">{settings.hasPasskey ? "New Pass-Key" : "Pass-Key"}</Label>
                <div className="relative">
                  <Input
                    id="passkey"
                    type={showPasskey ? "text" : "password"}
                    value={passkey}
                    onChange={(e) => setPasskey(e.target.value)}
                    placeholder="Enter pass-key (min 4 characters)"
                    className="bg-input pr-10"
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    onClick={() => setShowPasskey(!showPasskey)}
                  >
                    {showPasskey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirm-passkey">Confirm Pass-Key</Label>
                <Input
                  id="confirm-passkey"
                  type="password"
                  value={confirmPasskey}
                  onChange={(e) => setConfirmPasskey(e.target.value)}
                  placeholder="Confirm pass-key"
                  className="bg-input"
                />
              </div>

              <div className="flex items-center gap-3">
                <Button onClick={handleSavePasskey} disabled={isSavingPasskey}>
                  {isSavingPasskey ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Lock className="h-4 w-4 mr-2" />
                  )}
                  {settings.hasPasskey ? "Update Pass-Key" : "Set Pass-Key"}
                </Button>

                {settings.hasPasskey && (
                  <Button variant="destructive" onClick={handleRemovePasskey}>
                    <Trash2 className="h-4 w-4 mr-2" />
                    Remove Pass-Key
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pass-key verification dialog */}
      <PasskeyVerifyDialog
        open={showVerifyDialog}
        onOpenChange={(open) => {
          setShowVerifyDialog(open);
          if (!open) setPendingNewPasskey(null);
        }}
        onVerify={handleVerifyPasskey}
        title={getVerifyDialogTitle()}
        description={getVerifyDialogDescription()}
      />
    </motion.div>
  );
}
