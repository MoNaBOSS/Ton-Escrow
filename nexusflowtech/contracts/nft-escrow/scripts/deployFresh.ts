import { toNano, beginCell, contractAddress } from '@ton/core';
import { compile, NetworkProvider } from '@ton/blueprint';
import * as nacl from 'tweetnacl';

export async function run(provider: NetworkProvider) {
    const sender = provider.sender();
    if (!sender.address) throw new Error("Wallet not connected");

    console.log("1. Compiling raw contracts...");
    const escrowCode = await compile('Escrow');
    const factoryCode = await compile('Factory');

    console.log("2. Setting up the platform keys...");
    const privateKeyHex = "bdd0085073b3369f910244784b789c2f7323d8071af5be2a018b9a3291ff1ed0";
    const platformPrivateKey = Buffer.from(privateKeyHex, "hex");
    const keyPair = nacl.sign.keyPair.fromSeed(platformPrivateKey.slice(0, 32));
    const platformPubkey = BigInt('0x' + Buffer.from(keyPair.publicKey).toString('hex'));

    console.log("3. Forcing the Data Cell to populate (Owner, Treasury, Pubkey, EscrowCode)...");
    const initialData = beginCell()
        .storeAddress(sender.address)   // Owner address
        .storeAddress(sender.address)   // Treasury address
        .storeUint(platformPubkey, 256) // Backend public key
        .storeRef(escrowCode)           // Escrow child code
        .endCell();

    // Bundle the Code and Populated Data together
    const stateInit = {
        code: factoryCode,
        data: initialData
    };

    // Calculate the mathematical address
    const newAddress = contractAddress(0, stateInit);
    const newAddressString = newAddress.toString();

    console.log("\n======================================================");
    console.log("CALCULATED ADDRESS:", newAddressString);
    console.log("======================================================\n");

    // SAFETY KILL-SWITCH
    if (newAddressString === "EQAA2h8T-ckvYuDA-RIKFwkG3EQxHgLhAidAA_1eDoZzhZq1" || 
        newAddressString === "0QAA2h8T-ckvYuDA-RIKFwkG3EQxHgLhAidAA_1eDoZzhXz6") {
        console.log("❌ ERROR: The system calculated the dead address again.");
        console.log("Aborting deployment so you don't waste TON. Do not proceed.");
        return; 
    }

    console.log("✅ SUCCESS: This is a BRAND NEW, fully populated address!");
    console.log("Sending deployment transaction to the blockchain...");

    await sender.send({
        to: newAddress,
        value: toNano("0.1"),
        init: stateInit,
        body: beginCell().endCell() // Empty body just to deploy
    });

    console.log("Transaction sent! Check Tonkeeper.");
}