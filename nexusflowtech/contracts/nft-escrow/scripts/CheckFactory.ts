import 'dotenv/config';
import { NetworkProvider } from '@ton/blueprint';
import { Factory } from '../wrappers/Factory';
import { getFactoryAddress } from './factoryAddress';

export async function run(provider: NetworkProvider) {
  const factoryAddress = getFactoryAddress();

  const factory = provider.open(Factory.createFromAddress(factoryAddress));

  const state = await provider.provider(factoryAddress).getState();

  console.log('Factory:', factoryAddress.toString());
  console.log('Account state:', state.state.type);
  console.log('Balance:', (Number(state.balance) / 1e9).toFixed(3), 'TON');

  const treasury = await factory.getTreasury();
  const pubkey = await factory.getPlatformPubkey();
  const escrowCode = await factory.getEscrowCode();

  console.log('Treasury:', treasury ? treasury.toString() : 'N/A');
  console.log('Platform Pubkey (hex):', pubkey ? '0x' + pubkey.toString(16) : 'N/A');
  console.log('Escrow Code Hash:', escrowCode ? escrowCode.hash().toString('hex') : 'N/A');

  console.log('Explorer:', `https://testnet.tonscan.org/address/${factoryAddress.toString()}`);
}
