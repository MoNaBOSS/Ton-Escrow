import { useRef, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { Layers, Shield, Zap, ArrowRight, Check, Sparkles, Handshake, Wallet } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { ProblemsSection } from "@/components/landing/ProblemsSection";
import { supabase } from "@/integrations/supabase/client";
import dashboardPreview from "@/assets/dashboard-preview.png";
const features = [{
  icon: Wallet,
  title: "Multi-Wallet Management",
  description: "Connect and manage multiple TON wallets in one unified dashboard. Track all your assets effortlessly."
}, {
  icon: Layers,
  title: "NFT Portfolio",
  description: "View, organize, and transfer NFTs across wallets. Batch send multiple NFTs in one transaction."
}, {
  icon: Handshake,
  title: "On-Chain Escrow",
  description: "Trade NFTs peer-to-peer with trustless smart-contract escrow. Assets are locked until both parties deliver."
}, {
  icon: Shield,
  title: "Secure & Private",
  description: "Your keys stay with you. We only read public blockchain data to display your assets."
}, {
  icon: Zap,
  title: "Telegram Integration",
  description: "Link multiple Telegram accounts for Goodies integration. Manage custodial wallets seamlessly."
}];
export default function Landing() {
  const heroRef = useRef<HTMLDivElement>(null);
  const [proBasePrice, setProBasePrice] = useState(12.99);
  const [proDiscountedPrice, setProDiscountedPrice] = useState(9.99);
  const [proYearlyPrice, setProYearlyPrice] = useState(107.89);

  useEffect(() => {
    supabase
      .from("admin_settings")
      .select("pro_base_price_usd, pro_discounted_price_usd, pro_yearly_price_usd")
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setProBasePrice(data.pro_base_price_usd);
          setProDiscountedPrice(data.pro_discounted_price_usd);
          setProYearlyPrice(data.pro_yearly_price_usd);
        }
      });
  }, []);

  const proMonthlyDisplay = `$${proDiscountedPrice.toFixed(2)}`;
  const proOriginalDisplay = proBasePrice !== proDiscountedPrice ? `$${proBasePrice.toFixed(2)}` : undefined;

  const pricingTiers = [{
    name: "Free",
    price: "$0",
    description: "Perfect for getting started",
    features: ["Connect 1 wallet", "Track 1 wallet", "View all assets & NFTs", "Single NFT transfers", "1 Telegram account", "Standard service fees"],
    cta: "Get Started",
    highlighted: false
  }, {
    name: "Pro",
    originalPrice: proOriginalDisplay,
    price: proMonthlyDisplay,
    period: "/month",
    description: "For serious collectors",
    features: ["Unlimited wallet connections", "Unlimited tracked wallets", "Batch NFT transfers", "Unlimited Telegram accounts", "Batch Goodies actions queue", "NFT portfolio value calculation", "Pass-key security protection", "Reduced service fees", "Advanced analytics"],
    cta: "Upgrade to Pro",
    highlighted: true
  }];

  return <div className="min-h-screen">
      <Header />

      {/* Hero Section */}
      <section ref={heroRef} className="relative py-20 md:py-32 overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl" />
          <div className="absolute bottom-1/4 right-1/4 w-80 h-80 bg-accent/10 rounded-full blur-3xl" />
        </div>

        <div className="container relative">
          <motion.div initial={{
          opacity: 0,
          y: 20
        }} animate={{
          opacity: 1,
          y: 0
        }} transition={{
          duration: 0.6
        }} className="max-w-4xl mx-auto text-center">
            <motion.div initial={{
            scale: 0.9,
            opacity: 0
          }} animate={{
            scale: 1,
            opacity: 1
          }} transition={{
            delay: 0.1
          }} className="inline-flex items-center space-x-2 px-4 py-2 rounded-full bg-primary/10 border border-primary/20 mb-8">
              <Sparkles className="h-4 w-4 text-primary" />
              <span className="text-sm text-primary font-medium">
                Now supporting TON blockchain
              </span>
            </motion.div>

            <h1 className="font-display text-4xl md:text-6xl lg:text-7xl font-bold tracking-tight mb-6">
              Unify Your{" "}
              <span className="gradient-text">Crypto Assets</span>
              <br />
              Across Wallets
            </h1>

            <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto mb-10">
              Connect multiple TON wallets, organize your NFT collection, and
              manage assets seamlessly. The ultimate dashboard for TON ecosystem
              power users.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Button asChild size="lg" className="glow-effect text-lg px-8 h-14">
                <Link to="/auth?mode=signup">
                  Get Started
                  <ArrowRight className="ml-2 h-5 w-5" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="text-lg px-8 h-14">
                <Link to="/auth">Sign In</Link>
              </Button>
            </div>
          </motion.div>

          {/* Hero visual */}
          <motion.div initial={{
          opacity: 0,
          y: 40
        }} animate={{
          opacity: 1,
          y: 0
        }} transition={{
          delay: 0.3,
          duration: 0.8
        }} className="mt-16 md:mt-24 relative">
            <div className="glass-card rounded-2xl p-3 max-w-5xl mx-auto glow-effect">
              {/* Browser chrome bar */}
              <div className="flex items-center gap-2 px-3 py-2 mb-2 rounded-t-xl bg-muted/40 border-b border-border/40">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full bg-destructive/70" />
                  <span className="w-3 h-3 rounded-full bg-yellow-500/70" />
                  <span className="w-3 h-3 rounded-full bg-green-500/70" />
                </div>
                <div className="flex-1 mx-3">
                  <div className="mx-auto max-w-xs bg-background/60 rounded-md px-3 py-1 text-xs text-muted-foreground font-mono text-center border border-border/30">
                    nexusflowtech.pro/dashboard
                  </div>
                </div>
              </div>
          {/* Screenshot */}
              <div className="relative rounded-b-xl overflow-hidden">
                <img
                  src={dashboardPreview}
                  alt="NexusFlow Dashboard Preview"
                  className="w-full h-auto block rounded-b-xl"
                />
                <div className="absolute bottom-0 inset-x-0 h-48 bg-gradient-to-t from-background via-background/70 to-transparent pointer-events-none" />
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Problems Section */}
      <div id="problems" className="scroll-mt-[72px]">
        <ProblemsSection />
      </div>

      {/* Features Section */}
      <section id="features" className="py-20 md:py-32 scroll-mt-[72px]">
        <div className="container">
          <motion.div initial={{
          opacity: 0,
          y: 20
        }} whileInView={{
          opacity: 1,
          y: 0
        }} viewport={{
          once: true
        }} className="text-center mb-16">
            <h2 className="font-display text-3xl md:text-4xl font-bold mb-4">
              Everything You Need
            </h2>
            <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
              Powerful features to manage your entire TON portfolio from a single
              dashboard
            </p>
          </motion.div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {features.map((feature, i) => <motion.div key={feature.title} initial={{
            opacity: 0,
            y: 20
          }} whileInView={{
            opacity: 1,
            y: 0
          }} viewport={{
            once: true
          }} transition={{
            delay: i * 0.1
          }} className="glass-card-hover p-6 rounded-xl">
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center mb-4">
                  <feature.icon className="h-6 w-6 text-primary" />
                </div>
                <h3 className="font-display text-lg font-semibold mb-2">
                  {feature.title}
                </h3>
                <p className="text-muted-foreground text-sm">
                  {feature.description}
                </p>
              </motion.div>)}
          </div>
        </div>
      </section>

      {/* Pricing Section */}
      <section id="pricing" className="py-20 md:py-32 scroll-mt-[72px]">
        <div className="container">
          <motion.div initial={{
          opacity: 0,
          y: 20
        }} whileInView={{
          opacity: 1,
          y: 0
        }} viewport={{
          once: true
        }} className="text-center mb-16">
            <h2 className="font-display text-3xl md:text-4xl font-bold mb-4">
              Simple Pricing
            </h2>
            <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
              Start free and upgrade when you need more power
            </p>
          </motion.div>

          <div className="grid md:grid-cols-2 gap-8 max-w-4xl mx-auto">
            {pricingTiers.map((tier, i) => <motion.div key={tier.name} initial={{
            opacity: 0,
            y: 20
          }} whileInView={{
            opacity: 1,
            y: 0
          }} viewport={{
            once: true
          }} transition={{
            delay: i * 0.1
          }} className={`relative rounded-2xl p-8 ${tier.highlighted ? "glass-card gradient-border glow-effect" : "glass-card"}`}>
                {tier.highlighted && <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-primary text-primary-foreground text-sm font-medium">
                    Most Popular
                  </div>}
                <div className="text-center mb-6">
                  <h3 className="font-display text-2xl font-bold mb-2">
                    {tier.name}
                  </h3>
                  <div className="flex items-baseline justify-center gap-2">
                    {tier.originalPrice && (
                      <span className="text-xl text-muted-foreground line-through">{tier.originalPrice}</span>
                    )}
                    <span className="text-4xl font-bold">{tier.price}</span>
                    {tier.period && <span className="text-muted-foreground ml-1">
                        {tier.period}
                      </span>}
                  </div>
                  <p className="text-muted-foreground mt-2">{tier.description}</p>
                </div>
                <ul className="space-y-3 mb-8">
                  {tier.features.map(feature => <li key={feature} className="flex items-center space-x-3">
                      <Check className="h-5 w-5 text-primary flex-shrink-0" />
                      <span className="text-sm">{feature}</span>
                    </li>)}
                </ul>
                <Button asChild className="w-full" variant={tier.highlighted ? "default" : "outline"}>
                  <Link to="/auth?mode=signup">{tier.cta}</Link>
                </Button>
              </motion.div>)}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border/50 py-12">
        <div className="container">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center space-x-2">
              <div className="relative w-6 h-6">
                <div className="absolute inset-0 bg-gradient-to-br from-primary to-accent rounded-md rotate-45 transform" />
                <div className="absolute inset-0.5 bg-background rounded-sm rotate-45 transform" />
                <span className="absolute inset-0 flex items-center justify-center text-primary font-bold text-xs">
                  N
                </span>
              </div>
              <span className="font-display font-semibold gradient-text">
                NexusFlow
              </span>
            </div>
            <p className="text-muted-foreground text-sm">
              © 2026 NexusFlowTech. All rights reserved.
            </p>
          </div>
        </div>
      </footer>
    </div>;
}