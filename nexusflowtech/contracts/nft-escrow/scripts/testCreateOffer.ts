import "dotenv/config";
import { beginCell, contractAddress, toNano } from "@ton/core";
import { NetworkProvider, compile } from "@ton/blueprint";
import * as nacl from "tweetnacl";
import { Factory } from "../wrappers/Factory";
import { getFactoryAddress } from "./factoryAddress";

function getArgValue(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : null;
}

function getSigningSeed(): Buffer {
  const cliKey = getArgValue("--signing-key") ?? getArgValue("--private-key");
  const envKey = process.env.ESCROW_SIGNING_PRIVATE_KEY;
  const hex = (cliKey ?? envKey ?? "").trim();

  if (!hex) {
    throw new Error(
      "ESCROW_SIGNING_PRIVATE_KEY is missing.\n" +
        'Set env: export ESCROW_SIGNING_PRIVATE_KEY="<hex>"\n' +
        "or pass CLI: -- --signing-key <hex>",
    );
  }

  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length < 64) {
    throw new Error("ESCROW_SIGNING_PRIVATE_KEY must be a valid hex string (at least 32 bytes / 64 hex chars).");
  }

  return Buffer.from(hex, "hex").subarray(0, 32);
}

export async function run(provider: NetworkProvider) {
  const sender = provider.sender();
  if (!sender.address) throw new Error("Wallet not connected");

  const factoryAddress = getFactoryAddress();
  const factory = provider.open(Factory.createFromAddress(factoryAddress));

  console.log("=== testCreateOffer ===");
  console.log("Factory (friendly):", factoryAddress.toString());
  console.log("Factory (raw):", factoryAddress.toRawString());

  // ── Derive backend key from signing seed ──
  const seed = getSigningSeed();
  const keyPair = nacl.sign.keyPair.fromSeed(seed);
  const backendKey = BigInt(`0x${Buffer.from(keyPair.publicKey).toString("hex")}`);
  console.log("Backend pubkey (derived):", `0x${Buffer.from(keyPair.publicKey).toString("hex")}`);

  // ── Read factory on-chain state to get treasury and verify pubkey ──
  const factoryState = await factory.getFullState();
  if (!factoryState) throw new Error("Factory storage could not be parsed — is it initialized?");

  const onChainTreasury = factoryState.treasury;
  const onChainPubkey = factoryState.backendPubkey;
  console.log("Factory treasury:", onChainTreasury.toString());
  console.log("Factory backend_pubkey:", `0x${onChainPubkey.toString(16)}`);

  if (onChainPubkey !== backendKey) {
    throw new Error(
      `PUBKEY MISMATCH!\n` +
      `  Derived from ESCROW_SIGNING_PRIVATE_KEY: 0x${backendKey.toString(16)}\n` +
      `  Stored in factory on-chain:              0x${onChainPubkey.toString(16)}\n` +
      `Factory will reject the signature (throw 703).`
    );
  }
  console.log("✅ Backend pubkey matches factory on-chain state");

  // ── Build offer params ──
  const seller = sender.address;
  const salt = BigInt(Math.floor(Math.random() * 1_000_000_000));
  const price = toNano("1.2");
  const expiration = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const tier = 0;

  console.log("\nOffer params:");
  console.log("  seller:", seller.toString());
  console.log("  salt:", salt.toString());
  console.log("  price:", price.toString(), "nanoTON");
  console.log("  expiration:", expiration.toString());
  console.log("  tier:", tier);

  // ── Sign payload (must match factory.fc verification layout) ──
  const payload = beginCell()
    .storeAddress(seller)
    .storeUint(tier, 8)
    .storeUint(salt, 64)
    .storeCoins(price)
    .storeUint(expiration, 64)
    .endCell();

  const signature = nacl.sign.detached(payload.hash(), keyPair.secretKey);
  console.log("  payload hash:", payload.hash().toString("hex"));
  console.log("  signature:", Buffer.from(signature).toString("hex").slice(0, 32) + "...");

  // ── Predict escrow address using FACTORY TREASURY (not seller) ──
  const escrowCode = await compile("Escrow");
  console.log("\n  escrow code hash:", escrowCode.hash().toString("hex"));

  // Check escrow code hash matches factory
  if (factoryState.escrowCode) {
    const factoryCodeHash = factoryState.escrowCode.hash().toString("hex");
    console.log("  factory escrow code hash:", factoryCodeHash);
    if (factoryCodeHash !== escrowCode.hash().toString("hex")) {
      console.warn("⚠️  WARNING: Locally compiled escrow code hash differs from factory's stored code!");
      console.warn("   The predicted address will NOT match. You may need to upgrade the factory's escrow code.");
    }
  }

  const emptyCfg = beginCell()
    .storeCoins(0)
    .storeUint(0, 64)
    .storeUint(0, 16)
    .storeUint(0, 256)
    .storeUint(0, 64)
    .storeUint(0, 8)
    .storeUint(0, 32)
    .storeUint(0, 32)
    .storeUint(0, 1)   // empty nft_dict (single 0 bit, matches factory.fc)
    .endCell();

  const escrowData = beginCell()
    .storeUint(1, 8)
    .storeAddress(seller)
    .storeAddress(null)                  // buyer = addr_none
    .storeAddress(onChainTreasury)       // FIXED: use factory's treasury, not seller
    .storeUint(salt, 64)
    .storeRef(emptyCfg)
    .endCell();

  const predictedEscrow = contractAddress(0, {
    code: escrowCode,
    data: escrowData,
  });

  console.log("\nPredicted Escrow Address:", predictedEscrow.toString());
  console.log("Explorer:", `https://testnet.tonviewer.com/${predictedEscrow.toString()}`);

  // ── Send deploy ──
  console.log(`\nSending deploy escrow (value: 1 TON)...`);
  await factory.sendDeployEscrow(sender, toNano("1"), {
    salt,
    price,
    expiration,
    tier,
    backendKey,
    signature: Buffer.from(signature),
  });

  console.log("✅ Transaction sent");
  console.log("\nNext steps:");
  console.log("  1. Wait ~15s for the transaction to confirm");
  console.log(`  2. Check factory: https://testnet.tonviewer.com/${factoryAddress.toString()}`);
  console.log(`  3. Check escrow:  https://testnet.tonviewer.com/${predictedEscrow.toString()}`);
  console.log("  4. Verify escrow contract status is 'active' (not 'uninit')");
}
