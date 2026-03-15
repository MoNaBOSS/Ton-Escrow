import 'dotenv/config';
import { Address } from '@ton/core';

/**
 * Single source of truth for the canonical Factory address.
 *
 * Resolution order:
 *   1. CLI flag:  --factory <addr>
 *   2. Env var:   FACTORY_ADDRESS
 *   3. Throws — no hardcoded fallback.
 */
export function getFactoryAddress(): Address {
  // 1. Check CLI args (e.g. `npx blueprint run Foo -- --factory EQ...`)
  const args = process.argv;
  const flagIdx = args.indexOf('--factory');
  if (flagIdx !== -1 && args[flagIdx + 1]) {
    const addr = args[flagIdx + 1];
    try {
      return Address.parse(addr);
    } catch {
      throw new Error(`--factory value is not a valid TON address: ${addr}`);
    }
  }

  // 2. Env var
  const envAddr = process.env.FACTORY_ADDRESS;
  if (!envAddr) {
    throw new Error(
      'FACTORY_ADDRESS is not set.\n' +
      'Set it in .env or pass --factory <addr> on the CLI.\n' +
      'No hardcoded fallback — you must set this explicitly after deployment.'
    );
  }

  try {
    return Address.parse(envAddr);
  } catch {
    throw new Error(`FACTORY_ADDRESS env is not a valid TON address: ${envAddr}`);
  }
}
