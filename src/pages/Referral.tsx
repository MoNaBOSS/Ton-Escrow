import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  Gift,
  Copy,
  Check,
  AlertTriangle,
  Crown,
  Loader2,
  Users,
  Star,
  Zap,
  Shield,
  Coins,
  Trophy,
  Send,
  Wallet,
  Sparkles,
} from "lucide-react";
import { useReferral } from "@/hooks/useReferral";

type TabValue = "rewards" | "referral";

export default function Referral() {
  const navigate = useNavigate();
  const { data, isLoading, setCode, applyCode, completeTask, refetch } = useReferral();
  const [activeTab, setActiveTab] = useState<TabValue>("rewards");
  const [codeInput, setCodeInput] = useState("");
  const [isSettingCode, setIsSettingCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [applyCodeInput, setApplyCodeInput] = useState("");
  const [isApplyingCode, setIsApplyingCode] = useState(false);
  const [claimingTask, setClaimingTask] = useState<string | null>(null);

  const handleSetCode = async () => {
    if (!codeInput.trim()) return;
    setIsSettingCode(true);
    try {
      await setCode(codeInput.trim());
      toast.success("Referral code set successfully!");
      setCodeInput("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to set code");
    } finally {
      setIsSettingCode(false);
    }
  };

  const handleCopyLink = () => {
    if (!data?.code) return;
    const link = `https://nexusflowtech.pro/auth?mode=signup&ref=${data.code}`;
    navigator.clipboard.writeText(link);
    setCopied(true);
    toast.success("Referral link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyCode = () => {
    if (!data?.code) return;
    navigator.clipboard.writeText(data.code);
    toast.success("Referral code copied!");
  };

  const handleClaimTask = async (taskType: string) => {
    setClaimingTask(taskType);
    try {
      await completeTask(taskType);
      toast.success("Task completed! 0.2 TON credit added.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to claim reward");
    } finally {
      setClaimingTask(null);
    }
  };

  const proCount = data?.proReferralCount ?? 0;

  const milestones = [
    { target: 3, label: "1 month Pro bonus (21+30 days)", reached: proCount >= 3 },
    { target: 10, label: "Lifetime Pro", reached: proCount >= 10 },
    { target: 25, label: "Lifetime 0 NFT service fees", reached: proCount >= 25 },
  ];

  if (isLoading) {
    return (
      <div className="min-h-screen">
        <Header />
        <div className="container py-12 flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  const completedTasks = data?.completedTasks || [];
  const taskEligibility = data?.taskEligibility || {};

  const onboardingTasks = [
    {
      type: "link_telegram",
      label: "Link a Telegram account",
      icon: Send,
      reward: 0.2,
    },
    {
      type: "connect_wallet",
      label: "Connect TON Wallet",
      icon: Wallet,
      reward: 0.2,
    },
    {
      type: "link_goodies",
      label: "Link Goodies account",
      icon: Sparkles,
      reward: 0.2,
    },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden">
      <Header />
      <main className="container px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 max-w-4xl overflow-hidden">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold gradient-text flex items-center gap-2 sm:gap-3">
              <Gift className="h-6 w-6 sm:h-8 sm:w-8 flex-shrink-0" />
              {activeTab === "rewards" ? "Rewards" : "Referral Program"}
            </h1>
            <p className="text-muted-foreground">
              {activeTab === "rewards"
                ? "View your rewards breakdown and what you can earn."
                : "Invite friends, earn rewards. Share your code and get rewarded when they go Pro."}
            </p>
          </div>

          {/* Tab Switch */}
          <div className="inline-flex items-center rounded-lg border border-border/50 bg-muted/30 p-1">
            {(["rewards", "referral"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`relative px-4 py-2 rounded-md text-sm font-medium transition-colors duration-200 ${
                  activeTab === tab
                    ? "text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {activeTab === tab && (
                  <motion.span
                    layoutId="referral-tab-pill"
                    className="absolute inset-0 rounded-md bg-primary shadow-sm"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  />
                )}
                <span className="relative z-10">
                  {tab === "rewards" ? "Rewards" : "Referral"}
                </span>
              </button>
            ))}
          </div>
        </motion.div>

        {activeTab === "rewards" ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="space-y-6"
          >
            {/* Get Started Tasks */}
            <Card className="glass-card">
              <CardHeader>
                <CardTitle className="font-display text-lg flex items-center gap-2">
                  <Star className="h-5 w-5 text-primary" />
                  Get Started Tasks
                </CardTitle>
                <CardDescription>
                  Complete these tasks to earn service fee credits
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {onboardingTasks.map((task) => {
                  const isCompleted = completedTasks.includes(task.type);
                  const isEligible = taskEligibility[task.type] === true;
                  const isClaiming = claimingTask === task.type;

                  return (
                    <div
                      key={task.type}
                      className={`flex items-center justify-between p-3 rounded-lg border ${
                        isCompleted
                          ? "border-primary/30 bg-primary/5"
                          : "border-border/50 bg-muted/20"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                          isCompleted ? "bg-primary/20" : "bg-muted/50"
                        }`}>
                          <task.icon className={`h-4 w-4 ${isCompleted ? "text-primary" : "text-muted-foreground"}`} />
                        </div>
                        <div>
                          <p className={`text-sm font-medium ${isCompleted ? "text-foreground" : "text-foreground"}`}>
                            {task.label}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            +{task.reward} TON service fee credit
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isCompleted ? (
                          <Badge variant="default" className="bg-primary/20 text-primary border-primary/30">
                            <Check className="h-3 w-3 mr-1" /> Claimed
                          </Badge>
                        ) : isEligible ? (
                          <Button
                            size="sm"
                            onClick={() => handleClaimTask(task.type)}
                            disabled={isClaiming}
                            className="glow-effect"
                          >
                            {isClaiming ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              "Claim"
                            )}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              if (task.type === "link_telegram") navigate("/settings?tab=profile");
                              else if (task.type === "connect_wallet") navigate("/wallets");
                              else if (task.type === "link_goodies") navigate("/dashboard");
                            }}
                          >
                            {task.type === "link_telegram" ? "Link" : task.type === "connect_wallet" ? "Connect" : "Link"}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {data?.profile && (
              <Card className="glass-card">
                <CardHeader>
                  <CardTitle className="font-display text-lg flex items-center gap-2">
                    <Zap className="h-5 w-5 text-primary" />
                    Your Perks
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    <BenefitCard
                      label="Teddie Ultimate Discount"
                      value={data.profile.hasTeddieUltimate ? "Active" : "Inactive"}
                      active={data.profile.hasTeddieUltimate}
                    />
                  </div>
                </CardContent>
              </Card>
            )}
          </motion.div>
        ) : (
          <>
            <ReferralTab
              data={data}
              proCount={proCount}
              milestones={milestones}
              codeInput={codeInput}
              setCodeInput={setCodeInput}
              isSettingCode={isSettingCode}
              handleSetCode={handleSetCode}
              handleCopyCode={handleCopyCode}
              handleCopyLink={handleCopyLink}
              copied={copied}
            />
            <RewardsTab
              data={data}
              proCount={proCount}
              milestones={milestones}
              applyCodeInput={applyCodeInput}
              setApplyCodeInput={setApplyCodeInput}
              isApplyingCode={isApplyingCode}
              setIsApplyingCode={setIsApplyingCode}
              applyCode={applyCode}
            />
            <InvitedUsersBlock data={data} proCount={proCount} />
          </>
        )}
      </main>
    </div>
  );
}

/* ─── Rewards Tab (shown under Referral tab) ────────────────── */

interface RewardsTabProps {
  data: ReturnType<typeof useReferral>["data"];
  proCount: number;
  milestones: { target: number; label: string; reached: boolean }[];
  applyCodeInput: string;
  setApplyCodeInput: (v: string) => void;
  isApplyingCode: boolean;
  setIsApplyingCode: (v: boolean) => void;
  applyCode: (code: string) => Promise<unknown>;
}

function RewardsTab({
  data,
  proCount,
  milestones,
  applyCodeInput,
  setApplyCodeInput,
  isApplyingCode,
  setIsApplyingCode,
  applyCode,
}: RewardsTabProps) {
  return (
    <>
      {/* Rewards Breakdown */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
      >
        <div className="grid md:grid-cols-2 gap-4">
          <Card className="glass-card">
            <CardHeader>
              <CardTitle className="font-display text-base flex items-center gap-2">
                <Crown className="h-5 w-5 text-primary" />
                Inviter Rewards
              </CardTitle>
              <CardDescription>What you get for each referral</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <RewardRow icon={Zap} text="+7 days Pro per each Pro referral" />
              <RewardRow icon={Crown} text="3 Pro referrals → 1 month Pro bonus" />
              <RewardRow icon={Trophy} text="10 Pro referrals → Lifetime Pro" />
              <RewardRow icon={Shield} text="25 Pro referrals → Lifetime 0 NFT service fees" />
            </CardContent>
          </Card>

          <Card className="glass-card">
            <CardHeader>
              <CardTitle className="font-display text-base flex items-center gap-2">
                <Gift className="h-5 w-5 text-accent" />
                Invited User Rewards
              </CardTitle>
              <CardDescription>What your friends get</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <RewardRow icon={Crown} text="+3 days Pro trial" />
              <RewardRow icon={Coins} text="0.5 TON service fee credit" />
              <RewardRow icon={Zap} text="10% off first Pro purchase" />
            </CardContent>
          </Card>
        </div>
      </motion.div>

      {/* Milestones & Stats */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
      >
        <Card className="glass-card">
          <CardHeader>
            <CardTitle className="font-display text-lg flex items-center gap-2">
              <Trophy className="h-5 w-5 text-primary" />
              Your Progress
            </CardTitle>
            <CardDescription>
              {data?.totalReferrals ?? 0} total referrals · {proCount} Pro referrals
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-3 mb-6">
              {milestones.map((m) => (
                <div
                  key={m.target}
                  className={`rounded-lg p-3 text-center border ${
                    m.reached
                      ? "border-primary/50 bg-primary/10"
                      : "border-border/50 bg-muted/30"
                  }`}
                >
                  <p className="text-2xl font-bold font-display">
                    {m.reached ? (
                      <Check className="h-6 w-6 text-primary mx-auto" />
                    ) : (
                      <span className="text-muted-foreground">{m.target}</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">{m.label}</p>
                </div>
              ))}
            </div>

            {/* Progress bar */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Pro referrals: {proCount}</span>
                <span>Next: {proCount < 3 ? 3 : proCount < 10 ? 10 : proCount < 25 ? 25 : "All unlocked!"}</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min((proCount / 25) * 100, 100)}%`,
                    background: "var(--gradient-primary)",
                  }}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Active Benefits */}
      {data?.profile && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
        >
          <Card className="glass-card">
            <CardHeader>
              <CardTitle className="font-display text-lg flex items-center gap-2">
                <Zap className="h-5 w-5 text-primary" />
                Your Active Benefits
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Apply referral code — only if user hasn't applied one yet */}
              {!data.profile.referralCodeUsed && (
                <div className="rounded-lg p-3 border border-accent/20 bg-accent/5 space-y-2">
                  <div className="flex items-center gap-2">
                    <Gift className="h-4 w-4 text-accent shrink-0" />
                    <p className="text-sm text-accent font-medium">
                      Apply a referral code to unlock benefits
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Get +3 days Pro trial, 0.5 TON service fee credit, and 10% off your first Pro purchase.
                  </p>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Enter referral code"
                      value={applyCodeInput}
                      onChange={(e) => setApplyCodeInput(e.target.value.replace(/[^a-zA-Z0-9]/g, ""))}
                      maxLength={20}
                      className="bg-input text-sm"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        const code = applyCodeInput.trim();
                        if (!code) return;
                        if (data?.code && code.toLowerCase() === data.code.toLowerCase()) {
                          toast.error("You can't use your own referral code.");
                          return;
                        }
                        setIsApplyingCode(true);
                        try {
                          await applyCode(code);
                          toast.success("Referral code applied! Benefits activated.");
                          setApplyCodeInput("");
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Failed to apply code");
                        } finally {
                          setIsApplyingCode(false);
                        }
                      }}
                      disabled={isApplyingCode || applyCodeInput.length < 3}
                      className="shrink-0"
                    >
                      {isApplyingCode ? <Loader2 className="h-3 w-3 animate-spin" /> : "Apply"}
                    </Button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <BenefitCard
                  label="Service Fee Credit"
                  value={`${data.profile.serviceFeeCreditTon.toFixed(2)} TON`}
                  active={data.profile.serviceFeeCreditTon > 0}
                />
                <BenefitCard
                  label="Lifetime Zero NFT Fees"
                  value={data.profile.lifetimeZeroFees ? "Active" : "Locked"}
                  active={data.profile.lifetimeZeroFees}
                />
                <BenefitCard
                  label="Lifetime Pro"
                  value={data.profile.lifetimePro ? "Active" : "Locked"}
                  active={data.profile.lifetimePro}
                />
                <BenefitCard
                  label="First Pro Discount"
                  value={data.profile.firstProDiscountUsed ? "Used" : data.profile.referralCodeUsed ? "Available" : "N/A"}
                  active={!data.profile.firstProDiscountUsed && !!data.profile.referralCodeUsed}
                />
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}
    </>
  );
}

/* ─── Referral Tab ───────────────────────────────────────────── */

interface ReferralTabProps {
  data: ReturnType<typeof useReferral>["data"];
  proCount: number;
  milestones: { target: number; label: string; reached: boolean }[];
  codeInput: string;
  setCodeInput: (v: string) => void;
  isSettingCode: boolean;
  handleSetCode: () => void;
  handleCopyCode: () => void;
  handleCopyLink: () => void;
  copied: boolean;
}

function ReferralTab({
  data,
  proCount,
  milestones,
  codeInput,
  setCodeInput,
  isSettingCode,
  handleSetCode,
  handleCopyCode,
  handleCopyLink,
  copied,
}: ReferralTabProps) {
  return (
    <>
      {/* Set / Display Referral Code */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
      >
        <Card className="glass-card">
          <CardHeader>
            <CardTitle className="font-display text-lg flex items-center gap-2">
              <Star className="h-5 w-5 text-primary" />
              Your Referral Code
            </CardTitle>
            <CardDescription>
              {data?.code
                ? "Share your unique code or link with friends."
                : "Choose a unique code that friends can use. This can only be set once."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data?.code ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="glass-card rounded-lg px-4 py-3 font-mono text-lg font-semibold text-primary flex-1">
                    {data.code}
                  </div>
                  <Button variant="outline" size="icon" onClick={handleCopyCode}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-muted-foreground">
                    Referral Link
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={`https://nexusflowtech.pro/auth?mode=signup&ref=${data.code}`}
                      className="font-mono text-xs bg-input"
                    />
                    <Button variant="outline" onClick={handleCopyLink} className="shrink-0">
                      {copied ? (
                        <Check className="h-4 w-4 text-primary" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
                  <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                  <p className="text-sm text-destructive">
                    Your referral code can only be set once and cannot be changed afterward.
                  </p>
                </div>

                <div className="flex gap-2">
                  <Input
                    placeholder="Enter code (3-20 alphanumeric chars)"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.replace(/[^a-zA-Z0-9]/g, ""))}
                    maxLength={20}
                    className="bg-input"
                  />
                  <Button
                    onClick={handleSetCode}
                    disabled={isSettingCode || codeInput.length < 3}
                    className="glow-effect shrink-0"
                  >
                    {isSettingCode ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Set Code"
                    )}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>
    </>
  );
}

/* ─── Invited Users Block ────────────────────────────────────── */

interface InvitedUsersBlockProps {
  data: ReturnType<typeof useReferral>["data"];
  proCount: number;
}

function InvitedUsersBlock({ data, proCount }: InvitedUsersBlockProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.5 }}
    >
      <Card className="glass-card">
        <CardHeader>
          <CardTitle className="font-display text-lg flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Invited Users
          </CardTitle>
          <CardDescription>
            {data?.totalReferrals ?? 0} total referrals · {proCount} Pro referrals
          </CardDescription>
        </CardHeader>
        <CardContent>
          {(data?.referredUsers?.length ?? 0) === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Users className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p>No referrals yet. Share your code to get started!</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead className="text-center">Pro Purchase</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.referredUsers.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">{u.displayName}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(u.joinedAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-center">
                      {u.purchasedPro ? (
                        <Badge variant="default" className="bg-primary/20 text-primary border-primary/30">
                          <Check className="h-3 w-3 mr-1" /> Pro
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          Free
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

/* ─── Shared Sub-Components ──────────────────────────────────── */

function RewardRow({ icon: Icon, text }: { icon: React.ElementType; text: string }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
        <Icon className="h-3.5 w-3.5 text-primary" />
      </div>
      <span className="text-foreground">{text}</span>
    </div>
  );
}

function BenefitCard({ label, value, active }: { label: string; value: string; active: boolean }) {
  return (
    <div
      className={`rounded-lg p-3 border text-center ${
        active ? "border-primary/30 bg-primary/5" : "border-border/50 bg-muted/20"
      }`}
    >
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      <p className={`text-sm font-semibold ${active ? "text-primary" : "text-muted-foreground"}`}>
        {value}
      </p>
    </div>
  );
}
