import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { toNano, Cell } from '@ton/core';
import { expect } from 'chai';

import { Factory } from '../wrappers/Factory';
import FactoryCompiled from '../build/Factory.compiled.json';

describe('Factory', () => {

    let blockchain: Blockchain;
    let deployer: SandboxContract<TreasuryContract>;
    let treasury: SandboxContract<TreasuryContract>;
    let factory: SandboxContract<Factory>;

    beforeEach(async () => {
        blockchain = await Blockchain.create();

        deployer = await blockchain.treasury('deployer');
        treasury = await blockchain.treasury('treasury');

        const code = Cell.fromBoc(Buffer.from(FactoryCompiled.hex, 'hex'))[0];

        factory = blockchain.openContract(
            Factory.createFromConfig(
                { treasury: treasury.address },
                code
            )
        );

        await factory.sendDeploy(
            deployer.getSender(),
            toNano('0.05')
        );
    });

    it('should deploy factory', async () => {
        const contract = await blockchain.getContract(factory.address);
        expect(contract.accountState?.type).to.equal('active');
    });
});
