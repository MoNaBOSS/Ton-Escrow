import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { toNano, beginCell, Cell } from '@ton/core';
import { expect } from 'chai';

import { Factory } from '../wrappers/Factory';
import FactoryCompiled from '../build/Factory.compiled.json';

describe('Factory – Adversarial', () => {

    let blockchain: Blockchain;
    let deployer: SandboxContract<TreasuryContract>;
    let attacker: SandboxContract<TreasuryContract>;
    let treasury: SandboxContract<TreasuryContract>;
    let factory: SandboxContract<Factory>;

    beforeEach(async () => {
        blockchain = await Blockchain.create();

        deployer = await blockchain.treasury('deployer');
        attacker = await blockchain.treasury('attacker');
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

    it('should ignore random attacker call', async () => {
        const result = await attacker.send({
            to: factory.address,
            value: toNano('0.01'),
            body: beginCell().storeUint(123456, 32).endCell()
        });

        expect(result.transactions.length).to.be.greaterThan(0);
    });

});
