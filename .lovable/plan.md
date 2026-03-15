

## Investigation Summary

### Root Cause: `get_escrow_address` getter crashes with `exit_code:11`

The edge function logs show the same error on every call:
```
TonAPI get_escrow_address failed: HTTP 200 :: {"success":false,"exit_code":11,"stack":[{"type":"num","num":"0x1931f"}]}
```

This means the factory contract's getter is crashing when TonAPI runs it. Combined with Tonkeeper showing "Call contract failed", the create-offer flow is completely broken.

**Likely cause**: The `FACTORY_ADDRESS` secret (and/or `VITE_FACTORY_ADDRESS`) points to a factory that either has incompatible storage, is frozen, or was superseded by a new deployment. The hardcoded fallback `EQAJQPtx7oKeOMl9jjpZhu4E6lGu6fGOSRKWfH4Rq7nVsdxt` is used if env vars are missing/empty.

Additionally, the edge function passes `FACTORY_ADDRESS` directly into the TonAPI URL path without normalizing it to URL-safe bounceable format, which could cause 404s or wrong contract lookups.

### Other Issues Found

1. **Edge function TonAPI URL** (line 66): Uses `FACTORY_ADDRESS` raw in URL path -- needs conversion to URL-safe bounceable format
2. **Dual payload paths**: Edge function returns `message_body_boc` AND `message_body_boc_alt` -- frontend retries with alt if primary fails -- this is a band-aid, not a fix
3. **Comment at top of escrowMessages.ts** references yet ANOTHER address (`EQAStNQjjeiieUUUcxbhniRilki4vB0FBmuYi-wFOYWN-IUl`)
4. **No logging** of factory address, deploy amount, or payload details before send
5. **No self-checking** -- frontend treats TonConnect "sent" as success even if contract bounced

---

## Implementation Plan

### Task A: Fix edge function TonAPI factory address format

In `supabase/functions/escrow-sign/index.ts`:
- Import `Address` from `@ton/core` (already imported)
- Normalize `FACTORY_ADDRESS` to URL-safe bounceable format before using in TonAPI URL
- Add explicit logging: `console.log("[escrow-sign] FACTORY_ADDRESS:", FACTORY_ADDRESS, "normalized:", normalized)`
- Fail immediately with clear error if FACTORY_ADDRESS is empty or unparseable

```typescript
// Line 12: after reading env
const rawFactoryAddr = Deno.env.get("FACTORY_ADDRESS") ?? "";
if (!rawFactoryAddr) throw new Error("FACTORY_ADDRESS env var not set");
const FACTORY_ADDRESS = Address.parse(rawFactoryAddr).toString({ urlSafe: true, bounceable: true, testOnly: false });
console.log("[escrow-sign] FACTORY_ADDRESS:", rawFactoryAddr, "->", FACTORY_ADDRESS);
```

### Task B: Clean up frontend FACTORY_ADDRESS source

In `src/lib/ton/escrowMessages.ts`:
- Remove stale comment referencing old address `EQAStNQjjeiieUUUcxbhniRilki4vB0FBmuYi-wFOYWN-IUl`
- Keep the env-with-fallback pattern but log a warning if falling back
- Add a runtime validation that the address parses correctly

### Task C: Remove dual-payload retry logic

The edge function builds TWO payload layouts (sig-first and sig-last) and the frontend silently retries with the alternate. This masks the real problem.

In `supabase/functions/escrow-sign/index.ts`:
- Remove `messageBodySigLast` and `message_body_boc_alt` from response
- Keep ONLY `messageBodySigFirst` (matches `Factory.sendDeployEscrow` wrapper and factory.fc parse order: `op, salt, signature(512), price(coins), expiration(64), tier(8), pubkey(256)`)

In `src/pages/Escrow.tsx`:
- Remove the `payloadAlt` retry block (~lines 1091-1101)
- If transaction fails, show error immediately instead of silently retrying

### Task D: Add logging throughout create-offer path

In `src/pages/Escrow.tsx` `handleCreateOffer`:
- Log factory address before sending: `console.log("[create-offer] factory:", FACTORY_ADDRESS)`
- Log deploy amount: `console.log("[create-offer] amount:", deployTon, "TON")`
- Log payload length: `console.log("[create-offer] payload length:", payloadPrimary.length)`
- Log expected escrow address: `console.log("[create-offer] escrow_address:", signData.escrow_address)`

In `supabase/functions/escrow-sign/index.ts` `handleSignDeploy`:
- Log factory address used
- Log payload size and refs count
- Bump version string to distinguish from old deploys

### Task E: Add post-send self-check for create-offer

In `src/pages/Escrow.tsx`, after the transaction is sent and address derived:
- Poll the escrow contract via `checkEscrowContractHealth` for up to 30 seconds (6 attempts x 5s)
- If contract never becomes active, show error with Tonviewer link
- Only create the DB offer record if the contract is confirmed active or address was derived successfully
- This prevents "successful" offers that are actually bounced

### Task F: Verify FACTORY_ADDRESS secret value

The `FACTORY_ADDRESS` secret exists but may contain the wrong value. The user needs to verify it matches their currently deployed factory. The plan should surface the current fallback address and ask the user to confirm or update the secret.

---

### Technical Details

**Factory payload format** (verified from `factory.fc` lines 78-85):
```
op:uint32 = 0x22222222
salt:uint64
signature:bits512
price:coins
expiration:uint64
tier:uint8
backend_pubkey:uint256
```
This matches `messageBodySigFirst` in the edge function and `Factory.sendDeployEscrow` in the wrapper.

**Edge function TonAPI URL issue**: Line 66 uses `FACTORY_ADDRESS` directly. TonAPI account identifiers accept multiple formats, but the most reliable is URL-safe bounceable (`EQ...`). If the secret contains a raw `0:` address or a `kQ` testnet address, the getter may not resolve correctly.

**Files to modify**:
- `supabase/functions/escrow-sign/index.ts` -- normalize address, remove dual payload, add logging, bump version
- `src/lib/ton/escrowMessages.ts` -- clean stale comment, add validation logging
- `src/pages/Escrow.tsx` -- remove alt-payload retry, add pre-send logging, add post-send health check

