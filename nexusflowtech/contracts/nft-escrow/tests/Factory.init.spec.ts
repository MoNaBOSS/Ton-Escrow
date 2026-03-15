import { Blockchain } from "@ton/sandbox";
import { Address, beginCell, Cell, toNano } from "@ton/core";
import { Factory } from "../wrappers/Factory";
import escrowCompiled from "../build/Escrow.compiled.json";
import { expect } from "chai";

const OP_INIT = 0x494e4954;

const BACKEND_PUBKEY = BigInt(
  "0xd290feb435478c67df5f8f096110ebb402e32c9014817b58d8e2f5cd4cb3fdea"
);

describe("Factory init", () => {
  it("should run OP_INIT without exitCode 8", async () => {
    const blockchain = await Blockchain.create();

    const deployer = await blockchain.treasury("deployer");
    const factory = blockchain.openContract(Factory.createFromConfig({}, Factory.code));

    // Deploy
    const deployRes = await factory.sendDeploy(deployer.getSender(), toNano("0.05"));
    expect(deployRes.transactions.length).to.be.greaterThan(0);

    // Build init body exactly like script
    const owner: Address = deployer.address;
    const treasury: Address = deployer.address;
    const escrowCode = Cell.fromBoc(Buffer.from((escrowCompiled as any).hex, "hex"))[0];

    const body = beginCell()
      .storeUint(OP_INIT, 32)
      .storeAddress(owner)
      .storeAddress(treasury)
      .storeRef(beginCell().storeUint(BACKEND_PUBKEY, 256).endCell())
      .storeRef(escrowCode)
      .endCell();

    // IMPORTANT: use TreasuryContract.send in sandbox (it returns tx result)
    const initRes = await deployer.send({
      to: factory.address,
      value: toNano("0.1"),
      body,
    });

    // Print exit codes (useful debugging)
    for (const tx of initRes.transactions) {
      const cp = (tx as any).description?.computePhase;
      if (cp) {
        console.log("compute success:", cp.success, "exitCode:", cp.exitCode);
      }
    }

    // Assert no exitCode 8 in any transaction
    const has8 = initRes.transactions.some(
      (t: any) => t.description?.computePhase?.exitCode === 8
    );
    expect(has8).to.eq(false);
  });
});
