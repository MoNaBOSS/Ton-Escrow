import "dotenv/config";
import { toNano, beginCell, contractAddress } from "@ton/core";
import { NetworkProvider, compile } from "@ton/blueprint";
import { Factory } from "../wrappers/Factory";
import nacl from "tweetnacl";
import { getFactoryAddress } from "./factoryAddress";

export async function run(provider: NetworkProvider) {
  const factoryAddress = getFactoryAddress();
  console.log("Factory:", factoryAddress.toString());

  const factory = provider.open(Factory.createFromAddress(factoryAddress));

  const sender = provider.sender();
  if (!sender.address) throw new Error("Sender has no address");

  // ── Read factory state for treasury and pubkey verification ──
  const factoryState = await factory.getFullState();
  if (!factoryState) throw new Error("Factory storage could not be parsed — is it initialized?");

  const onChainTreasury = factoryState.treasury;
  console.log("Factory treasury:", onChainTreasury.toString());

  const seller = sender.address;
  const salt = BigInt(Math.floor(Math.random() * 1_000_000_000));
  const price = toNano("1");
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expiration = BigInt(nowSeconds + 3600);
  const tier = 0;

  if (!process.env.ESCROW_SIGNING_PRIVATE_KEY) {
    throw new Error("ESCROW_SIGNING_PRIVATE_KEY not set in .env");
  }

  const platformPrivateKey = Buffer.from(process.env.ESCROW_SIGNING_PRIVATE_KEY, "hex");
  const keyPair = nacl.sign.keyPair.fromSeed(platformPrivateKey.subarray(0, 32));
  const backendKey = BigInt('0x' + Buffer.from(keyPair.publicKey).toString('hex'));

  // Verify pubkey matches factory
  if (factoryState.backendPubkey !== backendKey) {
    throw new Error("Backend pubkey mismatch between signing key and factory on-chain state!");
  }

  const payload = beginCell()
    .storeAddress(seller)
    .storeUint(tier, 8)
    .storeUint(salt, 64)
    .storeCoins(price)
    .storeUint(expiration, 64)
    .endCell();

  const payloadHash = payload.hash();
  const signature = nacl.sign.detached(payloadHash, platformPrivateKey);

  const escrowCode = await compile("Escrow");

  // FIXED: Use factory's treasury (not seller) for predicted address
  const cfg = beginCell()
    .storeCoins(0)
    .storeUint(0, 64)
    .storeUint(0, 16)
    .storeUint(0, 256)
    .storeUint(0, 64)
    .storeUint(0, 8)
    .storeUint(0, 32)
    .storeUint(0, 32)
    .storeUint(0, 1)   // empty nft_dict
    .endCell();

  const dataCell = beginCell()
    .storeUint(1, 8)
    .storeAddress(seller)
    .storeAddress(null)
    .storeAddress(onChainTreasury)  // FIXED: was seller, now factory treasury
    .storeUint(salt, 64)
    .storeRef(cfg)
    .endCell();

  const escrowAddress = contractAddress(0, {
    code: escrowCode,
    data: dataCell,
  });

  console.log("Predicted Escrow Address:", escrowAddress.toString());
  console.log("Deploying escrow with tier:", tier);

  await factory.sendDeployEscrow(sender, toNano("0.5"), {
    salt,
    price,
    expiration,
    tier,
    backendKey,
    signature: Buffer.from(signature),
  });

  console.log("Escrow deploy transaction sent.");
}
