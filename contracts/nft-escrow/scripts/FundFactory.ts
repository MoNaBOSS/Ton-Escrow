import 'dotenv/config';
import { toNano, Address } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { getFactoryAddress } from './factoryAddress';

/**
 * FundFactory — sends TON to the factory contract.
 *
 * Uses the same Proxy technique as InitFactory when the contract is uninit,
 * because Address instances are frozen and cannot be monkey-patched.
 */

/**
 * Proxy that forces non-bounceable toString() on a frozen Address.
 * See InitFactory.ts for full explanation of why this is needed.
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
    const isTestnet = process.argv.includes('--testnet');
    const factoryAddress = getFactoryAddress();

    const bounceable = factoryAddress.toString({ urlSafe: true, bounceable: true, testOnly: isTestnet });
    const nonBounceable = factoryAddress.toString({ urlSafe: true, bounceable: false, testOnly: isTestnet });

    console.log('Funding factory:', bounceable);
    console.log('  (non-bounceable):', nonBounceable);

    // Check current state to decide bounce semantics
    let isActive = false;
    try {
        const state = await provider.provider(factoryAddress).getState();
        isActive = state.state.type === 'active';
        console.log('  Current state:', state.state.type, '| balance:', (Number(state.balance) / 1e9).toFixed(4), 'TON');
    } catch {
        console.log('  Could not fetch current state (likely uninit)');
    }

    // For uninit contracts: use Proxy to force non-bounceable address.
    // For active contracts: use the original address (bounceable → bounce=true).
    const sendAddress = isActive ? factoryAddress : nonBounceableProxy(factoryAddress, isTestnet);

    if (!isActive) {
        console.log('  ⚠️  Contract is NOT active — using non-bounceable Proxy');
        console.log('  Proxy toString() =', sendAddress.toString());
    } else {
        console.log('  ✅ Contract is active — using bounceable destination');
    }

    await provider.sender().send({
        to: sendAddress,
        value: toNano('1'),
        // bounce flag is ignored by Blueprint's sender — address format controls it
    });

    console.log('Transaction sent! Polling for balance...');

    // Poll for balance
    for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 3000));
        try {
            const state = await provider.provider(factoryAddress).getState();
            const bal = (Number(state.balance) / 1e9).toFixed(4);
            console.log(`  [${(i + 1) * 3}s] state: ${state.state.type}, balance: ${bal} TON`);
            if (Number(state.balance) > 0) {
                console.log('✅ Funded!');
                return;
            }
        } catch {}
    }
    console.warn('⚠️  Could not confirm funding. Check explorer.');
}
