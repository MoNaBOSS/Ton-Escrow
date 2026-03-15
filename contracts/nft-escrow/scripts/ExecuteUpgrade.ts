import { NetworkProvider } from '@ton/blueprint';
import { beginCell, toNano } from '@ton/core';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

const OP_EXECUTE_UPGRADE = 0x45584543;

export async function run(provider: NetworkProvider) {
    const sender = provider.sender();
    if (!sender.address) {
        throw new Error('Wallet not connected');
    }

    const factoryAddress = getFactoryAddress();
    const factory = provider.open(Factory.createFromAddress(factoryAddress));

    console.log('Factory address:', factoryAddress.toString());

    const fullState = await factory.getFullState();
    if (!fullState) {
        throw new Error('Factory state could not be parsed');
    }

    if (!fullState.pendingCodeHash || fullState.pendingCodeHash === 0n) {
        console.log('❌ No pending upgrade. Run ProposeUpgrade first.');
        return;
    }

    const now = BigInt(Math.floor(Date.now() / 1000));

    if (fullState.upgradeTime && now < fullState.upgradeTime) {
        console.log('❌ Timelock not finished yet.');
        console.log('Now:         ', now.toString());
        console.log('Upgrade time:', fullState.upgradeTime.toString());
        return;
    }

    console.log('Pending code hash:', fullState.pendingCodeHash.toString(16));
    console.log('Upgrade time:', fullState.upgradeTime ? fullState.upgradeTime.toString() : '0');

    const body = beginCell()
        .storeUint(OP_EXECUTE_UPGRADE, 32)
        .endCell();

    console.log('Sending ExecuteUpgrade transaction (0.05 TON)...');

    await provider.provider(factoryAddress).internal(sender, {
        value: toNano('0.05'),
        body,
    });

    console.log('✅ ExecuteUpgrade transaction sent');
}