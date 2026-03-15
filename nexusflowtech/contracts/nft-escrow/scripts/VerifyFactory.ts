import 'dotenv/config';
import { Cell } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

function shortHex(v: bigint) {
  const hex = v.toString(16);
  return `0x${hex.length > 16 ? hex.slice(0, 16) + '...' : hex}`;
}

/**
 * VerifyFactory — verifies canonical factory wiring and readable on-chain state.
 *
 * Usage:
 *   FACTORY_ADDRESS="EQ..." npx blueprint run VerifyFactory --testnet
 *   npx blueprint run VerifyFactory --testnet -- --factory EQ...
 */
export async function run(provider: NetworkProvider) {
  const factoryAddress = getFactoryAddress();

  console.log('=== Factory Verification ===');
  console.log('FACTORY_ADDRESS:', factoryAddress.toString());
  console.log('Explorer:', `https://testnet.tonviewer.com/${factoryAddress.toString()}`);

  const factory = provider.open(Factory.createFromAddress(factoryAddress));

  const state = await provider.provider(factoryAddress).getState();
  console.log('\n1. Account state:', state.state.type);
  console.log('   Balance:', (Number(state.balance) / 1e9).toFixed(6), 'TON');

  if (state.state.type !== 'active') {
    console.log('❌ FAIL: Contract is not active');
    return;
  }
  if (!state.state.data) {
    console.log('❌ FAIL: Active account has no data cell');
    return;
  }

  const dataSlice = Cell.fromBoc(state.state.data)[0].beginParse();
  console.log('   Data bits:', dataSlice.remainingBits);
  console.log('   Data refs:', dataSlice.remainingRefs);

  console.log('\n2. Getter checks...');
  const fullState = await factory.getFullState();

  if (!fullState) {
    console.log('❌ FAIL: Storage could not be parsed.');
    console.log('   This usually means factory storage is empty/uninitialized or layout-mismatched.');
    return;
  }

  const treasury = await factory.getTreasury();
  const pubkey = await factory.getPlatformPubkey();
  const escrowCode = await factory.getEscrowCode();

  console.log('   treasury:', treasury ? treasury.toString() : 'N/A');
  console.log('   backend_pubkey:', pubkey !== null ? shortHex(pubkey) : 'N/A');
  if (escrowCode) {
    console.log('   escrow_code_hash:', `0x${escrowCode.hash().toString('hex')}`);
    console.log('   escrow_code_boc_bytes:', escrowCode.toBoc().length);
  } else {
    console.log('   escrow_code_hash: N/A');
    console.log('   escrow_code_boc_bytes: N/A');
  }

  console.log('✅ Verification complete');
}
