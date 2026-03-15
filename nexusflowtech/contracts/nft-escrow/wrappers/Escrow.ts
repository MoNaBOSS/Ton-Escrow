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

const OP_ACCEPT = 0xAAAAAAA1;
const OP_RETRY = 0xAAAAAAA2;
const OP_EMERGENCY = 0xEEEEEEEE;
const OP_REGISTER_NFT = 0xBBBBBBB1;

// v2 opcodes
const OP_CANCEL = 0xCCCC0001;
const OP_REJECT = 0xCCCC0002;
const OP_CLAIM = 0xCCCC0003;

export type EscrowConfig = {
    state?: number;
    seller?: Address;
    buyer?: Address;
    treasury?: Address;
    salt?: bigint;
    price?: bigint;
    expiration?: bigint;
    feeBps?: number;
    platformPubkey?: bigint;
    depositedCount?: bigint;
    deposited?: number;
    confirmationBitmap?: number;
    failureBitmap?: number;
    nftDict?: Cell;
};

export function escrowConfigToCell(config: EscrowConfig): Cell {

    const state = config.state ?? 1; // STATE_READY
    const seller = config.seller ?? Address.parseRaw("0:0000000000000000000000000000000000000000000000000000000000000000");
    const buyer = config.buyer ?? null;
    const treasury = config.treasury ?? seller;
    const salt = config.salt ?? 0n;

    const price = config.price ?? 0n;
    const expiration = config.expiration ?? 0n;
    const feeBps = config.feeBps ?? 0;
    const platformPubkey = config.platformPubkey ?? 0n;
    const depositedCount = config.depositedCount ?? 0n;
    const deposited = config.deposited ?? 0;
    const confirmationBitmap = config.confirmationBitmap ?? 0;
    const failureBitmap = config.failureBitmap ?? 0;
    const nftDict = config.nftDict ?? null;

    const cfg = beginCell()
        .storeCoins(price)
        .storeUint(expiration, 64)
        .storeUint(feeBps, 16)
        .storeUint(platformPubkey, 256)
        .storeUint(depositedCount, 64)
        .storeUint(deposited, 8)
        .storeUint(confirmationBitmap, 32)
        .storeUint(failureBitmap, 32)
        .storeDict(nftDict)
        .endCell();

    return beginCell()
        .storeUint(state, 8)
        .storeAddress(seller)
        .storeAddress(buyer)
        .storeAddress(treasury)
        .storeUint(salt, 64)
        .storeRef(cfg)
        .endCell();
}

export class Escrow implements Contract {

    constructor(
        readonly address: Address,
        readonly init?: { code: Cell; data: Cell }
    ) {}

    static createFromConfig(
        config: EscrowConfig,
        code: Cell,
        workchain = 0
    ) {
        const data = escrowConfigToCell(config);
        const address = contractAddress(workchain, { code, data });
        return new Escrow(address, { code, data });
    }

    static createFromAddress(address: Address) {
        return new Escrow(address);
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

    async sendAccept(
        provider: ContractProvider,
        via: Sender,
        value: bigint,
        params: {
            signature: Buffer,
            tier: number
        }
    ) {
        if (params.signature.length !== 64) {
            throw new Error("Signature must be 64 bytes.");
        }

        const body = beginCell()
            .storeUint(OP_ACCEPT, 32)
            .storeBuffer(params.signature)
            .storeUint(params.tier, 8)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body
        });
    }

    async sendRegisterNFT(
        provider: ContractProvider,
        via: Sender,
        value: bigint,
        nftAddress: Address
    ) {
        const body = beginCell()
            .storeUint(OP_REGISTER_NFT, 32)
            .storeAddress(nftAddress)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body
        });
    }

    async sendRetry(
        provider: ContractProvider,
        via: Sender,
        value: bigint
    ) {
        const body = beginCell()
            .storeUint(OP_RETRY, 32)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body
        });
    }

    async sendEmergency(
        provider: ContractProvider,
        via: Sender,
        value: bigint
    ) {
        const body = beginCell()
            .storeUint(OP_EMERGENCY, 32)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body
        });
    }

    // ── v2 operations ──────────────────────────────────

    async sendCancel(
        provider: ContractProvider,
        via: Sender,
        value: bigint
    ) {
        const body = beginCell()
            .storeUint(OP_CANCEL, 32)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body
        });
    }

    async sendReject(
        provider: ContractProvider,
        via: Sender,
        value: bigint
    ) {
        const body = beginCell()
            .storeUint(OP_REJECT, 32)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body
        });
    }

    async sendClaim(
        provider: ContractProvider,
        via: Sender,
        value: bigint
    ) {
        const body = beginCell()
            .storeUint(OP_CLAIM, 32)
            .endCell();

        await provider.internal(via, {
            value,
            sendMode: SendMode.PAY_GAS_SEPARATELY,
            body
        });
    }

    async getVersion(provider: ContractProvider): Promise<number> {
        try {
            const result = await provider.get('get_version', []);
            return result.stack.readNumber();
        } catch {
            return 1; // v1 contracts don't have this getter
        }
    }

    async getConfig(provider: ContractProvider): Promise<EscrowConfig | null> {
        const state = await provider.getState();
        if (state.state.type !== 'active' || !state.state.data) return null;
        const ds = Cell.fromBoc(state.state.data)[0].beginParse();

        const s = ds.loadUint(8);
        const seller = ds.loadAddress();
        const buyer = ds.loadAddress();
        const treasury = ds.loadAddress();
        const salt = ds.loadUintBig(64);

        const cs = ds.loadRef().beginParse();
        const price = cs.loadCoins();
        const expiration = cs.loadUintBig(64);
        const feeBps = cs.loadUint(16);
        const platformPubkey = cs.loadUintBig(256);
        const depositedCount = cs.loadUintBig(64);
        const deposited = cs.loadUint(8);
        const confirmationBitmap = cs.loadUint(32);
        const failureBitmap = cs.loadUint(32);
        const nftDict = cs.loadDict(Dictionary.Keys.Uint(8), Dictionary.Values.Address());

        return {
            state: s,
            seller,
            buyer,
            treasury,
            salt,
            price,
            expiration,
            feeBps,
            platformPubkey,
            depositedCount,
            deposited,
            confirmationBitmap,
            failureBitmap,
            nftDict: nftDict ? beginCell().storeDict(nftDict).endCell() : undefined
        };
    }
}
