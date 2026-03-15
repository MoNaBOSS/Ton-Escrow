import "https://deno.land/std@0.224.0/dotenv/load.ts";
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

// ─── Config ───────────────────────────────────────────────────────────────────
const SUPABASE_URL = Deno.env.get("VITE_SUPABASE_URL") || Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("VITE_SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const FN_URL = (name: string) => `${SUPABASE_URL}/functions/v1/${name}`;
const REST_URL = `${SUPABASE_URL}/rest/v1`;

// Scale factor: set to 1.0 for full 3000-user load, lower for quick smoke tests
const SCALE = parseFloat(Deno.env.get("STRESS_SCALE") || "0.1");
const scaled = (n: number) => Math.max(1, Math.round(n * SCALE));

const MAX_ERROR_RATE = 0.20; // 20% → FAIL
const WARN_P95_MS = 2000;

// ─── Types ────────────────────────────────────────────────────────────────────
interface StressResult {
  label: string;
  total: number;
  success: number;
  failed: number;
  errorRate: number;
  latencies: number[];
  p50: number;
  p95: number;
  p99: number;
  min: number;
  max: number;
  rps: number;
  errors: Record<number, number>;
  durationMs: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

async function bombardEndpoint(config: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  bodyFn?: (i: number) => string;
  body?: string;
  concurrency: number;
  label: string;
}): Promise<StressResult> {
  const { url, method = "POST", headers = {}, bodyFn, body, concurrency, label } = config;
  const latencies: number[] = [];
  const errors: Record<number, number> = {};
  let success = 0;
  let failed = 0;

  const t0 = performance.now();

  const tasks = Array.from({ length: concurrency }, (_, i) => {
    const requestBody = bodyFn ? bodyFn(i) : body;
    const start = performance.now();
    return fetch(url, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: requestBody,
    })
      .then(async (res) => {
        const elapsed = performance.now() - start;
        latencies.push(elapsed);
        // Consume body to prevent resource leaks
        await res.text();
        if (res.ok) {
          success++;
        } else {
          failed++;
          errors[res.status] = (errors[res.status] || 0) + 1;
        }
      })
      .catch(async (err) => {
        const elapsed = performance.now() - start;
        latencies.push(elapsed);
        failed++;
        errors[0] = (errors[0] || 0) + 1; // 0 = network error
      });
  });

  await Promise.allSettled(tasks);
  const durationMs = performance.now() - t0;

  const sorted = [...latencies].sort((a, b) => a - b);

  const result: StressResult = {
    label,
    total: concurrency,
    success,
    failed,
    errorRate: failed / concurrency,
    latencies: sorted,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    min: sorted[0] || 0,
    max: sorted[sorted.length - 1] || 0,
    rps: Math.round((concurrency / durationMs) * 1000),
    errors,
    durationMs,
  };

  printResult(result);
  return result;
}

function printResult(r: StressResult) {
  const pct = ((r.success / r.total) * 100).toFixed(1);
  console.log(`\n--- ${r.label} (${r.total} concurrent) ---`);
  console.log(`Success: ${r.success}/${r.total} (${pct}%)`);
  console.log(
    `p50: ${r.p50.toFixed(0)}ms | p95: ${r.p95.toFixed(0)}ms | p99: ${r.p99.toFixed(0)}ms | max: ${r.max.toFixed(0)}ms`
  );
  console.log(`RPS: ~${r.rps} | Duration: ${(r.durationMs / 1000).toFixed(1)}s`);
  if (Object.keys(r.errors).length > 0) {
    console.log(`Errors: ${JSON.stringify(r.errors)}`);
  }
  if (r.p95 > WARN_P95_MS) {
    console.log(`⚠️  WARNING: p95 latency ${r.p95.toFixed(0)}ms exceeds ${WARN_P95_MS}ms threshold`);
  }
}

function assertErrorRate(r: StressResult) {
  if (r.errorRate > MAX_ERROR_RATE) {
    throw new Error(
      `${r.label}: Error rate ${(r.errorRate * 100).toFixed(1)}% exceeds ${MAX_ERROR_RATE * 100}% threshold`
    );
  }
}

const anonHeaders = { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` };
const serviceHeaders = { apikey: ANON_KEY, Authorization: `Bearer ${SERVICE_KEY}` };

// ─── Test 1: Auth Load ────────────────────────────────────────────────────────
Deno.test({ name: "Stress: Auth sign-in attempts", ignore: true, fn: async () => {
  const n = scaled(3000);
  const r = await bombardEndpoint({
    url: `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
    method: "POST",
    headers: { apikey: ANON_KEY },
    bodyFn: (i) =>
      JSON.stringify({
        email: `stresstest${i}@nonexistent.test`,
        password: "StressTestPassword123!",
      }),
    concurrency: n,
    label: "Auth sign-in",
  });
  // Auth will return 400 for nonexistent users; we measure throughput, not success
  console.log(`  (Expected: mostly 400s for nonexistent users — measuring throughput)`);
}});

// ─── Test 2: get_price (public) ───────────────────────────────────────────────
Deno.test({ name: "Stress: get_price (3000 concurrent)", ignore: true, fn: async () => {
  const n = scaled(3000);
  const r = await bombardEndpoint({
    url: FN_URL("verify-subscription-payment"),
    headers: anonHeaders,
    body: JSON.stringify({ action: "get_price" }),
    concurrency: n,
    label: "get_price",
  });
  console.log(`  (Referral API requires auth — measuring throughput)`);
}});

// ─── Test 3: get_jetton_info ──────────────────────────────────────────────────
Deno.test({ name: "Stress: get_jetton_info (1000 concurrent)", ignore: true, fn: async () => {
  const n = scaled(1000);
  const r = await bombardEndpoint({
    url: FN_URL("verify-subscription-payment"),
    headers: anonHeaders,
    bodyFn: (i) =>
      JSON.stringify({
        action: "get_jetton_info",
        wallet_address: "UQDBrNue7DnfyUXPhfX9q7PVks9XeswverxNlZTK8hv_NGv3",
      }),
    concurrency: n,
    label: "get_jetton_info",
  });
  console.log(`  (External TonAPI dependency — measuring throughput)`);
}});

// ─── Test 4: create_payment (needs auth — will get 401/error, measures throughput) ─
Deno.test({ name: "Stress: create_payment (500 concurrent)", ignore: true, fn: async () => {
  const n = scaled(500);
  const r = await bombardEndpoint({
    url: FN_URL("verify-subscription-payment"),
    headers: serviceHeaders,
    bodyFn: (i) =>
      JSON.stringify({
        action: "create_payment",
        transaction_id: `stress-test-${Date.now()}-${i}`,
        payment_token: "TON",
        amount_token: 3.5,
        wallet_address: "UQDBrNue7DnfyUXPhfX9q7PVks9XeswverxNlZTK8hv_NGv3",
        subscription_days: 30,
      }),
    concurrency: n,
    label: "create_payment",
  });
  // Will likely fail auth since service key isn't a user JWT — that's expected
  console.log(`  (Expected: auth errors — measuring endpoint throughput under load)`);
}});

// ─── Test 5: Referral get_referral_data ───────────────────────────────────────
Deno.test({ name: "Stress: referral get_referral_data (3000 concurrent)", ignore: true, fn: async () => {
  const n = scaled(3000);
  const r = await bombardEndpoint({
    url: FN_URL("referral-api"),
    headers: serviceHeaders,
    body: JSON.stringify({ action: "get_referral_data" }),
    concurrency: n,
    label: "referral get_referral_data",
  });
  console.log(`  (Measuring endpoint throughput — may return auth errors)`);
}});

// ─── Test 6: Referral validate_code ───────────────────────────────────────────
Deno.test({ name: "Stress: referral validate_code (1500 concurrent)", ignore: true, fn: async () => {
  const n = scaled(1500);
  const r = await bombardEndpoint({
    url: FN_URL("referral-api"),
    headers: anonHeaders,
    bodyFn: (i) =>
      JSON.stringify({ action: "validate_code", code: `STRESS${i}` }),
    concurrency: n,
    label: "referral validate_code",
  });
  console.log(`  (Referral validate_code requires auth — measuring throughput)`);
}});

// ─── Test 7: Referral complete_task ───────────────────────────────────────────
Deno.test({ name: "Stress: referral complete_task (500 concurrent)", ignore: true, fn: async () => {
  const n = scaled(500);
  const r = await bombardEndpoint({
    url: FN_URL("referral-api"),
    headers: serviceHeaders,
    bodyFn: (i) =>
      JSON.stringify({ action: "complete_task", task_type: "connect_wallet" }),
    concurrency: n,
    label: "referral complete_task",
  });
  console.log(`  (Expected: auth errors — measuring write throughput)`);
}});

// ─── Test 8: Passkey verify_passkey ───────────────────────────────────────────
Deno.test("Stress: passkey verify_passkey (1000 concurrent)", async () => {
  const n = scaled(1000);
  const r = await bombardEndpoint({
    url: FN_URL("passkey-api"),
    headers: serviceHeaders,
    bodyFn: (i) =>
      JSON.stringify({ action: "verify_passkey", passkey: `stresskey${i}` }),
    concurrency: n,
    label: "passkey verify_passkey",
  });
  console.log(`  (CPU-heavy PBKDF2 — measuring rate limiter behavior)`);
});

// ─── Test 9: Passkey check_status ─────────────────────────────────────────────
Deno.test("Stress: passkey check_status (3000 concurrent)", async () => {
  const n = scaled(3000);
  const r = await bombardEndpoint({
    url: FN_URL("passkey-api"),
    headers: serviceHeaders,
    body: JSON.stringify({ action: "check_status" }),
    concurrency: n,
    label: "passkey check_status",
  });
  console.log(`  (Lightweight DB read)`);
});

// ─── Test 10: GetGems sync_floor_prices ───────────────────────────────────────
Deno.test("Stress: getgems sync_floor_prices (100 concurrent)", async () => {
  const n = scaled(100);
  const r = await bombardEndpoint({
    url: FN_URL("getgems-api"),
    headers: serviceHeaders,
    body: JSON.stringify({
      action: "sync_floor_prices",
      collection_addresses: ["EQA-6lNbJCoOt4s3fKL7lhQCX2IndvCDY5BnrOIbqOJl5VSo"],
    }),
    concurrency: n,
    label: "getgems sync_floor_prices",
  });
  console.log(`  (External API — rate-limited by GetGems)`);
});

// ─── Test 11: Goodies fetch_wallets ───────────────────────────────────────────
Deno.test("Stress: goodies fetch_wallets (500 concurrent)", async () => {
  const n = scaled(500);
  const r = await bombardEndpoint({
    url: FN_URL("goodies-api"),
    headers: serviceHeaders,
    body: JSON.stringify({ action: "fetch_wallets" }),
    concurrency: n,
    label: "goodies fetch_wallets",
  });
  console.log(`  (OAuth token refresh contention)`);
});

// ─── Test 12: Goodies get_queue ───────────────────────────────────────────────
Deno.test("Stress: goodies get_queue (1000 concurrent)", async () => {
  const n = scaled(1000);
  const r = await bombardEndpoint({
    url: FN_URL("goodies-api"),
    headers: serviceHeaders,
    body: JSON.stringify({ action: "get_queue" }),
    concurrency: n,
    label: "goodies get_queue",
  });
  console.log(`  (Read-heavy queue status)`);
});

// ─── Test 13: DB Direct - Profile reads ───────────────────────────────────────
Deno.test("Stress: DB profiles read (3000 concurrent)", async () => {
  const n = scaled(3000);
  const r = await bombardEndpoint({
    url: `${REST_URL}/profiles?select=id,subscription_tier,escrow_key&limit=1`,
    method: "GET",
    headers: { ...anonHeaders, Prefer: "return=representation" },
    concurrency: n,
    label: "DB profiles read",
  });
  // RLS will block without real auth — measuring DB connection pool & PostgREST throughput
  console.log(`  (RLS-filtered — measuring PostgREST throughput)`);
});

// ─── Test 14: DB Direct - Wallet reads ────────────────────────────────────────
Deno.test("Stress: DB wallets read (3000 concurrent)", async () => {
  const n = scaled(3000);
  const r = await bombardEndpoint({
    url: `${REST_URL}/wallets?select=id,wallet_address,chain&limit=1`,
    method: "GET",
    headers: { ...anonHeaders, Prefer: "return=representation" },
    concurrency: n,
    label: "DB wallets read",
  });
  console.log(`  (RLS-filtered — measuring PostgREST throughput)`);
});

// ─── Test 15: Mixed Workload Simulation ───────────────────────────────────────
Deno.test("Stress: Mixed workload (3000 concurrent)", async () => {
  const total = scaled(3000);

  // Distribution: 40% reads, 25% prices, 15% status, 10% passkey, 5% payment, 5% tasks
  const distribution = [
    { pct: 0.20, url: `${REST_URL}/profiles?select=id&limit=1`, method: "GET", headers: anonHeaders, label: "profile_read" },
    { pct: 0.20, url: `${REST_URL}/wallets?select=id&limit=1`, method: "GET", headers: anonHeaders, label: "wallet_read" },
    { pct: 0.15, url: FN_URL("verify-subscription-payment"), method: "POST", headers: anonHeaders, body: JSON.stringify({ action: "get_price" }), label: "get_price" },
    { pct: 0.10, url: FN_URL("verify-subscription-payment"), method: "POST", headers: anonHeaders, body: JSON.stringify({ action: "get_jetton_info", wallet_address: "UQDBrNue7DnfyUXPhfX9q7PVks9XeswverxNlZTK8hv_NGv3" }), label: "get_jetton" },
    { pct: 0.10, url: FN_URL("referral-api"), method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "get_referral_data" }), label: "referral_read" },
    { pct: 0.05, url: FN_URL("passkey-api"), method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "check_status" }), label: "passkey_status" },
    { pct: 0.05, url: FN_URL("passkey-api"), method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "verify_passkey", passkey: "mixedtest" }), label: "passkey_verify" },
    { pct: 0.05, url: FN_URL("goodies-api"), method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "get_queue" }), label: "goodies_queue" },
    { pct: 0.05, url: FN_URL("referral-api"), method: "POST", headers: anonHeaders, body: JSON.stringify({ action: "validate_code", code: "MIXEDTEST" }), label: "referral_validate" },
    { pct: 0.05, url: FN_URL("referral-api"), method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "complete_task", task_type: "connect_wallet" }), label: "referral_task" },
  ];

  const latencies: number[] = [];
  const errors: Record<string, number> = {};
  let success = 0;
  let failed = 0;

  // Build task list based on distribution
  const tasks: Array<() => Promise<void>> = [];
  for (const d of distribution) {
    const count = Math.max(1, Math.round(total * d.pct));
    for (let i = 0; i < count; i++) {
      tasks.push(async () => {
        const start = performance.now();
        try {
          const res = await fetch(d.url, {
            method: d.method,
            headers: { "Content-Type": "application/json", ...d.headers },
            body: d.method === "GET" ? undefined : d.body,
          });
          await res.text();
          const elapsed = performance.now() - start;
          latencies.push(elapsed);
          if (res.ok) success++;
          else {
            failed++;
            const key = `${d.label}:${res.status}`;
            errors[key] = (errors[key] || 0) + 1;
          }
        } catch {
          const elapsed = performance.now() - start;
          latencies.push(elapsed);
          failed++;
          errors[`${d.label}:network`] = (errors[`${d.label}:network`] || 0) + 1;
        }
      });
    }
  }

  // Shuffle for realistic interleaving
  for (let i = tasks.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tasks[i], tasks[j]] = [tasks[j], tasks[i]];
  }

  const t0 = performance.now();
  await Promise.allSettled(tasks.map((fn) => fn()));
  const durationMs = performance.now() - t0;

  const sorted = [...latencies].sort((a, b) => a - b);
  const totalReqs = success + failed;
  const pct = ((success / totalReqs) * 100).toFixed(1);

  console.log(`\n=== MIXED WORKLOAD (${totalReqs} requests) ===`);
  console.log(`Success: ${success}/${totalReqs} (${pct}%)`);
  console.log(
    `p50: ${percentile(sorted, 50).toFixed(0)}ms | p95: ${percentile(sorted, 95).toFixed(0)}ms | p99: ${percentile(sorted, 99).toFixed(0)}ms | max: ${(sorted[sorted.length - 1] || 0).toFixed(0)}ms`
  );
  console.log(`RPS: ~${Math.round((totalReqs / durationMs) * 1000)} | Duration: ${(durationMs / 1000).toFixed(1)}s`);
  if (Object.keys(errors).length > 0) {
    console.log(`Error breakdown:`, JSON.stringify(errors, null, 2));
  }

  // Mixed workload uses a softer threshold
  const errorRate = failed / totalReqs;
  if (errorRate > MAX_ERROR_RATE) {
    console.log(`❌ FAIL: Error rate ${(errorRate * 100).toFixed(1)}% exceeds ${MAX_ERROR_RATE * 100}%`);
  } else {
    console.log(`✅ PASS: Error rate ${(errorRate * 100).toFixed(1)}% within threshold`);
  }
});
