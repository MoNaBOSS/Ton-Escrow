console.log("USING THIS FACTORY FILE");

import {
    Address,
    beginCell,
    Cell,
    contractAddress,
    Contract,
    ContractProvider,
    Sender,
    SendMode,
} from '@ton/core';

const OP_INIT = 0x11111111;
const OP_DEPLOY_ESCROW = 0x22222222;
const OP_PROPOSE = 0x50524f50;
const OP_EXECUTE = 0x45584543;

export type FactoryConfig = {};

export function factoryConfigToCell(_config: FactoryConfig): Cell {
    return beginCell().endCell();
}

export class Factory implements Contract {
    constructor(
        readonly address: Address,
        readonly init?: { code: Cell; data: Cell }
    ) {}

    static createFromConfig(
        config: FactoryConfig,
        code: Cell,
        workchain = 0
    ) {
        const data = factoryConfigToCell(config);
        const address = contractAddress(workchain, { code, data });
        return new Factory(address, { code, data });
    }

    static createFromAddress(address: Address) {
        return new Factory(address);
    }

    async sendDeploy(
        provider: ContractProvider,
        via: Sender,
        value: bigint
    ) {
        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body: beginCell().endCell(),
        });
    }

    async sendInit(
        provider: ContractProvider,
        via: Sender,
        value: bigint,
        params: {
            treasury: Address;
            escrowCode: Cell;
            platformPubkey: bigint;
        }
    ) {
        const body = beginCell()
            .storeUint(OP_INIT, 32)
            .storeAddress(params.treasury)
            .storeRef(params.escrowCode)
            .storeUint(params.platformPubkey, 256)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body,
        });
    }

    async sendDeployEscrow(
        provider: ContractProvider,
        via: Sender,
        value: bigint,
        params: {
            salt: bigint;
            price: bigint;
            expiration: bigint;
            tier: number;
            backendKey: bigint;
            signature: Buffer;
        }
    ) {
        const body = beginCell()
            .storeUint(OP_DEPLOY_ESCROW, 32)
            .storeUint(params.salt, 64)
            .storeBuffer(params.signature, 64)
            .storeCoins(params.price)
            .storeUint(params.expiration, 64)
            .storeUint(params.tier, 8)
            .storeUint(params.backendKey, 256)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body,
        });
    }

    async sendProposeUpgrade(
        provider: ContractProvider,
        via: Sender,
        value: bigint,
        newEscrowCode: Cell
    ) {
        const body = beginCell()
            .storeUint(OP_PROPOSE, 32)
            .storeRef(newEscrowCode)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body,
        });
    }

    async sendExecuteUpgrade(
        provider: ContractProvider,
        via: Sender,
        value: bigint
    ) {
        const body = beginCell()
            .storeUint(OP_EXECUTE, 32)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body,
        });
    }

    private async parseStorage(provider: ContractProvider) {
        const state = await provider.getState();
        if (state.state.type !== 'active' || !state.state.data) return null;

        try {
            const dataCell = Cell.fromBoc(state.state.data)[0];
            const ds = dataCell.beginParse();

            if (ds.remainingBits === 0 && ds.remainingRefs === 0) {
                return null;
            }

            const owner = ds.loadAddress();
            const treasury = ds.loadAddress();
            const backendPubkey = ds.loadUintBig(256);
            const escrowCode = ds.loadRef();

            const data2Cell = ds.loadRef();
            const ds2 = data2Cell.beginParse();

            const escrowCodeHash = ds2.loadUintBig(256);

            const hasUsedSaltsDict = ds2.loadBit();
            const usedSaltsDictRoot = hasUsedSaltsDict ? ds2.loadRef() : null;

            const pendingCode = ds2.loadRef();
            const pendingCodeHash = ds2.loadUintBig(256);
            const upgradeTime = ds2.loadUintBig(64);

            return {
                owner,
                treasury,
                backendPubkey,
                escrowCode,
                escrowCodeHash,
                usedSaltsDictRoot,
                pendingCode,
                pendingCodeHash,
                upgradeTime,
            };
        } catch (err) {
            console.error('[Factory.parseStorage] failed:', err);
            return null;
        }
    }

    async getTreasury(provider: ContractProvider): Promise<Address | null> {
        const s = await this.parseStorage(provider);
        return s?.treasury ?? null;
    }

    async getPlatformPubkey(provider: ContractProvider): Promise<bigint | null> {
        const s = await this.parseStorage(provider);
        return s?.backendPubkey ?? null;
    }

    async getEscrowCode(provider: ContractProvider): Promise<Cell | null> {
        const s = await this.parseStorage(provider);
        return s?.escrowCode ?? null;
    }

    async getFullState(provider: ContractProvider) {
        return this.parseStorage(provider);
    }
}