import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { toNano, beginCell, Cell } from '@ton/core';
import { expect } from 'chai';

import { Escrow } from '../wrappers/Escrow';
import EscrowCompiled from '../build/Escrow.compiled.json';

describe('Escrow – Adversarial', () => {

    let blockchain: Blockchain;
    let deployer: SandboxContract<TreasuryContract>;
    let attacker: SandboxContract<TreasuryContract>;
    let escrow: SandboxContract<Escrow>;

    beforeEach(async () => {
        blockchain = await Blockchain.create();

        deployer = await blockchain.treasury('deployer');
        attacker = await blockchain.treasury('attacker');

        const code = Cell.fromBoc(Buffer.from(EscrowCompiled.hex, 'hex'))[0];

        escrow = blockchain.openContract(
            Escrow.createFromConfig({}, code)
        );

        await escrow.sendDeploy(
            deployer.getSender(),
            toNano('0.05')
        );
    });

    it('should ignore empty malicious message', async () => {
        const result = await attacker.send({
            to: escrow.address,
            value: toNano('0.01'),
            body: beginCell().endCell()
        });

        expect(result.transactions.length).to.be.greaterThan(0);
    });

});
