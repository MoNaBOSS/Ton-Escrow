
import { NetworkProvider } from '@ton/blueprint';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

export async function run(provider: NetworkProvider) {
    const factoryAddress = getFactoryAddress();
    const factory = provider.open(Factory.createFromAddress(factoryAddress));

    console.log('Factory:', factoryAddress.toString());

    const state = await provider.provider(factoryAddress).getState();
    console.log('Account state:', state.state.type);
    console.log('Balance:', (Number(state.balance) / 1e9).toFixed(3), 'TON');

    const fullState = await factory.getFullState();

    if (!fullState) {
        console.log('Treasury: N/A');
        console.log('Platform Pubkey (hex): N/A');
        console.log('Escrow Code Hash: N/A');
        console.log('Pending Code Hash: 0');
        console.log('Upgrade Time: 0');
        return;
    }

    console.log('Treasury:', fullState.treasury?.toString() ?? 'N/A');
    console.log(
        'Platform Pubkey (hex):',
        fullState.backendPubkey
            ? '0x' + fullState.backendPubkey.toString(16)
            : 'N/A'
    );

    console.log(
        'Escrow Code Hash:',
        fullState.escrowCode?.hash().toString('hex') ?? 'N/A'
    );

    const pendingHash =
        fullState.pendingCodeHash && fullState.pendingCodeHash !== 0n
            ? fullState.pendingCodeHash.toString(16)
            : '0';

    console.log('Pending Code Hash:', pendingHash);
    console.log(
        'Upgrade Time:',
        fullState.upgradeTime ? fullState.upgradeTime.toString() : '0'
    );

    console.log(
        'Explorer:',
        `https://testnet.tonscan.org/address/${factoryAddress.toString()}`
    );
}