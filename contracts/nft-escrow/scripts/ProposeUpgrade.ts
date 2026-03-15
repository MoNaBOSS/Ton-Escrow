import { NetworkProvider, compile } from '@ton/blueprint';
import { beginCell, toNano } from '@ton/core';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

const OP_PROPOSE_UPGRADE = 0x50524f50;

export async function run(provider: NetworkProvider) {
    const sender = provider.sender();
    if (!sender.address) {
        throw new Error('Wallet not connected');
    }

    const factoryAddress = getFactoryAddress();
    const factory = provider.open(Factory.createFromAddress(factoryAddress));

    console.log('Factory address:', factoryAddress.toString());
    console.log('Compiling Escrow contract...');

    const newEscrowCode = await compile('Escrow');
    const newHash = newEscrowCode.hash().toString('hex');

    console.log('New escrow code hash:', newHash);

    const fullState = await factory.getFullState();
    if (!fullState) {
        throw new Error('Factory state could not be parsed');
    }

    const currentHash = fullState.escrowCode.hash().toString('hex');
    console.log('Current escrow code hash:', currentHash);

    if (currentHash === newHash) {
        console.log('✅ Factory already has this escrow code. Nothing to propose.');
        return;
    }

    const body = beginCell()
        .storeUint(OP_PROPOSE_UPGRADE, 32)
        .storeRef(newEscrowCode)
        .endCell();

    console.log('Sending ProposeUpgrade transaction (0.05 TON)...');

    await provider.provider(factoryAddress).internal(sender, {
        value: toNano('0.05'),
        body,
    });

    console.log('✅ Proposal sent! The 24h timelock starts now.');
    console.log('   After 24 hours, run: npx blueprint run ExecuteUpgrade --testnet --mnemonic');
}