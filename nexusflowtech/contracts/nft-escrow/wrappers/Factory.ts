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
    Dictionary
} from '@ton/core';

const OP_INIT = 0x11111111;
const OP_DEPLOY_ESCROW = 0x22222222;
const OP_PROPOSE = 0x50524F50;
const OP_EXECUTE = 0x45584543;

export type FactoryConfig = {};

export function factoryConfigToCell(config: FactoryConfig): Cell {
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
            treasury: Address,
            escrowCode: Cell,
            platformPubkey: bigint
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
            body
        });
    }

    async sendDeployEscrow(
        provider: ContractProvider,
        via: Sender,
        value: bigint,
        params: {
            salt: bigint,
            price: bigint,
            expiration: bigint,
            tier: number,
            backendKey: bigint,
            signature: Buffer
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
            body
        });
    }

    /**
     * Parse factory storage matching the split-cell layout:
     *
     * Main cell: owner(addr), treasury(addr), backend_pubkey(256),
     *            escrow_code(ref), data2(ref)
     *
     * Data2 cell: escrow_code_hash(256), used_salts_dict(dict),
     *             pending_code(ref), pending_code_hash(256), upgrade_time(64)
     */
    private async parseStorage(provider: ContractProvider) {
        const state = await provider.getState();
        if (state.state.type !== 'active' || !state.state.data) return null;

        const dataCell = Cell.fromBoc(state.state.data)[0];
        const ds = dataCell.beginParse();

        // Active contract with empty data cell => not initialized yet.
        if (ds.remainingBits === 0 && ds.remainingRefs === 0) {
            return null;
        }

        try {
            const owner = ds.loadAddress();
            const treasury = ds.loadAddress();
            const backendPubkey = ds.loadUintBig(256);
            const escrowCode = ds.loadRef();

            // Load data2 ref
            const ds2 = ds.loadRef().beginParse();
            const escrowCodeHash = ds2.loadUintBig(256);
            const usedSaltsDict = ds2.loadDict(Dictionary.Keys.BigUint(64), {
                serialize: (_src: boolean, builder: any) => { builder.storeBit(false); },
                parse: (src: any) => src.loadBit(),
            });
            const pendingCode = ds2.remainingRefs > 0 ? ds2.loadRef() : beginCell().endCell();
            const pendingCodeHash = ds2.remainingBits >= 256 ? ds2.loadUintBig(256) : BigInt(0);
            const upgradeTime = ds2.remainingBits >= 64 ? ds2.loadUintBig(64) : BigInt(0);

            return {
                owner, treasury, backendPubkey,
                escrowCode, escrowCodeHash,
                usedSaltsDict, pendingCode,
                pendingCodeHash, upgradeTime,
            };
        } catch {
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

    /**
     * Propose a new escrow code cell. Starts a 24h timelock.
     * Only the factory owner can call this.
     */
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
            body
        });
    }

    /**
     * Execute a pending upgrade after 24h timelock has elapsed.
     * Anyone can call this, but the contract enforces the timelock.
     */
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
            body
        });
    }
}