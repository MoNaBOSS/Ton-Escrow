import 'dotenv/config';
import { NetworkProvider } from '@ton/blueprint';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

/**
 * DebugFactory — reads factory on-chain state and confirms:
 *   - factory is active
 *   - owner, treasury, pubkey
 *   - escrow_code size
 *   - upgrade fields (pending_code_hash, upgrade_time)
 */
export async function run(provider: NetworkProvider) {
  const factoryAddress = getFactoryAddress();
  console.log('Factory:', factoryAddress.toString());

  const state = await provider.provider(factoryAddress).getState();
  console.log('Factory state:', state.state.type);
  console.log('Balance:', Number(state.balance) / 1e9, 'TON');

  if (state.state.type !== 'active') {
    console.log('❌ Factory is not active, cannot read getters.');
    return;
  }

  const factory = provider.open(Factory.createFromAddress(factoryAddress));

  try {
    const fullState = await factory.getFullState();
    if (!fullState) {
      console.log('❌ Could not parse factory storage');
      return;
    }

    console.log('owner:', fullState.owner.toString());
    console.log('treasury:', fullState.treasury.toString());
    console.log('platform_pubkey (hex):', '0x' + fullState.backendPubkey.toString(16));

    const escrowCode = await factory.getEscrowCode();
    console.log('escrow_code boc bytes:', escrowCode ? escrowCode.toBoc().length : 'N/A');
    console.log('escrow_code_hash (hex):', '0x' + fullState.escrowCodeHash.toString(16));

    console.log('used_salts_dict size:', fullState.usedSaltsDict.size);
    console.log('pending_code_hash:', fullState.pendingCodeHash.toString());
    console.log('upgrade_time:', fullState.upgradeTime.toString());

    console.log('✅ Factory state is valid');
  } catch (e) {
    console.log('❌ Failed to read factory state:', e);
  }
}
