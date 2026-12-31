// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {BlockDeskEscrowPQ} from "../src/BlockDeskEscrowPQ.sol";

// -----------------------------------------------------------------------------
// Mock Precompile & Test Helpers
// -----------------------------------------------------------------------------

/// @notice Deterministic mock for X Layer's FIPS 204 ML-DSA-65 precompile
///         at 0x786c617965720000000000000000000000000100.
/// @dev Enforces exact 5,293-byte calldata layout (1952 pk || 3309 sig || 32 digest)
///      and returns 32-byte ABI-encoded 1 for valid tag or 0 for invalid.
contract MockMlDsa65Precompile {
    uint256 internal constant PK_LEN = 1952;
    uint256 internal constant SIG_LEN = 3309;
    uint256 internal constant TOTAL_LEN = PK_LEN + SIG_LEN + 32; // 5293 bytes

    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length != TOTAL_LEN) {
            return abi.encode(uint256(0));
        }

        bytes calldata pk = input[0:PK_LEN];
        bytes calldata sig = input[PK_LEN:PK_LEN + SIG_LEN];
        bytes32 digest = bytes32(input[PK_LEN + SIG_LEN:TOTAL_LEN]);

        bytes32 expectedTag = keccak256(abi.encodePacked("ML_DSA_65_MOCK_VALID", keccak256(pk), digest));
        bytes32 actualTag = bytes32(sig[0:32]);

        if (actualTag == expectedTag) {
            return abi.encode(uint256(1));
        }
        return abi.encode(uint256(0));
    }
}

contract MockERC20PQ is ERC20 {
    uint8 private immutable _customDecimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        _customDecimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _customDecimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockFeeOnTransferERC20PQ is ERC20 {
    uint16 public immutable transferFeeBps;
    address public immutable taxSink;

    constructor(string memory name_, string memory symbol_, uint16 transferFeeBps_, address taxSink_)
        ERC20(name_, symbol_)
    {
        transferFeeBps = transferFeeBps_;
        taxSink = taxSink_;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0) && transferFeeBps > 0) {
            uint256 tax = (value * transferFeeBps) / 10_000;
            uint256 net = value - tax;
            if (tax > 0) {
                super._update(from, taxSink, tax);
            }
            super._update(from, to, net);
        } else {
            super._update(from, to, value);
        }
    }
}

contract ReentrantTakerPQ {
    BlockDeskEscrowPQ public immutable escrow;
    uint256 public targetOfferId;
    uint256 public reentryFillAmount;
    bool public attemptedReentry;

    constructor(BlockDeskEscrowPQ escrow_) {
        escrow = escrow_;
    }

    function attackFill(uint256 offerId, uint256 fillAmount, uint256 reentryAmount) external {
        targetOfferId = offerId;
        reentryFillAmount = reentryAmount;
        attemptedReentry = false;
        escrow.fillOffer(offerId, fillAmount);
    }

    receive() external payable {
        if (!attemptedReentry) {
            attemptedReentry = true;
            escrow.fillOffer(targetOfferId, reentryFillAmount);
        }
    }
}

contract ReentrantMakerPQ {
    BlockDeskEscrowPQ public immutable escrow;
    uint256 public targetOfferId;
    bool public attemptedReentry;
    bool public swallowRevert;
    bytes public lastRevertData;

    constructor(BlockDeskEscrowPQ escrow_) {
        escrow = escrow_;
    }

    function createNativeBuyOffer(
        MockERC20PQ sellToken,
        uint256 sellAmount,
        uint256 buyAmount,
        bool allowPartial,
        uint64 expiry
    ) external returns (uint256 offerId) {
        sellToken.approve(address(escrow), sellAmount);
        offerId =
            escrow.createOffer(address(sellToken), sellAmount, address(0), buyAmount, allowPartial, address(0), expiry);
        targetOfferId = offerId;
    }

    function setSwallowRevert(bool swallow) external {
        swallowRevert = swallow;
    }

    receive() external payable {
        if (!attemptedReentry) {
            attemptedReentry = true;
            if (swallowRevert) {
                try escrow.cancelOffer(targetOfferId) {}
                catch (bytes memory reason) {
                    lastRevertData = reason;
                }
            } else {
                escrow.cancelOffer(targetOfferId);
            }
        }
    }
}

// -----------------------------------------------------------------------------
// BlockDeskEscrowPQ Test Suite
// -----------------------------------------------------------------------------

contract BlockDeskEscrowPQTest is Test {
    BlockDeskEscrowPQ internal escrow;
    MockERC20PQ internal tokenA;
    MockERC20PQ internal tokenB;
    MockFeeOnTransferERC20PQ internal fotSellToken;
    MockFeeOnTransferERC20PQ internal fotBuyToken;

    address internal feeRecipient = makeAddr("feeRecipient");
    address internal newFeeRecipient = makeAddr("newFeeRecipient");
    address internal maker = makeAddr("maker");
    address internal maker2 = makeAddr("maker2");
    address internal taker1 = makeAddr("taker1");
    address internal taker2 = makeAddr("taker2");
    address internal stranger = makeAddr("stranger");
    address internal taxSink = makeAddr("taxSink");

    uint64 internal constant DEFAULT_DURATION = 7 days;

    bytes internal makerPqPk;
    bytes32 internal makerPqPkHash;
    bytes internal otherPqPk;

    function setUp() public {
        // Etch deterministic ML-DSA-65 mock precompile at X Layer's exact precompile address
        MockMlDsa65Precompile mockPrecompile = new MockMlDsa65Precompile();
        vm.etch(0x786C617965720000000000000000000000000100, address(mockPrecompile).code);

        escrow = new BlockDeskEscrowPQ(feeRecipient);
        tokenA = new MockERC20PQ("Token A", "TKA", 18);
        tokenB = new MockERC20PQ("Global Dollar", "USDG", 6);
        fotSellToken = new MockFeeOnTransferERC20PQ("FoT Sell", "FOTS", 200, taxSink);
        fotBuyToken = new MockFeeOnTransferERC20PQ("FoT Buy", "FOTB", 300, taxSink);

        tokenA.mint(maker, 1_000_000e18);
        tokenA.mint(maker2, 1_000_000e18);
        tokenB.mint(taker1, 10_000_000e6);
        tokenB.mint(taker2, 10_000_000e6);
        tokenB.mint(stranger, 10_000_000e6);

        fotSellToken.mint(maker, 1_000_000e18);
        fotSellToken.mint(maker2, 1_000_000e18);
        fotBuyToken.mint(taker1, 1_000_000e18);
        fotBuyToken.mint(taker2, 1_000_000e18);

        vm.deal(maker, 1000 ether);
        vm.deal(taker1, 1000 ether);
        vm.deal(taker2, 1000 ether);
        vm.deal(stranger, 1000 ether);

        makerPqPk = _makePk(bytes1(0xA5));
        makerPqPkHash = keccak256(makerPqPk);
        otherPqPk = _makePk(bytes1(0x5A));
    }

    function _defaultExpiry() internal view returns (uint64) {
        return uint64(block.timestamp + DEFAULT_DURATION);
    }

    function _makePk(bytes1 seed) internal pure returns (bytes memory pk) {
        pk = new bytes(1952);
        pk[0] = seed;
        pk[1951] = seed;
    }

    function _makeValidSig(bytes memory pk, bytes32 digest) internal pure returns (bytes memory sig) {
        sig = new bytes(3309);
        bytes32 tag = keccak256(abi.encodePacked("ML_DSA_65_MOCK_VALID", keccak256(pk), digest));
        for (uint256 i = 0; i < 32; ++i) {
            sig[i] = tag[i];
        }
        sig[3308] = bytes1(0x7F);
    }

    function _createQuantumErc20Offer(uint256 sellAmt, uint256 buyAmt, bool allowPartial, address taker)
        internal
        returns (uint256 offerId)
    {
        vm.startPrank(maker);
        tokenA.approve(address(escrow), sellAmt);
        offerId = escrow.createOfferQuantum(
            address(tokenA), sellAmt, address(tokenB), buyAmt, allowPartial, taker, _defaultExpiry(), makerPqPkHash
        );
        vm.stopPrank();
    }

    // =========================================================================
    // PART A: ML-DSA-65 POST-QUANTUM SETTLEMENT GUARD TESTS
    // =========================================================================

    function test_PQ_CreateOfferQuantum_RejectsZeroPubKeyHash() public {
        vm.startPrank(maker);
        tokenA.approve(address(escrow), 100e18);
        vm.expectRevert(BlockDeskEscrowPQ.InvalidQuantumPubKeyHash.selector);
        escrow.createOfferQuantum(
            address(tokenA), 100e18, address(tokenB), 1000e6, true, address(0), _defaultExpiry(), bytes32(0)
        );
        vm.stopPrank();
    }

    function test_PQ_CreateOfferQuantum_StoresHashAndEmitsEvent() public {
        vm.startPrank(maker);
        tokenA.approve(address(escrow), 500e18);
        vm.expectEmit(true, true, false, false);
        emit BlockDeskEscrowPQ.QuantumGuardEnabled(1, makerPqPkHash);
        uint256 offerId = escrow.createOfferQuantum(
            address(tokenA), 500e18, address(tokenB), 50_000e6, true, address(0), _defaultExpiry(), makerPqPkHash
        );
        vm.stopPrank();

        BlockDeskEscrowPQ.Offer memory offer = escrow.getOffer(offerId);
        assertEq(offer.id, 1);
        assertEq(offer.pqPubKeyHash, makerPqPkHash);
        assertEq(offer.remainingSellAmount, 500e18);
    }

    function test_PQ_StandardFillOffer_RevertsWithQuantumSignatureRequired() public {
        uint256 offerId = _createQuantumErc20Offer(100e18, 10_000e6, true, address(0));

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 10_000e6);
        vm.expectRevert(BlockDeskEscrowPQ.QuantumSignatureRequired.selector);
        escrow.fillOffer(offerId, 100e18);
        vm.stopPrank();
    }

    function test_PQ_FillOfferQuantum_RevertsOnStandardOffer() public {
        vm.startPrank(maker);
        tokenA.approve(address(escrow), 100e18);
        uint256 offerId =
            escrow.createOffer(address(tokenA), 100e18, address(tokenB), 10_000e6, true, address(0), _defaultExpiry());
        vm.stopPrank();

        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes32 digest = escrow.getQuantumFillDigest(offerId, address(0), 100e18, 1, deadline);
        bytes memory sig = _makeValidSig(makerPqPk, digest);

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 10_000e6);
        vm.expectRevert(BlockDeskEscrowPQ.OfferNotQuantumGuarded.selector);
        escrow.fillOfferQuantum(offerId, 100e18, address(0), 100e18, 1, deadline, makerPqPk, sig);
        vm.stopPrank();
    }

    function test_PQ_FillOfferQuantum_BearerAndBoundTaker_PartialFillsAndFeeSplit() public {
        uint256 offerId = _createQuantumErc20Offer(200e18, 20_000e6, true, address(0));
        uint64 deadline = uint64(block.timestamp + 1 hours);
        uint256 totalMakerProceeds;
        uint256 totalFees;

        // Fill 1: Bearer authorization (signedTaker == address(0)), taker1 fills 80e18 out of maxFillAmount 100e18
        {
            uint256 fill1 = 80e18;
            bytes32 digest1 = escrow.getQuantumFillDigest(offerId, address(0), 100e18, 1, deadline);
            bytes memory sig1 = _makeValidSig(makerPqPk, digest1);
            assertTrue(escrow.verifyMlDsa65(makerPqPk, sig1, digest1));

            (uint256 buy1, uint256 fee1, uint256 maker1) = escrow.previewFill(offerId, fill1);
            assertEq(buy1, 8000e6);
            assertEq(fee1, 40e6); // 0.50% of 8,000 USDG
            assertEq(maker1, 7960e6);

            vm.startPrank(taker1);
            tokenB.approve(address(escrow), buy1);
            vm.expectEmit(true, true, true, true);
            emit BlockDeskEscrowPQ.QuantumFillVerified(offerId, taker1, makerPqPkHash, 1, digest1);
            escrow.fillOfferQuantum(offerId, fill1, address(0), 100e18, 1, deadline, makerPqPk, sig1);
            vm.stopPrank();

            assertTrue(escrow.usedQuantumNonces(offerId, 1));
            assertEq(tokenA.balanceOf(taker1), fill1);
            assertEq(tokenB.balanceOf(maker), maker1);
            assertEq(tokenB.balanceOf(feeRecipient), fee1);
            assertEq(escrow.getOffer(offerId).remainingSellAmount, 120e18);

            totalMakerProceeds += maker1;
            totalFees += fee1;
        }

        // Fill 2: Bound authorization (signedTaker == taker2), nonce = 2, sweeps remaining 120e18
        {
            uint256 fill2 = 120e18;
            bytes32 digest2 = escrow.getQuantumFillDigest(offerId, taker2, fill2, 2, deadline);
            bytes memory sig2 = _makeValidSig(makerPqPk, digest2);
            (uint256 buy2, uint256 fee2, uint256 maker2Proceeds) = escrow.previewFill(offerId, fill2);

            vm.startPrank(taker2);
            tokenB.approve(address(escrow), buy2);
            vm.expectEmit(true, true, true, true);
            emit BlockDeskEscrowPQ.QuantumFillVerified(offerId, taker2, makerPqPkHash, 2, digest2);
            escrow.fillOfferQuantum(offerId, fill2, taker2, fill2, 2, deadline, makerPqPk, sig2);
            vm.stopPrank();

            assertTrue(escrow.usedQuantumNonces(offerId, 2));
            assertEq(tokenA.balanceOf(taker2), fill2);
            totalMakerProceeds += maker2Proceeds;
            totalFees += fee2;
        }

        assertEq(tokenB.balanceOf(maker), totalMakerProceeds);
        assertEq(tokenB.balanceOf(feeRecipient), totalFees);
        assertEq(escrow.getOffer(offerId).remainingSellAmount, 0);
        assertEq(tokenA.balanceOf(address(escrow)), 0);
    }

    function test_PQ_FillOfferQuantum_NativeOKBSellAndBuy() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);

        // Native OKB sell -> USDG buy with Quantum Guard
        {
            vm.prank(maker);
            uint256 offerOkbSell = escrow.createOfferQuantum{value: 5 ether}(
                address(0), 5 ether, address(tokenB), 500e6, false, address(0), _defaultExpiry(), makerPqPkHash
            );
            bytes32 d1 = escrow.getQuantumFillDigest(offerOkbSell, taker1, 5 ether, 10, deadline);
            bytes memory s1 = _makeValidSig(makerPqPk, d1);

            uint256 taker1OkbBefore = taker1.balance;
            vm.startPrank(taker1);
            tokenB.approve(address(escrow), 500e6);
            escrow.fillOfferQuantum(offerOkbSell, 5 ether, taker1, 5 ether, 10, deadline, makerPqPk, s1);
            vm.stopPrank();
            assertEq(taker1.balance - taker1OkbBefore, 5 ether);
        }

        // ERC-20 sell -> Native OKB buy with Quantum Guard
        {
            vm.startPrank(maker);
            tokenA.approve(address(escrow), 100e18);
            uint256 offerOkbBuy = escrow.createOfferQuantum(
                address(tokenA), 100e18, address(0), 10 ether, false, address(0), _defaultExpiry(), makerPqPkHash
            );
            vm.stopPrank();
            bytes32 d2 = escrow.getQuantumFillDigest(offerOkbBuy, address(0), 100e18, 20, deadline);
            bytes memory s2 = _makeValidSig(makerPqPk, d2);

            uint256 makerOkbBefore = maker.balance;
            uint256 feeOkbBefore = feeRecipient.balance;
            vm.prank(taker2);
            escrow.fillOfferQuantum{value: 10 ether}(
                offerOkbBuy, 100e18, address(0), 100e18, 20, deadline, makerPqPk, s2
            );
            assertEq(tokenA.balanceOf(taker2), 100e18);
            assertEq(feeRecipient.balance - feeOkbBefore, 0.05 ether);
            assertEq(maker.balance - makerOkbBefore, 9.95 ether);
        }
    }

    function test_PQ_ReplayNonce_RevertsWithQuantumNonceUsed() public {
        uint256 offerId = _createQuantumErc20Offer(200e18, 20_000e6, true, address(0));
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 digest = escrow.getQuantumFillDigest(offerId, address(0), 100e18, 7, deadline);
        bytes memory sig = _makeValidSig(makerPqPk, digest);

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 20_000e6);
        escrow.fillOfferQuantum(offerId, 50e18, address(0), 100e18, 7, deadline, makerPqPk, sig);

        // Attempt to replay nonce 7 on the same offer
        vm.expectRevert(BlockDeskEscrowPQ.QuantumNonceUsed.selector);
        escrow.fillOfferQuantum(offerId, 50e18, address(0), 100e18, 7, deadline, makerPqPk, sig);
        vm.stopPrank();
    }

    function test_PQ_WrongPubKeyHash_RevertsWithQuantumKeyHashMismatch() public {
        uint256 offerId = _createQuantumErc20Offer(100e18, 10_000e6, true, address(0));
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 digest = escrow.getQuantumFillDigest(offerId, address(0), 100e18, 1, deadline);
        bytes memory sigForOther = _makeValidSig(otherPqPk, digest);

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 10_000e6);
        vm.expectRevert(BlockDeskEscrowPQ.QuantumKeyHashMismatch.selector);
        escrow.fillOfferQuantum(offerId, 100e18, address(0), 100e18, 1, deadline, otherPqPk, sigForOther);
        vm.stopPrank();
    }

    function test_PQ_InvalidKeyOrSigLength_RevertsAndVerifyReturnsFalse() public {
        uint256 offerId = _createQuantumErc20Offer(100e18, 10_000e6, true, address(0));
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 digest = escrow.getQuantumFillDigest(offerId, address(0), 100e18, 1, deadline);
        bytes memory shortPk = new bytes(100);
        bytes memory shortSig = new bytes(100);
        bytes memory validSig = _makeValidSig(makerPqPk, digest);

        assertFalse(escrow.verifyMlDsa65(shortPk, validSig, digest));
        assertFalse(escrow.verifyMlDsa65(makerPqPk, shortSig, digest));

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 10_000e6);

        vm.expectRevert(BlockDeskEscrowPQ.InvalidQuantumKeyOrSignatureLength.selector);
        escrow.fillOfferQuantum(offerId, 100e18, address(0), 100e18, 1, deadline, shortPk, validSig);

        vm.expectRevert(BlockDeskEscrowPQ.InvalidQuantumKeyOrSignatureLength.selector);
        escrow.fillOfferQuantum(offerId, 100e18, address(0), 100e18, 1, deadline, makerPqPk, shortSig);
        vm.stopPrank();
    }

    function test_PQ_TamperedSignature_RevertsWithInvalidQuantumSignature() public {
        uint256 offerId = _createQuantumErc20Offer(100e18, 10_000e6, true, address(0));
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 digest = escrow.getQuantumFillDigest(offerId, address(0), 100e18, 1, deadline);
        bytes memory tamperedSig = _makeValidSig(makerPqPk, digest);
        tamperedSig[0] = bytes1(uint8(tamperedSig[0]) ^ 0xFF); // Flip bits in signature tag

        assertFalse(escrow.verifyMlDsa65(makerPqPk, tamperedSig, digest));

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 10_000e6);
        vm.expectRevert(BlockDeskEscrowPQ.InvalidQuantumSignature.selector);
        escrow.fillOfferQuantum(offerId, 100e18, address(0), 100e18, 1, deadline, makerPqPk, tamperedSig);
        vm.stopPrank();
    }

    function test_PQ_ExpiredSigDeadline_RevertsWithQuantumSignatureExpired() public {
        uint256 offerId = _createQuantumErc20Offer(100e18, 10_000e6, true, address(0));
        uint64 deadline = uint64(vm.getBlockTimestamp() + 10 minutes);

        bytes32 digest = escrow.getQuantumFillDigest(offerId, address(0), 100e18, 1, deadline);
        bytes memory sig = _makeValidSig(makerPqPk, digest);

        vm.warp(deadline + 1);
        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 10_000e6);
        vm.expectRevert(BlockDeskEscrowPQ.QuantumSignatureExpired.selector);
        escrow.fillOfferQuantum(offerId, 100e18, address(0), 100e18, 1, deadline, makerPqPk, sig);
        vm.stopPrank();
    }

    function test_PQ_ExceedsMaxFillAmount_RevertsWithExceedsSignedFillLimit() public {
        uint256 offerId = _createQuantumErc20Offer(100e18, 10_000e6, true, address(0));
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 digest = escrow.getQuantumFillDigest(offerId, address(0), 40e18, 1, deadline);
        bytes memory sig = _makeValidSig(makerPqPk, digest);

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 10_000e6);
        vm.expectRevert(BlockDeskEscrowPQ.ExceedsSignedFillLimit.selector);
        escrow.fillOfferQuantum(offerId, 41e18, address(0), 40e18, 1, deadline, makerPqPk, sig);
        vm.stopPrank();
    }

    function test_PQ_WrongCallerForBoundSignedTaker_RevertsWithUnauthorizedQuantumTaker() public {
        uint256 offerId = _createQuantumErc20Offer(100e18, 10_000e6, true, address(0));
        uint64 deadline = uint64(block.timestamp + 1 hours);

        bytes32 digest = escrow.getQuantumFillDigest(offerId, taker1, 100e18, 1, deadline);
        bytes memory sig = _makeValidSig(makerPqPk, digest);

        vm.startPrank(stranger);
        tokenB.approve(address(escrow), 10_000e6);
        vm.expectRevert(BlockDeskEscrowPQ.UnauthorizedQuantumTaker.selector);
        escrow.fillOfferQuantum(offerId, 100e18, taker1, 100e18, 1, deadline, makerPqPk, sig);
        vm.stopPrank();
    }

    function test_PQ_MakerCancelDirectlyWithoutPQKey_Refunds100PercentZeroFee() public {
        uint256 sellAmt = 250e18;
        uint256 offerId = _createQuantumErc20Offer(sellAmt, 25_000e6, true, address(0));

        // Even after expiry, maker cancels directly without needing PQ key -> 100% refund, 0% fee
        vm.warp(vm.getBlockTimestamp() + DEFAULT_DURATION + 1);

        uint256 makerBefore = tokenA.balanceOf(maker);
        uint256 feeBefore = tokenA.balanceOf(feeRecipient);

        vm.prank(maker);
        vm.expectEmit(true, false, false, true);
        emit BlockDeskEscrowPQ.OfferCancelled(offerId, sellAmt);
        escrow.cancelOffer(offerId);

        assertEq(tokenA.balanceOf(maker) - makerBefore, sellAmt);
        assertEq(tokenA.balanceOf(feeRecipient), feeBefore);
        assertEq(tokenA.balanceOf(address(escrow)), 0);
        assertTrue(escrow.getOffer(offerId).cancelled);
    }

    // =========================================================================
    // PART B: CORE V1 INVARIANTS ON BlockDeskEscrowPQ
    // =========================================================================

    function test_V1_ConstructorAndTwoStepFeeRecipientRotation() public {
        vm.expectRevert(BlockDeskEscrowPQ.InvalidFeeRecipient.selector);
        new BlockDeskEscrowPQ(address(0));

        vm.prank(stranger);
        vm.expectRevert(BlockDeskEscrowPQ.Unauthorized.selector);
        escrow.proposeFeeRecipient(newFeeRecipient);

        vm.prank(feeRecipient);
        escrow.proposeFeeRecipient(newFeeRecipient);
        assertEq(escrow.pendingFeeRecipient(), newFeeRecipient);

        vm.prank(newFeeRecipient);
        escrow.acceptFeeRecipient();
        assertEq(escrow.feeRecipient(), newFeeRecipient);
        assertEq(escrow.pendingFeeRecipient(), address(0));
    }

    function test_V1_FullAndPartialFills_CeilingMath_DisallowedPartial() public {
        // Non-partial offer reverts on partial fill
        vm.startPrank(maker);
        tokenA.approve(address(escrow), 400e18);
        uint256 aonId =
            escrow.createOffer(address(tokenA), 100e18, address(tokenB), 10_000e6, false, address(0), _defaultExpiry());
        uint256 partialId = escrow.createOffer(
            address(tokenA), 300e18, address(tokenB), 100_000e6 + 1, true, address(0), _defaultExpiry()
        );
        vm.stopPrank();

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 200_000e6);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrowPQ.PartialFillNotAllowed.selector, aonId));
        escrow.fillOffer(aonId, 50e18);
        escrow.fillOffer(aonId, 100e18);
        vm.stopPrank();
        assertEq(escrow.getOffer(aonId).remainingSellAmount, 0);

        // Partial ceiling check: 100e18 of 300e18 for 100_000_000_001 -> ceil = 33_333_333_334
        (uint256 buy1, uint256 fee1, uint256 maker1) = escrow.previewFill(partialId, 100e18);
        assertEq(buy1, Math.mulDiv(100e18, 100_000e6 + 1, 300e18, Math.Rounding.Ceil));
        assertEq(buy1, 33_333_333_334);
        assertEq(fee1, (buy1 * 50) / 10_000);
        assertEq(maker1, buy1 - fee1);

        vm.prank(taker1);
        escrow.fillOffer(partialId, 100e18);
        assertEq(escrow.getOffer(partialId).remainingSellAmount, 200e18);
    }

    function test_V1_NativeOKB_SellAndBuy_PrivateTaker_Expiry() public {
        uint64 expiry = uint64(vm.getBlockTimestamp() + 1 hours);

        // Private native OKB sell
        vm.prank(maker);
        uint256 okbSellId =
            escrow.createOffer{value: 6 ether}(address(0), 6 ether, address(tokenB), 600e6, true, taker1, expiry);

        vm.startPrank(stranger);
        tokenB.approve(address(escrow), 600e6);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrowPQ.UnauthorizedTaker.selector, okbSellId));
        escrow.fillOffer(okbSellId, 2 ether);
        vm.stopPrank();

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), 600e6);
        escrow.fillOffer(okbSellId, 2 ether);
        vm.stopPrank();
        assertEq(escrow.getOffer(okbSellId).remainingSellAmount, 4 ether);

        // Past expiry: fill reverts, maker cancel refunds 4 OKB with 0% fee
        vm.warp(expiry + 1);
        vm.prank(taker1);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrowPQ.OfferExpired.selector, okbSellId));
        escrow.fillOffer(okbSellId, 1 ether);

        uint256 makerOkbBefore = maker.balance;
        vm.prank(maker);
        escrow.cancelOffer(okbSellId);
        assertEq(maker.balance - makerOkbBefore, 4 ether);
    }

    function test_V1_FeeOnTransfer_SellAndBuy_ZeroInsolvency() public {
        uint64 expiry = _defaultExpiry();

        vm.startPrank(maker);
        fotSellToken.approve(address(escrow), 10_000e18);
        uint256 offer1 = escrow.createOffer(
            address(fotSellToken), 10_000e18, address(fotBuyToken), 5000e18, true, address(0), expiry
        );
        vm.stopPrank();
        assertEq(escrow.getOffer(offer1).initialSellAmount, 9800e18);

        vm.startPrank(taker1);
        fotBuyToken.approve(address(escrow), 10_000e18);
        uint256 offer2 =
            escrow.createOffer(address(fotBuyToken), 10_000e18, address(tokenB), 1000e6, false, address(0), expiry);
        vm.stopPrank();
        uint256 offer2Escrowed = escrow.getOffer(offer2).initialSellAmount;
        assertEq(offer2Escrowed, 9700e18);

        vm.startPrank(taker2);
        fotBuyToken.approve(address(escrow), 5000e18);
        escrow.fillOffer(offer1, 9800e18);
        vm.stopPrank();

        // Offer2's escrowed FoT buyToken is completely untouched
        assertEq(fotSellToken.balanceOf(address(escrow)), 0);
        assertEq(fotBuyToken.balanceOf(address(escrow)), offer2Escrowed);

        vm.prank(taker1);
        escrow.cancelOffer(offer2);
        assertEq(fotBuyToken.balanceOf(address(escrow)), 0);
    }

    function test_V1_ReentrancyGuards_TakerAndMaker() public {
        vm.prank(maker);
        uint256 okbOffer = escrow.createOffer{value: 10 ether}(
            address(0), 10 ether, address(tokenB), 1000e6, true, address(0), _defaultExpiry()
        );

        ReentrantTakerPQ attacker = new ReentrantTakerPQ(escrow);
        tokenB.mint(address(attacker), 1000e6);
        vm.prank(address(attacker));
        tokenB.approve(address(escrow), 1000e6);

        vm.expectRevert(
            abi.encodeWithSelector(BlockDeskEscrowPQ.NativeTransferFailed.selector, address(attacker), 5 ether)
        );
        attacker.attackFill(okbOffer, 5 ether, 5 ether);
        assertEq(escrow.getOffer(okbOffer).remainingSellAmount, 10 ether);

        ReentrantMakerPQ maliciousMaker = new ReentrantMakerPQ(escrow);
        tokenA.mint(address(maliciousMaker), 100e18);
        uint256 buyOkbOffer = maliciousMaker.createNativeBuyOffer(tokenA, 100e18, 10 ether, true, _defaultExpiry());
        maliciousMaker.setSwallowRevert(true);

        vm.prank(taker1);
        escrow.fillOffer{value: 5 ether}(buyOkbOffer, 50e18);
        assertTrue(maliciousMaker.attemptedReentry());
        assertEq(bytes4(maliciousMaker.lastRevertData()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertFalse(escrow.getOffer(buyOkbOffer).cancelled);
    }

    function test_V1_PaginationHelpers() public {
        (BlockDeskEscrowPQ.Offer[] memory emptyRecent, uint256 total0) = escrow.getRecentOffers(10);
        assertEq(emptyRecent.length, 0);
        assertEq(total0, 0);

        vm.startPrank(maker);
        tokenA.approve(address(escrow), 300e18);
        escrow.createOffer(address(tokenA), 100e18, address(tokenB), 1000e6, true, address(0), _defaultExpiry());
        escrow.createOfferQuantum(
            address(tokenA), 100e18, address(tokenB), 2000e6, true, address(0), _defaultExpiry(), makerPqPkHash
        );
        escrow.createOffer(address(tokenA), 100e18, address(tokenB), 3000e6, true, address(0), _defaultExpiry());
        vm.stopPrank();

        (BlockDeskEscrowPQ.Offer[] memory recent, uint256 total3) = escrow.getRecentOffers(2);
        assertEq(total3, 3);
        assertEq(recent.length, 2);
        assertEq(recent[0].id, 3);
        assertEq(recent[1].id, 2);
        assertEq(recent[1].pqPubKeyHash, makerPqPkHash);

        (BlockDeskEscrowPQ.Offer[] memory asc,) = escrow.getOffers(0, 2);
        assertEq(asc.length, 2);
        assertEq(asc[0].id, 1);
        assertEq(asc[1].id, 2);
    }

    function testFuzz_PQ_And_Standard_FeeAndSolvencyInvariants(
        uint128 rawSellAmount,
        uint128 rawBuyAmount,
        uint128 rawFill1,
        bool isQuantum
    ) public {
        uint256 sellAmount = bound(uint256(rawSellAmount), 2, 1e30);
        uint256 buyAmount = bound(uint256(rawBuyAmount), 1, 1e30);
        uint256 fill1 = bound(uint256(rawFill1), 1, sellAmount);

        MockERC20PQ fSell = new MockERC20PQ("FuzzSellPQ", "FSPQ", 18);
        MockERC20PQ fBuy = new MockERC20PQ("FuzzBuyPQ", "FBPQ", 18);

        fSell.mint(maker, sellAmount);
        fBuy.mint(taker1, buyAmount * 2 + 2);

        vm.startPrank(maker);
        fSell.approve(address(escrow), sellAmount);
        uint256 offerId = isQuantum
            ? escrow.createOfferQuantum(
                address(fSell), sellAmount, address(fBuy), buyAmount, true, address(0), _defaultExpiry(), makerPqPkHash
            )
            : escrow.createOffer(
                address(fSell), sellAmount, address(fBuy), buyAmount, true, address(0), _defaultExpiry()
            );
        vm.stopPrank();

        (uint256 buy1, uint256 fee1, uint256 makerProceeds1) = escrow.previewFill(offerId, fill1);
        assertEq(makerProceeds1 + fee1, buy1);

        vm.startPrank(taker1);
        fBuy.approve(address(escrow), buy1);
        if (isQuantum) {
            uint64 deadline = uint64(block.timestamp + 1 hours);
            bytes32 digest = escrow.getQuantumFillDigest(offerId, taker1, fill1, 1, deadline);
            bytes memory sig = _makeValidSig(makerPqPk, digest);
            escrow.fillOfferQuantum(offerId, fill1, taker1, fill1, 1, deadline, makerPqPk, sig);
        } else {
            escrow.fillOffer(offerId, fill1);
        }
        vm.stopPrank();

        assertEq(fSell.balanceOf(taker1), fill1);
        assertEq(fBuy.balanceOf(maker), makerProceeds1);
        assertEq(fBuy.balanceOf(feeRecipient), fee1);
        assertEq(fBuy.balanceOf(address(escrow)), 0);
        assertEq(fSell.balanceOf(address(escrow)), sellAmount - fill1);
    }
}
