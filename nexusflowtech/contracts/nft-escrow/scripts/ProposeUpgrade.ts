import 'dotenv/config';
import { NetworkProvider } from '@ton/blueprint';
import { compile } from '@ton/blueprint';
import { toNano } from '@ton/core';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

/**
 * Proposes a new escrow code upgrade on the factory contract.
 * This starts a 24-hour timelock. After 24h, run ExecuteUpgrade.
 *
 * Usage:
 *   npx blueprint run ProposeUpgrade --testnet
 */
export async function run(provider: NetworkProvider) {
  const factoryAddress = getFactoryAddress();
  console.log('Factory address:', factoryAddress.toString());

  // 1. Compile the latest Escrow contract code
  console.log('Compiling Escrow contract...');
  const newEscrowCode = await compile('Escrow');
  console.log('New escrow code hash:', newEscrowCode.hash().toString('hex'));

  // 2. Open the factory and read current state
  const factory = provider.open(Factory.createFromAddress(factoryAddress));
  const state = await factory.getFullState();
  if (!state) {
    throw new Error('Factory is not initialized. Cannot propose upgrade.');
  }

  const currentHash = state.escrowCode.hash().toString('hex');
  const newHash = newEscrowCode.hash().toString('hex');
  console.log('Current escrow code hash:', currentHash);
  console.log('New escrow code hash:    ', newHash);

  if (currentHash === newHash) {
    console.log('⚠️  Code hashes match — nothing to upgrade.');
    return;
  }

  if (state.upgradeTime && state.upgradeTime > 0n) {
    const pendingAt = new Date(Number(state.upgradeTime) * 1000);
    console.log(`⚠️  There is already a pending upgrade (executable after ${pendingAt.toISOString()}).`);
    console.log('   Proposing again will overwrite the pending upgrade and restart the 24h timer.');
  }

  // 3. Send OP_PROPOSE
  console.log('\nSending ProposeUpgrade transaction (0.05 TON)...');
  const sender = provider.sender();
  await factory.sendProposeUpgrade(sender, toNano('0.05'), newEscrowCode);

  console.log('\n✅ Proposal sent! The 24h timelock starts now.');
  console.log('   After 24 hours, run: npx blueprint run ExecuteUpgrade --testnet');
}
