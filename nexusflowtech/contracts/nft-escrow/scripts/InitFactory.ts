import 'dotenv/config';
import { toNano, beginCell, contractAddress, Cell, Address } from '@ton/core';
import { compile, NetworkProvider } from '@ton/blueprint';
import * as nacl from 'tweetnacl';

/**
 * InitFactory — deploys a brand-new Factory contract.
 *
 * ROOT CAUSE OF PRIOR FAILURE:
 * `@ton/core` Address instances are frozen via `Object.freeze(this)` in the
 * constructor. Any attempt to monkey-patch `address.toString = ...` SILENTLY
 * FAILS — the frozen object rejects the property assignment.
 * Blueprint's TonConnectProvider then calls `address.toString()` with no
 * arguments, which defaults to bounceable (EQ…). Tonkeeper honours the
 * address format: bounceable → bounce=true. A deploy message to an uninit
 * address with bounce=true bounces back and the contract is never created.
 *
 * FIX: Use a `Proxy` around the Address object. Proxy traps intercept
 * property access *before* the frozen check, so we can override `toString`
 * without mutating the frozen Address. This makes Blueprint serialise the
 * non-bounceable form (UQ… / 0Q…) for the deploy message only.
 */

/**
 * Creates a Proxy around a frozen Address that forces `toString()` to
 * return a non-bounceable, URL-safe friendly address.
 *
 * This works because:
 * 1. Proxy `get` traps fire before own-property lookup on the target.
 * 2. `Address.toString` is an arrow-function own-property, but the Proxy
 *    intercepts the access and returns our replacement instead.
 * 3. The Proxy passes `instanceof Address` checks because the default
 *    `[[GetPrototypeOf]]` trap delegates to the target's prototype.
 */
function nonBounceableProxy(address: Address, testOnly: boolean): Address {
    return new Proxy(address, {
        get(target, prop, receiver) {
            if (prop === 'toString') {
                return (args?: Record<string, unknown>) =>
                    target.toString({
                        urlSafe: true,
                        bounceable: false,
                        testOnly,
                        ...(args ?? {}),
                    });
            }
            return Reflect.get(target, prop, receiver);
        },
    }) as Address;
}

export async function run(provider: NetworkProvider) {
    const sender = provider.sender();
    if (!sender.address) throw new Error("Wallet not connected");

    const isTestnet = process.argv.includes('--testnet');
    const forceMode = process.argv.includes('--force');

    // ─── Detect sender type ───
    const senderType = process.argv.includes('--mnemonic') ? 'mnemonic' : 'tonconnect';

    console.log("1. Compiling contracts...");
    const escrowCode = await compile('Escrow');
    const factoryCode = await compile('Factory');

    console.log("2. Deriving platform keypair...");
    const privateKeyHex = process.env.ESCROW_SIGNING_PRIVATE_KEY;
    if (!privateKeyHex) throw new Error("ESCROW_SIGNING_PRIVATE_KEY not set in .env");

    const seed = Buffer.from(privateKeyHex, "hex").subarray(0, 32);
    const keyPair = nacl.sign.keyPair.fromSeed(seed);
    const platformPubkey = BigInt('0x' + Buffer.from(keyPair.publicKey).toString('hex'));
    console.log("   pubkey hex:", Buffer.from(keyPair.publicKey).toString('hex'));

    console.log("3. Building initial data cells...");

    const escrowCodeHash = BigInt('0x' + escrowCode.hash().toString('hex'));
    const emptyCell = beginCell().endCell();

    const data2 = beginCell()
        .storeUint(escrowCodeHash, 256)
        .storeBit(false)
        .storeRef(emptyCell)
        .storeUint(0, 256)
        .storeUint(0, 64)
        .endCell();

    // Must match factory.fc load_data() order: owner, treasury, backend_pubkey
    const initialData = beginCell()
        .storeAddress(sender.address)       // owner
        .storeAddress(sender.address)       // treasury
        .storeUint(platformPubkey, 256)     // backend_pubkey
        .storeRef(escrowCode)               // escrow_code
        .storeRef(data2)                    // data2
        .endCell();

    console.log("   main cell bits:", initialData.bits.length, "refs:", initialData.refs.length);
    console.log("   data2 cell bits:", data2.bits.length, "refs:", data2.refs.length);

    const stateInit = { code: factoryCode, data: initialData };
    const newAddress = contractAddress(0, stateInit);

    // Address forms
    const rawAddr = newAddress.toRawString();
    const bounceable = newAddress.toString({ urlSafe: true, bounceable: true, testOnly: isTestnet });
    const nonBounceable = newAddress.toString({ urlSafe: true, bounceable: false, testOnly: isTestnet });

    console.log("\n======================================================");
    console.log("🔥 DERIVED FACTORY ADDRESS");
    console.log("   raw:            ", rawAddr);
    console.log("   bounceable:     ", bounceable);
    console.log("   non-bounceable: ", nonBounceable);
    console.log("   stateInit:       YES (deploy message)");
    console.log("   sender mode:    ", senderType);
    console.log("   Address frozen: ", Object.isFrozen(newAddress) ? "YES (using Proxy)" : "no");
    console.log("======================================================\n");

    // Safety check against env
    const envAddr = process.env.FACTORY_ADDRESS;
    if (envAddr) {
        try {
            const envRaw = Address.parse(envAddr).toRawString();
            if (envRaw !== rawAddr) {
                console.error("⚠️  MISMATCH! Derived address does not match FACTORY_ADDRESS env:");
                console.error("   Derived raw:", rawAddr);
                console.error("   Env raw:    ", envRaw);
                if (!forceMode) {
                    throw new Error("Address mismatch. Use --force to deploy anyway.");
                }
                console.warn("   --force passed, deploying anyway...");
            } else {
                console.log("✅ Derived address matches FACTORY_ADDRESS env");
            }
        } catch (e: any) {
            if (e.message?.includes('mismatch')) throw e;
            console.warn("⚠️  Could not parse FACTORY_ADDRESS from env:", envAddr);
        }
    } else {
        console.warn("⚠️  FACTORY_ADDRESS not set. After deploy, set it to:", bounceable);
    }

    // ─── DEPLOY: use Proxy to force non-bounceable address ───
    // Blueprint's TonConnectProvider calls `address.toString()` (no args)
    // which defaults to bounceable. Address instances are frozen, so
    // monkey-patching toString silently fails. The Proxy intercepts the
    // property access and returns non-bounceable instead.
    console.log("4. Sending deploy transaction...");
    console.log("   value: 0.5 TON");
    console.log("   destination (as sent to wallet):", nonBounceable);

    // Verify the Proxy works before sending
    const deployAddress = nonBounceableProxy(newAddress, isTestnet);
    const proxyResult = deployAddress.toString();
    console.log("   Proxy toString() result:", proxyResult);
    if (proxyResult !== nonBounceable) {
        throw new Error(
            `Proxy verification failed!\n` +
            `  Expected: ${nonBounceable}\n` +
            `  Got:      ${proxyResult}\n` +
            `  This means the non-bounceable address would NOT be sent to the wallet.`
        );
    }
    console.log("   ✅ Proxy verified: toString() returns non-bounceable");

    await sender.send({
        to: deployAddress,
        value: toNano("0.5"),
        init: stateInit,
        body: beginCell().endCell(),
        // bounce flag is ignored by Blueprint's sender (it warns and drops it)
        // The wallet derives bounce from the address format instead
    });

    console.log("✅ Transaction sent! Waiting for on-chain confirmation...\n");

    // ─── POLL for activation ───
    const maxWait = 90;
    const interval = 3;
    for (let elapsed = 0; elapsed < maxWait; elapsed += interval) {
        await new Promise(r => setTimeout(r, interval * 1000));
        try {
            const state = await provider.provider(newAddress).getState();
            const bal = (Number(state.balance) / 1e9).toFixed(4);
            const typ = state.state.type;

            if (typ === 'active') {
                console.log(`\n✅ Factory is ACTIVE on-chain after ${elapsed + interval}s!`);
                console.log("   Balance:", bal, "TON");
                console.log("   Explorer:", `https://testnet.tonviewer.com/${bounceable}`);
                console.log("\n======================================================");
                console.log("📋 ADD THESE TO YOUR .env FILE:");
                console.log("======================================================");
                console.log(`FACTORY_ADDRESS="${bounceable}"`);
                console.log(`VITE_FACTORY_ADDRESS="${bounceable}"`);
                console.log("======================================================\n");
                return;
            }

            // If balance appeared but not active yet, stateInit is being processed
            if (Number(state.balance) > 0 && (typ as string) !== 'active') {
                console.log(`   [${elapsed + interval}s] state: ${typ}, balance: ${bal} TON (processing...)`);
            } else {
                console.log(`   [${elapsed + interval}s] state: ${typ}, balance: ${bal} TON`);
            }
        } catch (e) {
            console.log(`   [${elapsed + interval}s] polling error:`, (e as Error).message);
        }
    }

    console.warn("\n⚠️  Factory did NOT become active within 90s.");
    console.warn("   Check explorer:", `https://testnet.tonviewer.com/${bounceable}`);
    console.warn("\n   If it appears later, add these to your .env:");
    console.warn(`   FACTORY_ADDRESS="${bounceable}"`);
    console.warn(`   VITE_FACTORY_ADDRESS="${bounceable}"`);
}
