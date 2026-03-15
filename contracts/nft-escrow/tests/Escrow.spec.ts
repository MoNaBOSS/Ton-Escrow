const sandboxPkg = require('@ton/sandbox');
const { Blockchain } = sandboxPkg;

type SandboxContract<T = any> = import('@ton/sandbox').SandboxContract<T>;
type TreasuryContract = import('@ton/sandbox').TreasuryContract;

const tonCore = require('@ton/core');
const { toNano, Cell, beginCell } = tonCore;
type Address = import('@ton/core').Address;

const { expect } = require('chai');
const nacl = require('tweetnacl');
require('@ton/test-utils');

const { Escrow } = require('../wrappers/Escrow');
const EscrowCompiled = require('../build/Escrow.compiled.json');

const OP_OWNERSHIP_ASSIGNED = 0x05138d91;
const OP_CONFIG = 0xCCCCCCC1;

/**
 * Simulate TEP-62 ownership_assigned callback from an NFT item contract.
 * In production, the NFT item sends this to its new owner (the escrow)
 * when it receives a transfer message.
 */
async function depositNft(
    blockchain: Blockchain,
    escrow: SandboxContract<any>,
    nftItem: SandboxContract<TreasuryContract>,
    prevOwner: SandboxContract<TreasuryContract>,
    queryId: number = 0
) {
    // The NFT item contract sends ownership_assigned to escrow
    const body = beginCell()
        .storeUint(OP_OWNERSHIP_ASSIGNED, 32)
        .storeUint(queryId, 64)
        .storeAddress(prevOwner.address)   // prev_owner
        .storeUint(0, 1)                   // empty forward_payload
        .endCell();

    return await nftItem.send({
        to: escrow.address,
        value: toNano('0.1'),
        body,
    });
}

/**
 * Send OP_CONFIG to an escrow to set price, expiration, fee, pubkey, and optional buyer.
 */
async function sendConfig(
    blockchain: any,
    escrow: SandboxContract<any>,
    sender: SandboxContract<TreasuryContract>,
    params: {
        price: bigint;
        expiration: bigint;
        feeBps: number;
        platformPubkey: bigint;
        buyer?: Address;
    }
) {
    const bodyBuilder = beginCell()
        .storeUint(OP_CONFIG, 32)
        .storeCoins(params.price)
        .storeUint(params.expiration, 64)
        .storeUint(params.feeBps, 16)
        .storeUint(params.platformPubkey, 256);

    if (params.buyer) {
        bodyBuilder.storeAddress(params.buyer);
    }

    return await sender.send({
        to: escrow.address,
        value: toNano('0.1'),
        body: bodyBuilder.endCell(),
    });
}

describe('Escrow', () => {

    let blockchain: any;
    let deployer: SandboxContract<TreasuryContract>;
    let seller: SandboxContract<TreasuryContract>;
    let buyer: SandboxContract<TreasuryContract>;
    let treasury: SandboxContract<TreasuryContract>;
    let escrow: SandboxContract<any>;
    let nftItem1: SandboxContract<TreasuryContract>;
    let nftItem2: SandboxContract<TreasuryContract>;
    let nftItem3: SandboxContract<TreasuryContract>;

    let platformKeyPair: nacl.SignKeyPair;
    let platformPubkey: bigint;
    let code: Cell;

    const price = toNano('10');
    const expiration = BigInt(Math.floor(Date.now() / 1000) + 3600);

    beforeEach(async () => {
        blockchain = await Blockchain.create();
        deployer = await blockchain.treasury('deployer');
        seller = await blockchain.treasury('seller');
        buyer = await blockchain.treasury('buyer');
        treasury = await blockchain.treasury('treasury');
        nftItem1 = await blockchain.treasury('nftItem1');
        nftItem2 = await blockchain.treasury('nftItem2');
        nftItem3 = await blockchain.treasury('nftItem3');

        platformKeyPair = nacl.sign.keyPair();
        platformPubkey = BigInt('0x' + Buffer.from(platformKeyPair.publicKey).toString('hex'));

        code = Cell.fromBoc(Buffer.from(EscrowCompiled.hex, 'hex'))[0];

        escrow = blockchain.openContract(
            Escrow.createFromConfig({
                state: 1, // READY
                seller: seller.address,
                treasury: treasury.address,
                price: price,
                expiration: expiration,
                platformPubkey: platformPubkey,
                salt: 123n
            }, code)
        );

        await escrow.sendDeploy(
            deployer.getSender(),
            toNano('0.1')
        );
    });

    // ── Helper to create accept signature ──────────────────
    function makeAcceptSignature(tier: number) {
        const payload = beginCell()
            .storeAddress(seller.address)
            .storeUint(tier, 8)
            .endCell();
        return nacl.sign.detached(payload.hash(), platformKeyPair.secretKey);
    }

    // ── Original accept tests (updated to deposit NFT first) ──

    it('should accept payment with Tier 0 signature and move to TRANSFERRING', async () => {
    await depositNft(blockchain, escrow, nftItem1, seller);

    const tier = 0;
    const signature = makeAcceptSignature(tier);

    const result = await escrow.sendAccept(
        buyer.getSender(),
        toNano('10.2'),
        { signature: Buffer.from(signature), tier }
    );

    const hasNftTransfer = result.transactions.some(tx =>
        tx.inMessage?.info.type === 'internal' &&
        tx.inMessage.info.dest.equals(nftItem1.address) &&
        tx.inMessage.info.src?.equals(escrow.address)
    );
    expect(hasNftTransfer, 'Escrow should initiate NFT transfer').to.be.true;

    const config = await escrow.getConfig();
    expect(config.state).to.equal(2);
    expect(config.buyer?.toString()).to.equal(buyer.address.toString());
});
    it('should accept payment with Tier 1 signature and move to TRANSFERRING', async () => {
    await depositNft(blockchain, escrow, nftItem1, seller);

    const tier = 1;
    const signature = makeAcceptSignature(tier);

    const result = await escrow.sendAccept(
        buyer.getSender(),
        toNano('10.2'),
        { signature: Buffer.from(signature), tier }
    );

    const hasNftTransfer = result.transactions.some(tx =>
        tx.inMessage?.info.type === 'internal' &&
        tx.inMessage.info.dest.equals(nftItem1.address) &&
        tx.inMessage.info.src?.equals(escrow.address)
    );
    expect(hasNftTransfer, 'Escrow should initiate NFT transfer').to.be.true;

    const config = await escrow.getConfig();
    expect(config.state).to.equal(2);
    expect(config.buyer?.toString()).to.equal(buyer.address.toString());
});

    it('should fail with invalid signature', async () => {
        const tier = 0;
        const otherKeyPair = nacl.sign.keyPair();

        const payload = beginCell()
            .storeAddress(seller.address)
            .storeUint(tier, 8)
            .endCell();

        const invalidSignature = nacl.sign.detached(payload.hash(), otherKeyPair.secretKey);

        const result = await escrow.sendAccept(
            buyer.getSender(),
            toNano('10.2'),
            { signature: Buffer.from(invalidSignature), tier }
        );

        const failed = result.transactions.some(tx =>
            tx.inMessage?.info.type === 'internal' &&
            tx.inMessage.info.dest.equals(escrow.address) &&
            tx.description.type === 'generic' &&
            tx.description.computePhase?.type === 'vm' &&
            tx.description.computePhase.exitCode === 701
        );
        expect(failed, 'Should fail with exit code 701').to.be.true;
    });

    // ── New tests: deposit, cancel, reject, claim, legacy ──

    it('should track deposit count correctly for 1 NFT', async () => {
        await depositNft(blockchain, escrow, nftItem1, seller);

        const config = await escrow.getConfig();
        expect(Number(config?.depositedCount)).to.equal(1);
        expect(config?.state).to.equal(1); // still READY
    });

    it('should track deposit count correctly for 2 NFTs', async () => {
        await depositNft(blockchain, escrow, nftItem1, seller, 0);
        await depositNft(blockchain, escrow, nftItem2, seller, 1);

        const config = await escrow.getConfig();
        expect(Number(config?.depositedCount)).to.equal(2);
    });

    it('should cancel after deposit and return NFTs to seller', async () => {
        await depositNft(blockchain, escrow, nftItem1, seller);

        const result = await escrow.sendCancel(seller.getSender(), toNano('0.2'));

        // Verify NFT transfer message was sent to seller
        const hasNftReturn = result.transactions.some(tx =>
            tx.inMessage?.info.type === 'internal' &&
            tx.inMessage.info.dest.equals(nftItem1.address) &&
            tx.inMessage.info.src?.equals(escrow.address)
        );
        expect(hasNftReturn, 'Should send NFT transfer to return NFT').to.be.true;

        const config = await escrow.getConfig();
        expect(config?.state).to.equal(4); // CANCELLED
    });

    it('should reject after deposit when buyer is set (directed offer)', async () => {
        // Create escrow with buyer set via OP_CONFIG
        const directedEscrow = blockchain.openContract(
            Escrow.createFromConfig({
                state: 1,
                seller: seller.address,
                treasury: treasury.address,
                salt: 456n,
                // price/expiration/feeBps/platformPubkey set to 0 — will be configured via OP_CONFIG
            }, code)
        );

        await directedEscrow.sendDeploy(deployer.getSender(), toNano('0.1'));

        // Configure with buyer address (directed offer)
        await sendConfig(blockchain, directedEscrow, deployer, {
            price,
            expiration,
            feeBps: 150,
            platformPubkey,
            buyer: buyer.address,
        });

        // Deposit NFT
        await depositNft(blockchain, directedEscrow, nftItem1, seller);

        // Buyer rejects
        const result = await directedEscrow.sendReject(buyer.getSender(), toNano('0.2'));

        const hasNftReturn = result.transactions.some(tx =>
            tx.inMessage?.info.type === 'internal' &&
            tx.inMessage.info.dest.equals(nftItem1.address) &&
            tx.inMessage.info.src?.equals(directedEscrow.address)
        );
        expect(hasNftReturn, 'Should return NFT to seller on reject').to.be.true;

        const config = await directedEscrow.getConfig();
        expect(config?.state).to.equal(4); // CANCELLED
    });

    it('should claim NFTs after expiry', async () => {
        // Create escrow with expired timestamp
        const pastExpiration = BigInt(Math.floor(Date.now() / 1000) - 60); // expired 1 min ago
        const expiredEscrow = blockchain.openContract(
            Escrow.createFromConfig({
                state: 1,
                seller: seller.address,
                treasury: treasury.address,
                price,
                expiration: pastExpiration,
                platformPubkey,
                salt: 789n,
            }, code)
        );

        await expiredEscrow.sendDeploy(deployer.getSender(), toNano('0.1'));
        await depositNft(blockchain, expiredEscrow, nftItem1, seller);

        // Seller claims after expiry
        const result = await expiredEscrow.sendClaim(seller.getSender(), toNano('0.2'));

        const hasNftReturn = result.transactions.some(tx =>
            tx.inMessage?.info.type === 'internal' &&
            tx.inMessage.info.dest.equals(nftItem1.address) &&
            tx.inMessage.info.src?.equals(expiredEscrow.address)
        );
        expect(hasNftReturn, 'Should return NFT on claim').to.be.true;

        const config = await expiredEscrow.getConfig();
        expect(config?.state).to.equal(4); // CANCELLED
    });

    it('should accept after deposit and transfer NFT to buyer', async () => {
        await depositNft(blockchain, escrow, nftItem1, seller);

        const tier = 0;
        const signature = makeAcceptSignature(tier);

        const result = await escrow.sendAccept(
            buyer.getSender(),
            toNano('10.2'),
            { signature: Buffer.from(signature), tier }
        );

        // Verify NFT transfer to buyer
        const hasNftTransfer = result.transactions.some(tx =>
            tx.inMessage?.info.type === 'internal' &&
            tx.inMessage.info.dest.equals(nftItem1.address) &&
            tx.inMessage.info.src?.equals(escrow.address)
        );
        expect(hasNftTransfer, 'Should transfer NFT to buyer').to.be.true;

        const config = await escrow.getConfig();
        expect(config?.state).to.equal(2); // TRANSFERRING
    });

    it('legacy regression: large salt should not affect deposited_count', async () => {
        // Create escrow with a huge salt value (previously this WAS the loop counter)
        const legacyEscrow = blockchain.openContract(
            Escrow.createFromConfig({
                state: 1,
                seller: seller.address,
                treasury: treasury.address,
                price,
                expiration,
                platformPubkey,
                salt: 999999999n, // large salt — previously caused gas death
            }, code)
        );

        await legacyEscrow.sendDeploy(deployer.getSender(), toNano('0.1'));
        await depositNft(blockchain, legacyEscrow, nftItem1, seller);

        const config = await legacyEscrow.getConfig();
        expect(Number(config?.depositedCount)).to.equal(1); // deposited_count, NOT salt
        expect(config?.salt).to.equal(999999999n);
    });

    it('should return NFT when deposited by non-seller', async () => {
        const stranger = await blockchain.treasury('stranger');

        const result = await depositNft(blockchain, escrow, nftItem1, stranger);

        // NFT should be returned to the stranger (prev_owner)
        const hasReturn = result.transactions.some(tx =>
            tx.inMessage?.info.type === 'internal' &&
            tx.inMessage.info.dest.equals(nftItem1.address) &&
            tx.inMessage.info.src?.equals(escrow.address)
        );
        expect(hasReturn, 'Should return NFT to non-seller depositor').to.be.true;

        const config = await escrow.getConfig();
        expect(Number(config?.depositedCount)).to.equal(0); // nothing deposited
    });

    it('should fail reject with exit code 710 when buyer is not set (open offer)', async () => {
        // Default escrow has no buyer set (addr_none)
        await depositNft(blockchain, escrow, nftItem1, seller);

        const result = await escrow.sendReject(buyer.getSender(), toNano('0.2'));

        const failed = result.transactions.some(tx =>
            tx.inMessage?.info.type === 'internal' &&
            tx.inMessage.info.dest.equals(escrow.address) &&
            tx.description.type === 'generic' &&
            tx.description.computePhase?.type === 'vm' &&
            tx.description.computePhase.exitCode === 710
        );
        expect(failed, 'Should fail with exit code 710 (no buyer set)').to.be.true;
    });
});
