import 'dotenv/config';
import { NetworkProvider } from '@ton/blueprint';
import { compile } from '@ton/blueprint';
import { toNano } from '@ton/core';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

/**
 * Executes a pending escrow code upgrade after the 24h timelock.
 * Must be run after ProposeUpgrade.
 *
 * Usage:
 *   npx blueprint run ExecuteUpgrade --testnet
 */
export async function run(provider: NetworkProvider) {
  const factoryAddress = getFactoryAddress();
  console.log('Factory address:', factoryAddress.toString());

  // 1. Check factory state
  const factory = provider.open(Factory.createFromAddress(factoryAddress));
  const state = await factory.getFullState();
  if (!state) {
    throw new Error('Factory is not initialized.');
  }

  if (!state.upgradeTime || state.upgradeTime === 0n) {
    console.log('❌ No pending upgrade. Run ProposeUpgrade first.');
    return;
  }

  const unlockAt = new Date(Number(state.upgradeTime) * 1000);
  const now = new Date();
  console.log('Upgrade unlock time:', unlockAt.toISOString());
  console.log('Current time:       ', now.toISOString());

  if (now < unlockAt) {
    const remainMs = unlockAt.getTime() - now.getTime();
    const remainH = (remainMs / 3_600_000).toFixed(1);
    console.log(`❌ Timelock not yet elapsed. ${remainH} hours remaining.`);
    return;
  }

  // 2. Verify the pending code matches our compiled code
  const newEscrowCode = await compile('Escrow');
  const pendingHash = state.pendingCodeHash?.toString(16) ?? '(none)';
  const compiledHash = BigInt('0x' + newEscrowCode.hash().toString('hex')).toString(16);
  console.log('Pending code hash: ', pendingHash);
  console.log('Compiled code hash:', compiledHash);

  if (pendingHash !== compiledHash) {
    console.log('⚠️  Warning: pending code hash does not match locally compiled code.');
    console.log('   The factory will use whatever was proposed, not the local build.');
  }

  // 3. Send OP_EXECUTE
  console.log('\nSending ExecuteUpgrade transaction (0.05 TON)...');
  const sender = provider.sender();
  await factory.sendExecuteUpgrade(sender, toNano('0.05'));

  console.log('\n✅ Upgrade executed! New escrows will use the updated code.');
  console.log('   Set VITE_LEGACY_ESCROW_CUTOFF to the current ISO timestamp:');
  console.log(`   VITE_LEGACY_ESCROW_CUTOFF="${now.toISOString()}"`);
}
