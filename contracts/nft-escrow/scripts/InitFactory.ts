import 'dotenv/config';
import { toNano, beginCell, contractAddress, Address } from '@ton/core';
import { compile, NetworkProvider } from '@ton/blueprint';
import * as nacl from 'tweetnacl';

export async function run(provider: NetworkProvider) {
    const sender = provider.sender();
    if (!sender.address) throw new Error('Wallet not connected');

    const isTestnet = process.argv.includes('--testnet');
    const forceMode = process.argv.includes('--force');
    const senderType = process.argv.includes('--mnemonic') ? 'mnemonic' : 'tonconnect';

    console.log('1. Compiling contracts...');
    const escrowCode = await compile('Escrow');
    const factoryCode = await compile('Factory');

    console.log('2. Deriving backend signing pubkey...');
    const privateKeyHex = process.env.ESCROW_SIGNING_PRIVATE_KEY;
    if (!privateKeyHex) {
        throw new Error('ESCROW_SIGNING_PRIVATE_KEY not set in .env');
    }

    const seed = Buffer.from(privateKeyHex, 'hex').subarray(0, 32);
    const keyPair = nacl.sign.keyPair.fromSeed(seed);
    const backendPubkey = BigInt('0x' + Buffer.from(keyPair.publicKey).toString('hex'));
    console.log('   backend pubkey:', `0x${Buffer.from(keyPair.publicKey).toString('hex')}`);

    console.log('3. Building initial data cells...');
    console.log('   deploy sender:', sender.address.toString());
    console.log('   factory owner:', sender.address.toString());
    console.log('   treasury:     ', sender.address.toString());

    const escrowCodeHash = BigInt('0x' + escrowCode.hash().toString('hex'));
    const emptyCell = beginCell().endCell();

    const data2 = beginCell()
        .storeUint(escrowCodeHash, 256)
        .storeBit(false)            // empty used_salts_dict
        .storeRef(emptyCell)        // pending_code = empty cell
        .storeUint(0, 256)          // pending_code_hash
        .storeUint(0, 64)           // upgrade_time
        .endCell();

    const initialData = beginCell()
        .storeAddress(sender.address)   // owner
        .storeAddress(sender.address)   // treasury
        .storeUint(backendPubkey, 256)  // backend_pubkey
        .storeRef(escrowCode)           // escrow_code
        .storeRef(data2)                // data2
        .endCell();

    console.log('   main cell bits:', initialData.bits.length, 'refs:', initialData.refs.length);
    console.log('   data2 cell bits:', data2.bits.length, 'refs:', data2.refs.length);

    const stateInit = { code: factoryCode, data: initialData };
    const newAddress = contractAddress(0, stateInit);

    const rawAddr = newAddress.toRawString();
    const bounceable = newAddress.toString({
        urlSafe: true,
        bounceable: true,
        testOnly: isTestnet,
    });
    const nonBounceable = newAddress.toString({
        urlSafe: true,
        bounceable: false,
        testOnly: isTestnet,
    });

    console.log('\n======================================================');
    console.log('FINAL FACTORY ADDRESS');
    console.log('   raw:            ', rawAddr);
    console.log('   bounceable:     ', bounceable);
    console.log('   non-bounceable: ', nonBounceable);
    console.log('   stateInit:       YES');
    console.log('   sender mode:    ', senderType);
    console.log('======================================================\n');

    const envAddr = process.env.FACTORY_ADDRESS;
    if (envAddr) {
        try {
            const envRaw = Address.parse(envAddr).toRawString();
            if (envRaw !== rawAddr) {
                console.error('⚠️  MISMATCH! Derived address does not match FACTORY_ADDRESS env:');
                console.error('   Derived raw:', rawAddr);
                console.error('   Env raw:    ', envRaw);
                if (!forceMode) {
                    throw new Error('Address mismatch. Use --force to deploy anyway.');
                }
                console.warn('   --force passed, deploying anyway...');
            } else {
                console.log('✅ Derived address matches FACTORY_ADDRESS env');
            }
        } catch (e: any) {
            if (e.message?.includes('mismatch')) throw e;
            console.warn('⚠️  Could not parse FACTORY_ADDRESS from env:', envAddr);
        }
    } else {
        console.warn('⚠️  FACTORY_ADDRESS not set. After successful deploy, set it to:', bounceable);
    }

    console.log('4. Sending deploy transaction...');
    console.log('   value: 0.5 TON');
    console.log('   destination:', senderType === 'mnemonic' ? bounceable : nonBounceable);

    if (senderType !== 'mnemonic') {
        throw new Error('InitFactory currently supports --mnemonic only. Use --mnemonic for deployment.');
    }

    await sender.send({
        to: newAddress,
        value: toNano('0.5'),
        init: stateInit,
        body: beginCell().endCell(),
    });

    console.log('✅ Transaction sent! Waiting for on-chain confirmation...\n');

    const maxWait = 90;
    const interval = 3;

    for (let elapsed = 0; elapsed < maxWait; elapsed += interval) {
        await new Promise((r) => setTimeout(r, interval * 1000));

        try {
            const state = await provider.provider(newAddress).getState();
            const bal = (Number(state.balance) / 1e9).toFixed(4);
            const typ = state.state.type;

            if (typ === 'active') {
                console.log(`✅ Factory is ACTIVE on-chain after ${elapsed + interval}s`);
                console.log('   Balance:', bal, 'TON');
                console.log('   Explorer:', `https://testnet.tonviewer.com/${bounceable}`);
                console.log('\n======================================================');
                console.log('SET THESE IN YOUR .env');
                console.log('======================================================');
                console.log(`FACTORY_ADDRESS="${bounceable}"`);
                console.log(`VITE_FACTORY_ADDRESS="${bounceable}"`);
                console.log('======================================================\n');
                return;
            }

            console.log(`   [${elapsed + interval}s] state: ${typ}, balance: ${bal} TON`);
        } catch (e) {
            console.log(`   [${elapsed + interval}s] polling error:`, (e as Error).message);
        }
    }

    console.warn('⚠️  Factory did not become active within 90s.');
    console.warn('   Check explorer:', `https://testnet.tonviewer.com/${bounceable}`);
    console.warn('\nIf it appears later, set:');
    console.warn(`FACTORY_ADDRESS="${bounceable}"`);
    console.warn(`VITE_FACTORY_ADDRESS="${bounceable}"`);
}