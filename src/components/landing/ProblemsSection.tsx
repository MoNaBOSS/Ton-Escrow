import { motion } from "framer-motion";
import { AlertTriangle, Shuffle, Eye, Clock, Shield } from "lucide-react";

const problems = [
  {
    icon: Shuffle,
    problem: "Wallets scattered everywhere?",
    solution:
      "Unify all your TON wallets — connected, tracked, and custodial — into a single dashboard with real-time balances.",
  },
  {
    icon: Eye,
    problem: "No visibility over your NFT portfolio?",
    solution:
      "Browse every NFT across every wallet in one place. Expand collections, preview metadata, and transfer instantly.",
  },
  {
    icon: Clock,
    problem: "Tedious one-by-one NFT transfers?",
    solution:
      "Batch-send up to 3 NFTs in a single transaction and setup queue of transactions. Select, confirm, done — no repetitive signing.",
  },
  {
    icon: Shield,
    problem: "Worried about P2P trade scams?",
    solution:
      "Our on-chain escrow locks NFTs and funds in a smart contract — the trade only settles when both sides deliver. No trust needed.",
  },
  {
    icon: AlertTriangle,
    problem: "Goodies accounts hard to manage?",
    solution:
      "Link multiple Telegram accounts, see custodial wallet balances, and control everything without switching apps.",
  },
];

export function ProblemsSection() {
  return (
    <section className="py-20 md:py-28">
      <div className="container">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-14"
        >
          <p className="text-sm font-medium text-primary uppercase tracking-widest mb-3">
            Sound familiar?
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-bold mb-4">
            Managing TON Assets Shouldn't Be This Hard
          </h2>
          <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
            Juggling wallets, hunting for NFTs, switching between apps — we built
            NexusFlow to eliminate every friction point.
          </p>
        </motion.div>

        <div className="grid md:grid-cols-2 gap-6 max-w-5xl mx-auto">
          {problems.map((item, i) => (
            <motion.div
              key={item.problem}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1 }}
              className={`glass-card-hover rounded-xl p-6 flex gap-5 ${i === problems.length - 1 && problems.length % 2 !== 0 ? "md:col-span-2 md:max-w-lg md:mx-auto" : ""}`}
            >
              <div className="w-11 h-11 rounded-lg bg-destructive/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                <item.icon className="h-5 w-5 text-destructive" />
              </div>
              <div>
                <p className="font-semibold text-base mb-1.5 text-foreground/90">
                  {item.problem}
                </p>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {item.solution}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
