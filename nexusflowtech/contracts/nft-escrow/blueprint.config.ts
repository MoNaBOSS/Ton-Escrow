import 'dotenv/config';
import { Config } from '@ton/blueprint';

const config: Config = {
  network: {
    type: 'testnet',
    version: 'v2',
    endpoint: 'https://testnet.toncenter.com/api/v2/jsonRPC',
    key: process.env.TONCENTER_API_KEY || process.env.TON_API_KEY,
  },
};

export default config;
