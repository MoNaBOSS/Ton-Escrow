import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { useAuth } from "@/hooks/useAuth";
import { useTonConnect } from "@/hooks/useTonConnect";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { tonToNano } from "@/lib/ton/nftTransfer";
import { FACTORY_ADDRESS } from "@/lib/ton/escrowMessages";
import { toTonConnectContractAddress } from "@/lib/ton/address";
import { beginCell, Cell } from "@ton/core";
import {
  Shield,
  Settings,
  DollarSign,
  BarChart3,
  Users,
  Megaphone,
  Loader2,
  Trash2,
  Globe,
  Wrench,
  Crown,
  Upload,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

interface Metrics {
  proRevenue: Array<{ amount_usd: number; amount_token: number; payment_token: string; confirmed_at: string }>;
  escrowOffers: Array<{ status: string; fee_ton: number; created_at: string; completed_at: string | null }>;
  platformFees: Array<{ service_fee_ton: number; transaction_type: string; created_at: string; user_id: string }>;
  topUsers: Array<{ userId: string; count: number; displayName: string | null; escrowKey: string | null; tier: string; mostFrequentType: string; typeCounts: Record<string, number>; totalServiceFees: number; subscriptionRevenue: number }>;
}

const USERS_PER_PAGE = 25;

function UsersTable({ users }: { users: Metrics["topUsers"] }) {
  const [page, setPage] = useState(0);
  const totalPages = Math.max(1, Math.ceil(users.length / USERS_PER_PAGE));
  const pageUsers = users.slice(page * USERS_PER_PAGE, (page + 1) * USERS_PER_PAGE);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base">All Users</CardTitle>
            <CardDescription>{users.length} users by activity</CardDescription>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-xs text-muted-foreground min-w-[60px] text-center">
                {page + 1} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {pageUsers.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Escrow Key</TableHead>
                <TableHead>Tier</TableHead>
                <TableHead>Top Activity</TableHead>
                <TableHead className="text-right">Service Fees</TableHead>
                <TableHead className="text-right">Sub Revenue</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageUsers.map((u, i) => (
                <TableRow key={u.userId}>
                  <TableCell className="font-mono text-xs">{page * USERS_PER_PAGE + i + 1}</TableCell>
                  <TableCell className="text-sm">
                    {u.displayName || u.userId.slice(0, 8) + "..."}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{u.escrowKey || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={u.tier === "pro" ? "default" : u.tier === "trial" ? "outline" : "secondary"}
                      className={u.tier === "trial" ? "border-primary text-primary" : ""}>
                      {u.tier === "trial" ? "Trial" : u.tier === "pro" ? "Pro" : "Free"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-xs">
                      {u.mostFrequentType}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right text-xs">{u.totalServiceFees.toFixed(4)} TON</TableCell>
                  <TableCell className="text-right text-xs">${u.subscriptionRevenue.toFixed(2)}</TableCell>
                  <TableCell className="text-right font-semibold">{u.count}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">No activity data</p>
        )}
      </CardContent>
    </Card>
  );
}

export default function Admin() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings, isLoading, isAdmin, updateSettings, refetch } = useAdminSettings();
  const { sendRawTransaction, isConnected, connectWallet } = useTonConnect();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [proposeBocHex, setProposeBocHex] = useState("");
  const [upgradeLoading, setUpgradeLoading] = useState(false);

  // Local form state
  const [announcementText, setAnnouncementText] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [discountedPrice, setDiscountedPrice] = useState("");
  const [yearlyPrice, setYearlyPrice] = useState("");

  useEffect(() => {
    if (!isLoading && !isAdmin) {
      navigate("/dashboard", { replace: true });
    }
  }, [isLoading, isAdmin, navigate]);

  useEffect(() => {
    setAnnouncementText(settings.announcement_text || "");
    setBasePrice(String(settings.pro_base_price_usd));
    setDiscountedPrice(String(settings.pro_discounted_price_usd));
    setYearlyPrice(String(settings.pro_yearly_price_usd));
  }, [settings]);

  const fetchMetrics = async () => {
    setMetricsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-api", {
        body: { action: "get_metrics" },
      });
      if (error) throw error;
      setMetrics(data);
    } catch (e: any) {
      toast.error("Failed to load metrics: " + e.message);
    } finally {
      setMetricsLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) fetchMetrics();
  }, [isAdmin]);

  const handleToggle = async (key: string, value: boolean) => {
    setSaving(true);
    try {
      await updateSettings({ [key]: value } as any);
      toast.success(`${key.replace(/_/g, " ")} updated`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleNetworkSwitch = async (mode: string) => {
    setSaving(true);
    try {
      await updateSettings({ network_mode: mode });
      toast.success(`Network switched to ${mode}`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleGoodiesEnvSwitch = async (env: string) => {
    setSaving(true);
    try {
      await updateSettings({ goodies_environment: env });
      toast.success(`Goodies environment switched to ${env}`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAnnouncement = async () => {
    setSaving(true);
    try {
      await updateSettings({ announcement_text: announcementText || null });
      toast.success("Announcement saved");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSavePricing = async () => {
    const base = parseFloat(basePrice);
    const disc = parseFloat(discountedPrice);
    const yearly = parseFloat(yearlyPrice);
    if (isNaN(base) || isNaN(disc) || isNaN(yearly)) {
      toast.error("Invalid price values");
      return;
    }
    setSaving(true);
    try {
      await updateSettings({
        pro_base_price_usd: base,
        pro_discounted_price_usd: disc,
        pro_yearly_price_usd: yearly,
      });
      toast.success("Pricing updated");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleClearQueues = async () => {
    if (!confirm("Clear ALL pending/in-progress Goodies queue items?")) return;
    try {
      const { error } = await supabase.functions.invoke("admin-api", {
        body: { action: "clear_all_queues" },
      });
      if (error) throw error;
      toast.success("All queues cleared");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  if (isLoading || !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  // Metrics calculations
  const totalProRevenue = metrics?.proRevenue?.reduce((s, p) => s + Number(p.amount_usd), 0) ?? 0;
  const totalProSales = metrics?.proRevenue?.length ?? 0;
  const totalPlatformFees = metrics?.platformFees?.reduce((s, t) => s + Number(t.service_fee_ton), 0) ?? 0;
  const totalEscrowOffers = metrics?.escrowOffers?.length ?? 0;
  const completedEscrow = metrics?.escrowOffers?.filter((o) => o.status === "completed").length ?? 0;
  const escrowFees = metrics?.escrowOffers?.reduce((s, o) => s + Number(o.fee_ton || 0), 0) ?? 0;

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container py-8 max-w-5xl space-y-6">
        <div className="flex items-center gap-3">
          <Shield className="h-8 w-8 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">Admin Panel</h1>
            <p className="text-sm text-muted-foreground">Platform management & configuration</p>
          </div>
        </div>

        <Tabs defaultValue="controls" className="space-y-4">
          <TabsList className="grid grid-cols-4 w-full max-w-lg">
            <TabsTrigger value="controls" className="flex items-center gap-1.5">
              <Settings className="h-3.5 w-3.5" />
              Controls
            </TabsTrigger>
            <TabsTrigger value="metrics" className="flex items-center gap-1.5">
              <BarChart3 className="h-3.5 w-3.5" />
              Metrics
            </TabsTrigger>
            <TabsTrigger value="users" className="flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" />
              Users
            </TabsTrigger>
            <TabsTrigger value="contracts" className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              Contracts
            </TabsTrigger>
          </TabsList>

          {/* Controls Tab */}
          <TabsContent value="controls" className="space-y-4">
            {/* Platform Fees */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <DollarSign className="h-4 w-4" />
                  Platform Fees
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Enable platform fees</p>
                    <p className="text-xs text-muted-foreground">Toggle service fees on all transfers</p>
                  </div>
                  <Switch
                    checked={settings.platform_fees_enabled}
                    onCheckedChange={(v) => handleToggle("platform_fees_enabled", v)}
                    disabled={saving}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Network Mode */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Globe className="h-4 w-4" />
                  Network Mode
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-3">
                  <Button
                    variant={settings.network_mode === "testnet" ? "default" : "outline"}
                    size="sm"
                    onClick={() => handleNetworkSwitch("testnet")}
                    disabled={saving}
                  >
                    Testnet
                  </Button>
                  <Button
                    variant={settings.network_mode === "mainnet" ? "default" : "outline"}
                    size="sm"
                    onClick={() => handleNetworkSwitch("mainnet")}
                    disabled={saving}
                  >
                    Mainnet
                  </Button>
                  <Badge variant={settings.network_mode === "mainnet" ? "destructive" : "secondary"}>
                    {settings.network_mode}
                  </Badge>
                </div>
              </CardContent>
            </Card>

            {/* Goodies Environment */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Wrench className="h-4 w-4" />
                  Goodies OAuth Environment
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-3">
                  <Button
                    variant={settings.goodies_environment === "devel" ? "default" : "outline"}
                    size="sm"
                    onClick={() => handleGoodiesEnvSwitch("devel")}
                    disabled={saving}
                  >
                    Development
                  </Button>
                  <Button
                    variant={settings.goodies_environment === "production" ? "default" : "outline"}
                    size="sm"
                    onClick={() => handleGoodiesEnvSwitch("production")}
                    disabled={saving}
                  >
                    Production
                  </Button>
                  <Badge variant={settings.goodies_environment === "production" ? "destructive" : "secondary"}>
                    {settings.goodies_environment}
                  </Badge>
                </div>
              </CardContent>
            </Card>

            {/* Maintenance Mode */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Wrench className="h-4 w-4" />
                  Maintenance Mode
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Enable maintenance mode</p>
                    <p className="text-xs text-muted-foreground">Non-admin users will see a maintenance screen</p>
                  </div>
                  <Switch
                    checked={settings.maintenance_mode}
                    onCheckedChange={(v) => handleToggle("maintenance_mode", v)}
                    disabled={saving}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Announcements */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Megaphone className="h-4 w-4" />
                  Announcement Banner
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Show announcement</p>
                  <Switch
                    checked={settings.announcement_active}
                    onCheckedChange={(v) => handleToggle("announcement_active", v)}
                    disabled={saving}
                  />
                </div>
                <Textarea
                  value={announcementText}
                  onChange={(e) => setAnnouncementText(e.target.value)}
                  placeholder="Enter announcement text..."
                  className="min-h-[80px]"
                />
                <Button size="sm" onClick={handleSaveAnnouncement} disabled={saving}>
                  Save Announcement
                </Button>
              </CardContent>
            </Card>

            {/* Pro Pricing */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Crown className="h-4 w-4" />
                  Pro Membership Pricing
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground">Base Price (USD)</label>
                    <Input value={basePrice} onChange={(e) => setBasePrice(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Discounted Price (USD)</label>
                    <Input value={discountedPrice} onChange={(e) => setDiscountedPrice(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Yearly Price (USD)</label>
                    <Input value={yearlyPrice} onChange={(e) => setYearlyPrice(e.target.value)} />
                  </div>
                </div>
                <Button size="sm" onClick={handleSavePricing} disabled={saving}>
                  Save Pricing
                </Button>
              </CardContent>
            </Card>

            {/* Clear Queues */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Trash2 className="h-4 w-4" />
                  Queue Management
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Button variant="destructive" size="sm" onClick={handleClearQueues}>
                  <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                  Clear All Goodies Queues
                </Button>
                <p className="text-xs text-muted-foreground mt-2">
                  Removes all pending and in-progress queue items for all users.
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Metrics Tab */}
          <TabsContent value="metrics" className="space-y-4">
            {metricsLoading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-xs text-muted-foreground">Pro Sales</p>
                      <p className="text-2xl font-bold">{totalProSales}</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-xs text-muted-foreground">Pro Revenue</p>
                      <p className="text-2xl font-bold">${totalProRevenue.toFixed(2)}</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-xs text-muted-foreground">Platform Fees</p>
                      <p className="text-2xl font-bold">{totalPlatformFees.toFixed(4)} TON</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-xs text-muted-foreground">Escrow Offers</p>
                      <p className="text-2xl font-bold">{completedEscrow}/{totalEscrowOffers}</p>
                      <p className="text-xs text-muted-foreground">{escrowFees.toFixed(4)} TON fees</p>
                    </CardContent>
                  </Card>
                </div>

                {/* Pro Sales Detail */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Pro Sales History</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {metrics?.proRevenue && metrics.proRevenue.length > 0 ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Amount (USD)</TableHead>
                            <TableHead>Token</TableHead>
                            <TableHead>Amount (Token)</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {metrics.proRevenue.slice(0, 20).map((p, i) => (
                            <TableRow key={i}>
                              <TableCell className="text-xs">
                                {new Date(p.confirmed_at).toLocaleDateString()}
                              </TableCell>
                              <TableCell>${Number(p.amount_usd).toFixed(2)}</TableCell>
                              <TableCell>{p.payment_token}</TableCell>
                              <TableCell>{Number(p.amount_token).toFixed(4)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <p className="text-sm text-muted-foreground">No sales yet</p>
                    )}
                  </CardContent>
                </Card>

                <Button variant="outline" size="sm" onClick={fetchMetrics} disabled={metricsLoading}>
                  Refresh Metrics
                </Button>
              </>
            )}
          </TabsContent>

          {/* Users Tab */}
          <TabsContent value="users" className="space-y-4">
            <UsersTable users={metrics?.topUsers || []} />
          </TabsContent>

          {/* Contracts Tab */}
          <TabsContent value="contracts" className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Upload className="h-4 w-4" />
                  Factory Escrow Code Upgrade
                </CardTitle>
                <CardDescription>
                  Upgrade the escrow bytecode used by the factory. Requires factory owner wallet.
                  Propose → wait 24h → Execute.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Factory Address</p>
                  <code className="text-xs bg-muted px-2 py-1 rounded break-all">{FACTORY_ADDRESS}</code>
                </div>
                <div>
                  <label className="text-sm font-medium">Compiled Escrow Code (BOC hex)</label>
                  <Textarea
                    value={proposeBocHex}
                    onChange={(e) => setProposeBocHex(e.target.value)}
                    placeholder="Paste compiled escrow code BOC in hex (from Blueprint CLI: npx blueprint build)..."
                    className="min-h-[100px] font-mono text-xs mt-1"
                  />
                </div>
                <div className="flex gap-3">
                  <Button
                    size="sm"
                    disabled={upgradeLoading || !proposeBocHex.trim()}
                    onClick={async () => {
                      if (!isConnected) {
                        toast.error("Connect the factory owner wallet first");
                        connectWallet();
                        return;
                      }
                      setUpgradeLoading(true);
                      try {
                        const hexClean = proposeBocHex.trim().replace(/^0x/, "");
                        const bocBuf = Buffer.from(hexClean, "hex");
                        const codeCell = Cell.fromBoc(bocBuf)[0];
                        const OP_PROPOSE = 0x50524f50;
                        const payload = beginCell()
                          .storeUint(OP_PROPOSE, 32)
                          .storeRef(codeCell)
                          .endCell()
                          .toBoc()
                          .toString("base64");
                        const tx = {
                          validUntil: Math.floor(Date.now() / 1000) + 300,
                          messages: [{
                            address: toTonConnectContractAddress(FACTORY_ADDRESS),
                            amount: tonToNano("0.05"),
                            payload,
                          }],
                        };
                        const result = await sendRawTransaction(tx);
                        if (result) {
                          toast.success("OP_PROPOSE sent! Execute after 24 hours.");
                        } else {
                          toast.error("Transaction was not sent.");
                        }
                      } catch (err: any) {
                        console.error("Propose error:", err);
                        toast.error("Failed: " + (err.message || "Unknown error"));
                      } finally {
                        setUpgradeLoading(false);
                      }
                    }}
                  >
                    {upgradeLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                    Propose Upgrade
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={upgradeLoading}
                    onClick={async () => {
                      if (!isConnected) {
                        toast.error("Connect the factory owner wallet first");
                        connectWallet();
                        return;
                      }
                      setUpgradeLoading(true);
                      try {
                        const OP_EXECUTE = 0x45584543;
                        const payload = beginCell()
                          .storeUint(OP_EXECUTE, 32)
                          .endCell()
                          .toBoc()
                          .toString("base64");
                        const tx = {
                          validUntil: Math.floor(Date.now() / 1000) + 300,
                          messages: [{
                            address: toTonConnectContractAddress(FACTORY_ADDRESS),
                            amount: tonToNano("0.05"),
                            payload,
                          }],
                        };
                        const result = await sendRawTransaction(tx);
                        if (result) {
                          toast.success("OP_EXECUTE sent! Escrow code upgraded.");
                        } else {
                          toast.error("Transaction was not sent.");
                        }
                      } catch (err: any) {
                        console.error("Execute error:", err);
                        toast.error("Failed: " + (err.message || "Unknown error"));
                      } finally {
                        setUpgradeLoading(false);
                      }
                    }}
                  >
                    Execute Upgrade
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Only the factory owner can propose/execute. The 24h timelock protects against malicious upgrades.
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
