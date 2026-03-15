import 'dotenv/config';
import { Cell, Dictionary } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { getFactoryAddress } from './factoryAddress';

/**
 * DebugFactoryState — reads raw on-chain state and parses factory storage
 * matching factory.fc load_data() layout (9 fields, flat cell).
 */
export async function run(provider: NetworkProvider) {
  const factoryAddress = getFactoryAddress();
  console.log('Factory:', factoryAddress.toString());

  const st = await provider.provider(factoryAddress).getState();

  console.log('State type:', st.state.type);
  console.log('Balance TON:', (Number(st.balance) / 1e9).toFixed(6));

  if (st.state.type !== 'active' || !st.state.data) {
    console.log('Not active or no data');
    return;
  }

  const dataCell = Cell.fromBoc(st.state.data)[0];
  const ds = dataCell.beginParse();

  console.log('Data bits:', ds.remainingBits);
  console.log('Data refs:', ds.remainingRefs);

  try {
    const owner = ds.loadAddress();
    const treasury = ds.loadAddress();
    const backendPubkey = ds.loadUintBig(256);
    const escrowCode = ds.loadRef();
    const escrowCodeHash = ds.loadUintBig(256);
    const usedSaltsDict = ds.loadDict(Dictionary.Keys.BigUint(64), {
      serialize: (_src: boolean, builder: any) => { builder.storeBit(false); },
      parse: (src: any) => src.loadBit(),
    });
    const pendingCode = ds.loadRef();
    const pendingCodeHash = ds.loadUintBig(256);
    const upgradeTime = ds.loadUintBig(64);

    console.log('owner:', owner.toString());
    console.log('treasury:', treasury.toString());
    console.log('platform_pubkey (hex):', '0x' + backendPubkey.toString(16));
    console.log('escrow_code ref boc bytes:', escrowCode.toBoc().length);
    console.log('escrow_code_hash (hex):', '0x' + escrowCodeHash.toString(16));
    console.log('used_salts_dict size:', usedSaltsDict.size);
    console.log('pending_code ref boc bytes:', pendingCode.toBoc().length);
    console.log('pending_code_hash (hex):', '0x' + pendingCodeHash.toString(16));
    console.log('upgrade_time:', upgradeTime.toString());
    console.log('✅ Storage parses correctly');
  } catch (e) {
    console.log('❌ Failed to parse factory data:', e);
  }
}
