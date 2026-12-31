// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {BlockDeskEscrow} from "../src/BlockDeskEscrow.sol";

// -----------------------------------------------------------------------------
// Mock Contracts for Testing
// -----------------------------------------------------------------------------

contract MockERC20 is ERC20 {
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

/// @notice Fee-on-transfer ERC-20 mock that burns `feeBps` on every transfer/transferFrom.
contract MockFeeOnTransferERC20 is ERC20 {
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

/// @notice Malicious taker that attempts to reenter `fillOffer` upon receiving native OKB sell proceeds.
contract ReentrantTaker {
    BlockDeskEscrow public immutable escrow;
    uint256 public targetOfferId;
    uint256 public reentryFillAmount;
    bool public attemptedReentry;
    bool public reentrySucceeded;

    constructor(BlockDeskEscrow escrow_) {
        escrow = escrow_;
    }

    function attackFill(uint256 offerId, uint256 fillAmount, uint256 reentryAmount) external {
        targetOfferId = offerId;
        reentryFillAmount = reentryAmount;
        attemptedReentry = false;
        reentrySucceeded = false;
        escrow.fillOffer(offerId, fillAmount);
    }

    receive() external payable {
        if (!attemptedReentry) {
            attemptedReentry = true;
            // Direct call propagates ReentrancyGuardReentrantCall, causing NativeTransferFailed in escrow.
            escrow.fillOffer(targetOfferId, reentryFillAmount);
            reentrySucceeded = true;
        }
    }
}

/// @notice Malicious maker that attempts to reenter `cancelOffer` upon receiving native OKB buy proceeds.
contract ReentrantMaker {
    BlockDeskEscrow public immutable escrow;
    uint256 public targetOfferId;
    bool public attemptedReentry;
    bool public swallowRevert;
    bytes public lastRevertData;

    constructor(BlockDeskEscrow escrow_) {
        escrow = escrow_;
    }

    function createNativeBuyOffer(
        MockERC20 sellToken,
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
// Test Suite
// -----------------------------------------------------------------------------

contract BlockDeskEscrowTest is Test {
    BlockDeskEscrow internal escrow;
    MockERC20 internal tokenA; // 18 decimals (e.g., WETH / project token)
    MockERC20 internal tokenB; // 6 decimals (e.g., USDT)
    MockFeeOnTransferERC20 internal fotSellToken;
    MockFeeOnTransferERC20 internal fotBuyToken;

    address internal feeRecipient = makeAddr("feeRecipient");
    address internal newFeeRecipient = makeAddr("newFeeRecipient");
    address internal maker = makeAddr("maker");
    address internal maker2 = makeAddr("maker2");
    address internal taker1 = makeAddr("taker1");
    address internal taker2 = makeAddr("taker2");
    address internal stranger = makeAddr("stranger");
    address internal taxSink = makeAddr("taxSink");

    uint64 internal constant DEFAULT_DURATION = 7 days;

    function setUp() public {
        escrow = new BlockDeskEscrow(feeRecipient);
        tokenA = new MockERC20("Token A", "TKA", 18);
        tokenB = new MockERC20("Tether USD", "USDT", 6);
        fotSellToken = new MockFeeOnTransferERC20("FoT Sell", "FOTS", 200, taxSink); // 2% transfer tax
        fotBuyToken = new MockFeeOnTransferERC20("FoT Buy", "FOTB", 300, taxSink); // 3% transfer tax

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
    }

    function _defaultExpiry() internal view returns (uint64) {
        return uint64(block.timestamp + DEFAULT_DURATION);
    }

    // -------------------------------------------------------------------------
    // 0. Constructor, Validation & 2-Step Fee Recipient Rotation
    // -------------------------------------------------------------------------

    function test_ConstructorRejectsZeroFeeRecipient() public {
        vm.expectRevert(BlockDeskEscrow.InvalidFeeRecipient.selector);
        new BlockDeskEscrow(address(0));
    }

    function test_TwoStepFeeRecipientRotation() public {
        // Non-recipient cannot propose
        vm.prank(stranger);
        vm.expectRevert(BlockDeskEscrow.Unauthorized.selector);
        escrow.proposeFeeRecipient(newFeeRecipient);

        // Cannot propose address(0)
        vm.prank(feeRecipient);
        vm.expectRevert(BlockDeskEscrow.InvalidFeeRecipient.selector);
        escrow.proposeFeeRecipient(address(0));

        // Propose new recipient
        vm.prank(feeRecipient);
        vm.expectEmit(true, true, false, false);
        emit BlockDeskEscrow.FeeRecipientProposed(feeRecipient, newFeeRecipient);
        escrow.proposeFeeRecipient(newFeeRecipient);
        assertEq(escrow.pendingFeeRecipient(), newFeeRecipient);
        assertEq(escrow.feeRecipient(), feeRecipient);

        // Non-pending cannot accept
        vm.prank(feeRecipient);
        vm.expectRevert(BlockDeskEscrow.Unauthorized.selector);
        escrow.acceptFeeRecipient();

        // Pending accepts
        vm.prank(newFeeRecipient);
        vm.expectEmit(true, true, false, false);
        emit BlockDeskEscrow.FeeRecipientUpdated(feeRecipient, newFeeRecipient);
        escrow.acceptFeeRecipient();

        assertEq(escrow.feeRecipient(), newFeeRecipient);
        assertEq(escrow.pendingFeeRecipient(), address(0));

        // Old recipient can no longer propose
        vm.prank(feeRecipient);
        vm.expectRevert(BlockDeskEscrow.Unauthorized.selector);
        escrow.proposeFeeRecipient(stranger);
    }

    function test_CreateOfferValidationReverts() public {
        uint64 expiry = _defaultExpiry();

        // Same token (ERC-20 == ERC-20)
        vm.prank(maker);
        vm.expectRevert(BlockDeskEscrow.SameToken.selector);
        escrow.createOffer(address(tokenA), 100e18, address(tokenA), 100e18, true, address(0), expiry);

        // Same token (native OKB == native OKB)
        vm.prank(maker);
        vm.expectRevert(BlockDeskEscrow.SameToken.selector);
        escrow.createOffer{value: 1 ether}(address(0), 1 ether, address(0), 1 ether, true, address(0), expiry);

        // Zero sell amount
        vm.prank(maker);
        vm.expectRevert(BlockDeskEscrow.ZeroAmount.selector);
        escrow.createOffer(address(tokenA), 0, address(tokenB), 100e6, true, address(0), expiry);

        // Zero buy amount
        vm.prank(maker);
        vm.expectRevert(BlockDeskEscrow.ZeroAmount.selector);
        escrow.createOffer(address(tokenA), 100e18, address(tokenB), 0, true, address(0), expiry);

        // Expiry <= block.timestamp
        vm.prank(maker);
        vm.expectRevert(BlockDeskEscrow.InvalidExpiry.selector);
        escrow.createOffer(address(tokenA), 100e18, address(tokenB), 100e6, true, address(0), uint64(block.timestamp));

        // Non-zero msg.value with ERC-20 sell token
        vm.startPrank(maker);
        tokenA.approve(address(escrow), 100e18);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.InvalidMsgValue.selector, 0, 1 ether));
        escrow.createOffer{value: 1 ether}(address(tokenA), 100e18, address(tokenB), 100e6, true, address(0), expiry);
        vm.stopPrank();
    }

    // -------------------------------------------------------------------------
    // 1. Full Fill: ERC-20 Sell -> ERC-20 Buy (Exact 50 bps Fee Split)
    // -------------------------------------------------------------------------

    function test_FullFill_ERC20ToERC20_ExactFeeSplit() public {
        uint256 sellAmt = 500e18;
        uint256 buyAmt = 100_000e6; // 100,000 USDT
        uint64 expiry = _defaultExpiry();

        vm.startPrank(maker);
        tokenA.approve(address(escrow), sellAmt);
        uint256 offerId =
            escrow.createOffer(address(tokenA), sellAmt, address(tokenB), buyAmt, false, address(0), expiry);
        vm.stopPrank();

        assertEq(offerId, 1);
        assertEq(escrow.nextOfferId(), 2);
        assertEq(tokenA.balanceOf(address(escrow)), sellAmt);

        (uint256 buyRequired, uint256 expectedFee, uint256 expectedMakerProceeds) = escrow.previewFill(offerId, sellAmt);
        assertEq(buyRequired, buyAmt);
        assertEq(expectedFee, 500e6); // 0.50% of 100,000 USDT = 500 USDT
        assertEq(expectedMakerProceeds, 99_500e6);

        uint256 makerBuyBefore = tokenB.balanceOf(maker);
        uint256 feeBefore = tokenB.balanceOf(feeRecipient);
        uint256 takerSellBefore = tokenA.balanceOf(taker1);
        uint256 takerBuyBefore = tokenB.balanceOf(taker1);

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), buyRequired);
        vm.expectEmit(true, true, false, true);
        emit BlockDeskEscrow.OfferFilled(offerId, taker1, sellAmt, buyAmt, expectedFee, 0);
        escrow.fillOffer(offerId, sellAmt);
        vm.stopPrank();

        assertEq(tokenA.balanceOf(address(escrow)), 0);
        assertEq(tokenB.balanceOf(address(escrow)), 0);
        assertEq(tokenA.balanceOf(taker1) - takerSellBefore, sellAmt);
        assertEq(takerBuyBefore - tokenB.balanceOf(taker1), buyAmt);
        assertEq(tokenB.balanceOf(maker) - makerBuyBefore, expectedMakerProceeds);
        assertEq(tokenB.balanceOf(feeRecipient) - feeBefore, expectedFee);

        BlockDeskEscrow.Offer memory offer = escrow.getOffer(offerId);
        assertEq(offer.remainingSellAmount, 0);
        assertEq(offer.totalBuyFilled, buyAmt);
        assertFalse(offer.cancelled);

        // Second fill attempt reverts with OfferAlreadyFilled
        vm.prank(taker2);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.OfferAlreadyFilled.selector, offerId));
        escrow.fillOffer(offerId, 1);
    }

    // -------------------------------------------------------------------------
    // 2. Partial Fills Across Multiple Takers + Ceiling Rounding Math
    // -------------------------------------------------------------------------

    function test_PartialFills_MultipleTakers_CeilingRounding() public {
        uint256 sellAmt = 300e18;
        uint256 buyAmt = 100_000e6 + 1; // 100,000.000001 USDT (not divisible by 3)

        vm.startPrank(maker);
        tokenA.approve(address(escrow), sellAmt);
        uint256 offerId =
            escrow.createOffer(address(tokenA), sellAmt, address(tokenB), buyAmt, true, address(0), _defaultExpiry());
        vm.stopPrank();

        uint256 totalBuyPaid;
        uint256 totalMakerProceeds;
        uint256 totalFees;

        // Fill 1: taker1 fills 100e18 (1/3 of offer)
        {
            uint256 fill1 = 100e18;
            (uint256 buy1, uint256 fee1, uint256 makerProceeds1) = escrow.previewFill(offerId, fill1);
            assertEq(buy1, Math.mulDiv(fill1, buyAmt, sellAmt, Math.Rounding.Ceil));
            assertEq(buy1, 33_333_333_334); // ceil(100_000_000_001 / 3) = 33_333_333_334
            assertEq(fee1, (buy1 * 50) / 10_000);
            assertEq(makerProceeds1, buy1 - fee1);

            vm.startPrank(taker1);
            tokenB.approve(address(escrow), buy1);
            escrow.fillOffer(offerId, fill1);
            vm.stopPrank();

            assertEq(tokenA.balanceOf(taker1), fill1);
            assertEq(tokenB.balanceOf(maker), makerProceeds1);
            assertEq(tokenB.balanceOf(feeRecipient), fee1);
            assertEq(escrow.getOffer(offerId).remainingSellAmount, 200e18);

            totalBuyPaid += buy1;
            totalMakerProceeds += makerProceeds1;
            totalFees += fee1;
        }

        // Fill 2: taker2 fills 1 wei (dust fill MUST still cost >= 1 quote unit due to Ceil!)
        {
            uint256 fill2 = 1;
            (uint256 buy2, uint256 fee2, uint256 makerProceeds2) = escrow.previewFill(offerId, fill2);
            assertEq(buy2, 1); // never rounds down to 0
            assertEq(fee2, 0); // 1 * 50 / 10_000 == 0
            assertEq(makerProceeds2, 1);

            vm.startPrank(taker2);
            tokenB.approve(address(escrow), buy2);
            escrow.fillOffer(offerId, fill2);
            vm.stopPrank();

            assertEq(escrow.getOffer(offerId).remainingSellAmount, 200e18 - 1);

            totalBuyPaid += buy2;
            totalMakerProceeds += makerProceeds2;
            totalFees += fee2;
        }

        // Fill 3: taker2 sweeps the exact remaining amount
        {
            uint256 fill3 = escrow.getOffer(offerId).remainingSellAmount;
            (uint256 buy3, uint256 fee3, uint256 makerProceeds3) = escrow.previewFill(offerId, fill3);

            vm.startPrank(taker2);
            tokenB.approve(address(escrow), buy3);
            escrow.fillOffer(offerId, fill3);
            vm.stopPrank();

            totalBuyPaid += buy3;
            totalMakerProceeds += makerProceeds3;
            totalFees += fee3;
        }

        BlockDeskEscrow.Offer memory finalOffer = escrow.getOffer(offerId);
        assertEq(finalOffer.remainingSellAmount, 0);
        assertEq(finalOffer.totalBuyFilled, totalBuyPaid);
        assertEq(tokenA.balanceOf(address(escrow)), 0);
        assertEq(tokenB.balanceOf(address(escrow)), 0);
        assertEq(tokenA.balanceOf(taker1) + tokenA.balanceOf(taker2), sellAmt);
        assertEq(tokenB.balanceOf(maker), totalMakerProceeds);
        assertEq(tokenB.balanceOf(feeRecipient), totalFees);
        assertGe(finalOffer.totalBuyFilled, buyAmt); // Ceiling favors maker
    }

    // -------------------------------------------------------------------------
    // 3. Disallowed Partial Fill Reverts When fillSellAmount < remainingSellAmount
    // -------------------------------------------------------------------------

    function test_DisallowedPartialFill_Reverts() public {
        uint256 sellAmt = 100e18;
        uint256 buyAmt = 10_000e6;

        vm.startPrank(maker);
        tokenA.approve(address(escrow), sellAmt);
        uint256 offerId =
            escrow.createOffer(address(tokenA), sellAmt, address(tokenB), buyAmt, false, address(0), _defaultExpiry());
        vm.stopPrank();

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), buyAmt);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.PartialFillNotAllowed.selector, offerId));
        escrow.fillOffer(offerId, 99e18);
        vm.stopPrank();

        assertEq(escrow.getOffer(offerId).remainingSellAmount, sellAmt);
    }

    // -------------------------------------------------------------------------
    // 4. Native OKB as sellToken (Create + Fill + Cancel Refund)
    // -------------------------------------------------------------------------

    function test_NativeOKB_AsSellToken_CreateFillAndCancel() public {
        uint256 sellOkb = 10 ether;
        uint256 buyUsdt = 500e6;
        uint64 expiry = _defaultExpiry();

        // Wrong msg.value on create reverts
        vm.prank(maker);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.InvalidMsgValue.selector, sellOkb, 9 ether));
        escrow.createOffer{value: 9 ether}(address(0), sellOkb, address(tokenB), buyUsdt, true, address(0), expiry);

        // Valid native OKB offer
        uint256 makerOkbBefore = maker.balance;
        vm.prank(maker);
        uint256 offerId =
            escrow.createOffer{value: sellOkb}(address(0), sellOkb, address(tokenB), buyUsdt, true, address(0), expiry);

        assertEq(address(escrow).balance, sellOkb);
        assertEq(makerOkbBefore - maker.balance, sellOkb);

        // Partial fill of 4 OKB by taker1
        uint256 fill1 = 4 ether;
        (uint256 buy1, uint256 fee1, uint256 maker1) = escrow.previewFill(offerId, fill1);
        uint256 taker1OkbBefore = taker1.balance;

        vm.startPrank(taker1);
        tokenB.approve(address(escrow), buy1);
        // Also ensure passing msg.value when buyToken is ERC-20 reverts
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.InvalidMsgValue.selector, 0, 1 wei));
        escrow.fillOffer{value: 1 wei}(offerId, fill1);

        escrow.fillOffer(offerId, fill1);
        vm.stopPrank();

        assertEq(taker1.balance - taker1OkbBefore, fill1);
        assertEq(tokenB.balanceOf(maker), maker1);
        assertEq(tokenB.balanceOf(feeRecipient), fee1);
        assertEq(address(escrow).balance, 6 ether);

        // Maker cancels remaining 6 OKB -> 100% refund, 0% fee
        uint256 makerOkbPreCancel = maker.balance;
        vm.prank(maker);
        vm.expectEmit(true, false, false, true);
        emit BlockDeskEscrow.OfferCancelled(offerId, 6 ether);
        escrow.cancelOffer(offerId);

        assertEq(maker.balance - makerOkbPreCancel, 6 ether);
        assertEq(address(escrow).balance, 0);
        assertEq(escrow.getOffer(offerId).remainingSellAmount, 0);
        assertTrue(escrow.getOffer(offerId).cancelled);

        // Subsequent fill or cancel reverts
        vm.prank(taker2);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.OfferAlreadyCancelled.selector, offerId));
        escrow.fillOffer(offerId, 1 ether);

        vm.prank(maker);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.OfferAlreadyCancelled.selector, offerId));
        escrow.cancelOffer(offerId);
    }

    // -------------------------------------------------------------------------
    // 5. Native OKB as buyToken (Create + Partial Fill + Wrong msg.value Revert)
    // -------------------------------------------------------------------------

    function test_NativeOKB_AsBuyToken_PartialFillAndWrongValueRevert() public {
        uint256 sellAmt = 200e18;
        uint256 buyOkb = 20 ether;

        vm.startPrank(maker);
        tokenA.approve(address(escrow), sellAmt);
        uint256 offerId =
            escrow.createOffer(address(tokenA), sellAmt, address(0), buyOkb, true, address(0), _defaultExpiry());
        vm.stopPrank();

        uint256 fill1 = 50e18; // 25% => 5 ether OKB required
        (uint256 buy1, uint256 fee1, uint256 maker1) = escrow.previewFill(offerId, fill1);
        assertEq(buy1, 5 ether);
        assertEq(fee1, 0.025 ether); // 0.50% of 5 OKB
        assertEq(maker1, 4.975 ether);

        // Wrong msg.value (too low) reverts
        vm.prank(taker1);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.InvalidMsgValue.selector, buy1, buy1 - 1));
        escrow.fillOffer{value: buy1 - 1}(offerId, fill1);

        // Wrong msg.value (too high) reverts
        vm.prank(taker1);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.InvalidMsgValue.selector, buy1, buy1 + 1));
        escrow.fillOffer{value: buy1 + 1}(offerId, fill1);

        // Exact msg.value succeeds
        uint256 makerOkbBefore = maker.balance;
        uint256 feeOkbBefore = feeRecipient.balance;
        vm.prank(taker1);
        escrow.fillOffer{value: buy1}(offerId, fill1);

        assertEq(tokenA.balanceOf(taker1), fill1);
        assertEq(maker.balance - makerOkbBefore, maker1);
        assertEq(feeRecipient.balance - feeOkbBefore, fee1);
        assertEq(address(escrow).balance, 0);
        assertEq(escrow.getOffer(offerId).remainingSellAmount, 150e18);
        assertEq(escrow.getOffer(offerId).totalBuyFilled, buy1);
    }

    // -------------------------------------------------------------------------
    // 6. Private OTC Deal (taker != address(0))
    // -------------------------------------------------------------------------

    function test_PrivateOTCDeal_OnlyDesignatedTakerCanFill() public {
        uint256 sellAmt = 1000e18;
        uint256 buyAmt = 50_000e6;

        vm.startPrank(maker);
        tokenA.approve(address(escrow), sellAmt);
        uint256 offerId =
            escrow.createOffer(address(tokenA), sellAmt, address(tokenB), buyAmt, false, taker1, _defaultExpiry());
        vm.stopPrank();

        assertEq(escrow.getOffer(offerId).taker, taker1);

        // Unauthorized caller reverts
        vm.startPrank(stranger);
        tokenB.approve(address(escrow), buyAmt);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.UnauthorizedTaker.selector, offerId));
        escrow.fillOffer(offerId, sellAmt);
        vm.stopPrank();

        // Designated taker fills cleanly
        vm.startPrank(taker1);
        tokenB.approve(address(escrow), buyAmt);
        escrow.fillOffer(offerId, sellAmt);
        vm.stopPrank();

        assertEq(tokenA.balanceOf(taker1), sellAmt);
        assertEq(escrow.getOffer(offerId).remainingSellAmount, 0);
    }

    // -------------------------------------------------------------------------
    // 7. Expiry Enforcement & Post-Expiry Maker Cancel (100% Refund, 0% Fee)
    // -------------------------------------------------------------------------

    function test_ExpiryEnforcement_AndPostExpiryCancel() public {
        uint256 sellAmt = 400e18;
        uint256 buyAmt = 40_000e6;
        uint64 expiry = uint64(vm.getBlockTimestamp() + 1 hours);

        vm.startPrank(maker);
        tokenA.approve(address(escrow), sellAmt);
        uint256 offerId =
            escrow.createOffer(address(tokenA), sellAmt, address(tokenB), buyAmt, true, address(0), expiry);
        vm.stopPrank();

        // Filling at exact expiry timestamp (block.timestamp == expiry) is still allowed
        vm.warp(expiry);
        (uint256 buy1,,) = escrow.previewFill(offerId, 100e18);
        vm.startPrank(taker1);
        tokenB.approve(address(escrow), buy1);
        escrow.fillOffer(offerId, 100e18);
        vm.stopPrank();
        assertEq(escrow.getOffer(offerId).remainingSellAmount, 300e18);

        // 1 second past expiry: filling reverts
        vm.warp(expiry + 1);
        vm.startPrank(taker2);
        tokenB.approve(address(escrow), buyAmt);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.OfferExpired.selector, offerId));
        escrow.fillOffer(offerId, 100e18);
        vm.stopPrank();

        // Non-maker cannot cancel even after expiry
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(BlockDeskEscrow.UnauthorizedMaker.selector, offerId));
        escrow.cancelOffer(offerId);

        // Maker cancels after expiry and receives 100% of remaining 300e18 with 0% fee
        uint256 makerBefore = tokenA.balanceOf(maker);
        uint256 feeBefore = tokenA.balanceOf(feeRecipient);
        vm.prank(maker);
        escrow.cancelOffer(offerId);

        assertEq(tokenA.balanceOf(maker) - makerBefore, 300e18);
        assertEq(tokenA.balanceOf(feeRecipient), feeBefore);
        assertEq(tokenA.balanceOf(address(escrow)), 0);
        assertTrue(escrow.getOffer(offerId).cancelled);
    }

    // -------------------------------------------------------------------------
    // 8. Fee-on-Transfer sellToken AND Fee-on-Transfer buyToken Solvency
    // -------------------------------------------------------------------------

    function test_FeeOnTransfer_SellAndBuyTokens_ZeroInsolvencyAcrossMultipleOffers() public {
        uint64 expiry = _defaultExpiry();

        // Offer 1: maker sells 10_000 FoTS (2% FoT => escrow receives 9_800 FoTS) for 5_000 FoTB (3% FoT)
        vm.startPrank(maker);
        fotSellToken.approve(address(escrow), 10_000e18);
        uint256 offer1 = escrow.createOffer(
            address(fotSellToken), 10_000e18, address(fotBuyToken), 5000e18, true, address(0), expiry
        );
        vm.stopPrank();

        assertEq(escrow.getOffer(offer1).initialSellAmount, 9800e18);
        assertEq(escrow.getOffer(offer1).remainingSellAmount, 9800e18);
        assertEq(fotSellToken.balanceOf(address(escrow)), 9800e18);

        // Offer 2: maker2 also escrows 20_000 FoTS (2% FoT => escrow receives 19_600 FoTS) for 10_000 USDT
        vm.startPrank(maker2);
        fotSellToken.approve(address(escrow), 20_000e18);
        uint256 offer2 =
            escrow.createOffer(address(fotSellToken), 20_000e18, address(tokenB), 10_000e6, true, address(0), expiry);
        vm.stopPrank();

        // Offer 3: taker1 (acting as maker) escrows 10_000 FoTB (same token as offer1's buyToken!)
        // to prove FoT buyToken settlement on offer1 NEVER drains offer3's escrowed FoTB!
        vm.startPrank(taker1);
        fotBuyToken.approve(address(escrow), 10_000e18);
        uint256 offer3 =
            escrow.createOffer(address(fotBuyToken), 10_000e18, address(tokenB), 1000e6, false, address(0), expiry);
        vm.stopPrank();
        uint256 offer3Escrowed = escrow.getOffer(offer3).initialSellAmount;
        assertEq(offer3Escrowed, 9700e18); // 3% tax on 10_000

        // Fill offer1 in two halves using FoT buyToken
        uint256 halfSell = 4900e18;
        (uint256 buyReq1,,) = escrow.previewFill(offer1, halfSell);
        assertEq(buyReq1, 2500e18);

        vm.startPrank(taker2);
        fotBuyToken.approve(address(escrow), buyReq1 * 2);
        escrow.fillOffer(offer1, halfSell);
        escrow.fillOffer(offer1, halfSell);
        vm.stopPrank();

        // Offer1 fully filled; each fill delivered 2_500 * 97% = 2_425e18 actualBuyReceived to escrow
        assertEq(escrow.getOffer(offer1).remainingSellAmount, 0);
        assertEq(escrow.getOffer(offer1).totalBuyFilled, 4850e18);

        // Critical solvency check: escrow still holds EXACTLY offer2's FoTS and offer3's FoTB!
        assertEq(fotSellToken.balanceOf(address(escrow)), 19_600e18);
        assertEq(fotBuyToken.balanceOf(address(escrow)), offer3Escrowed);

        // Offer2 and Offer3 can both be cancelled cleanly with zero insolvency!
        vm.prank(maker2);
        escrow.cancelOffer(offer2);
        vm.prank(taker1);
        escrow.cancelOffer(offer3);

        assertEq(fotSellToken.balanceOf(address(escrow)), 0);
        assertEq(fotBuyToken.balanceOf(address(escrow)), 0);
    }

    // -------------------------------------------------------------------------
    // 9. Reentrancy Attack Attempts via Malicious Native-OKB Receivers
    // -------------------------------------------------------------------------

    function test_ReentrancyAttack_MaliciousTaker_RevertsCleanly() public {
        uint256 sellOkb = 10 ether;
        uint256 buyUsdt = 1000e6;

        vm.prank(maker);
        uint256 offerId = escrow.createOffer{value: sellOkb}(
            address(0), sellOkb, address(tokenB), buyUsdt, true, address(0), _defaultExpiry()
        );

        ReentrantTaker attacker = new ReentrantTaker(escrow);
        tokenB.mint(address(attacker), buyUsdt);

        vm.prank(address(attacker));
        tokenB.approve(address(escrow), buyUsdt);

        // Attacker tries to fill 5 OKB and reenter for another 5 OKB inside receive().
        // Reentrant call hits ReentrancyGuardReentrantCall, causing NativeTransferFailed on outer fill.
        vm.expectRevert(
            abi.encodeWithSelector(BlockDeskEscrow.NativeTransferFailed.selector, address(attacker), 5 ether)
        );
        attacker.attackFill(offerId, 5 ether, 5 ether);

        // Escrow state completely untouched
        assertEq(escrow.getOffer(offerId).remainingSellAmount, sellOkb);
        assertEq(address(escrow).balance, sellOkb);
        assertFalse(attacker.reentrySucceeded());
    }

    function test_ReentrancyAttack_MaliciousMaker_BlockedByGuard() public {
        ReentrantMaker maliciousMaker = new ReentrantMaker(escrow);
        tokenA.mint(address(maliciousMaker), 100e18);

        uint256 offerId = maliciousMaker.createNativeBuyOffer(tokenA, 100e18, 10 ether, true, _defaultExpiry());

        // Case A: malicious maker bubbles revert -> outer fill reverts cleanly with NativeTransferFailed
        (uint256 buy1,, uint256 makerProceeds1) = escrow.previewFill(offerId, 50e18);
        vm.prank(taker1);
        vm.expectRevert(
            abi.encodeWithSelector(
                BlockDeskEscrow.NativeTransferFailed.selector, address(maliciousMaker), makerProceeds1
            )
        );
        escrow.fillOffer{value: buy1}(offerId, 50e18);
        assertEq(escrow.getOffer(offerId).remainingSellAmount, 100e18);

        // Case B: malicious maker catches revert -> verify inner call specifically reverted with ReentrancyGuardReentrantCall
        maliciousMaker.setSwallowRevert(true);
        vm.prank(taker1);
        escrow.fillOffer{value: buy1}(offerId, 50e18);

        assertTrue(maliciousMaker.attemptedReentry());
        assertEq(bytes4(maliciousMaker.lastRevertData()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertFalse(escrow.getOffer(offerId).cancelled);
        assertEq(escrow.getOffer(offerId).remainingSellAmount, 50e18);
    }

    // -------------------------------------------------------------------------
    // 10. getRecentOffers & getOffers Pagination Edge Cases
    // -------------------------------------------------------------------------

    function test_PaginationHelpers_EdgeCases() public {
        // 0 offers created
        (BlockDeskEscrow.Offer[] memory recentEmpty, uint256 total0) = escrow.getRecentOffers(10);
        assertEq(recentEmpty.length, 0);
        assertEq(total0, 0);

        (BlockDeskEscrow.Offer[] memory ascEmpty, uint256 total0b) = escrow.getOffers(1, 10);
        assertEq(ascEmpty.length, 0);
        assertEq(total0b, 0);

        // Create 5 offers
        vm.startPrank(maker);
        tokenA.approve(address(escrow), 500e18);
        for (uint256 i = 0; i < 5; ++i) {
            escrow.createOffer(
                address(tokenA), 100e18, address(tokenB), (i + 1) * 1000e6, true, address(0), _defaultExpiry()
            );
        }
        vm.stopPrank();

        // getRecentOffers(0) -> empty
        (BlockDeskEscrow.Offer[] memory recentZero, uint256 total5) = escrow.getRecentOffers(0);
        assertEq(recentZero.length, 0);
        assertEq(total5, 5);

        // getRecentOffers(3) -> [5, 4, 3]
        (BlockDeskEscrow.Offer[] memory recent3, uint256 total5a) = escrow.getRecentOffers(3);
        assertEq(total5a, 5);
        assertEq(recent3.length, 3);
        assertEq(recent3[0].id, 5);
        assertEq(recent3[1].id, 4);
        assertEq(recent3[2].id, 3);

        // getRecentOffers(5) (exact bound) -> [5, 4, 3, 2, 1]
        (BlockDeskEscrow.Offer[] memory recentExact,) = escrow.getRecentOffers(5);
        assertEq(recentExact.length, 5);
        assertEq(recentExact[0].id, 5);
        assertEq(recentExact[4].id, 1);

        // getRecentOffers(100) (count > totalOffers) -> [5, 4, 3, 2, 1]
        (BlockDeskEscrow.Offer[] memory recentMore,) = escrow.getRecentOffers(100);
        assertEq(recentMore.length, 5);
        assertEq(recentMore[0].id, 5);
        assertEq(recentMore[4].id, 1);

        // getOffers(0, 3) -> clamped to startId = 1 => [1, 2, 3]
        (BlockDeskEscrow.Offer[] memory ascClamp0, uint256 total5b) = escrow.getOffers(0, 3);
        assertEq(total5b, 5);
        assertEq(ascClamp0.length, 3);
        assertEq(ascClamp0[0].id, 1);
        assertEq(ascClamp0[1].id, 2);
        assertEq(ascClamp0[2].id, 3);

        // getOffers(4, 10) -> [4, 5]
        (BlockDeskEscrow.Offer[] memory ascTail,) = escrow.getOffers(4, 10);
        assertEq(ascTail.length, 2);
        assertEq(ascTail[0].id, 4);
        assertEq(ascTail[1].id, 5);

        // getOffers(5, 1) -> [5] (exact end bound)
        (BlockDeskEscrow.Offer[] memory ascLast,) = escrow.getOffers(5, 1);
        assertEq(ascLast.length, 1);
        assertEq(ascLast[0].id, 5);

        // getOffers(6, 10) -> out of range => []
        (BlockDeskEscrow.Offer[] memory ascOob, uint256 total5c) = escrow.getOffers(6, 10);
        assertEq(ascOob.length, 0);
        assertEq(total5c, 5);

        // getOffers(1, 0) -> limit 0 => []
        (BlockDeskEscrow.Offer[] memory ascZeroLimit,) = escrow.getOffers(1, 0);
        assertEq(ascZeroLimit.length, 0);

        // getOffers(1, type(uint256).max) -> safe, no overflow
        (BlockDeskEscrow.Offer[] memory ascMaxLimit,) = escrow.getOffers(1, type(uint256).max);
        assertEq(ascMaxLimit.length, 5);
        assertEq(ascMaxLimit[0].id, 1);
        assertEq(ascMaxLimit[4].id, 5);
    }

    // -------------------------------------------------------------------------
    // 11. Fuzz Test: Partial & Full Fills Fee Invariant & Solvency Invariant
    // -------------------------------------------------------------------------

    function testFuzz_PartialAndFullFills_FeeAndSolvencyInvariants(
        uint128 rawSellAmount,
        uint128 rawBuyAmount,
        uint128 rawFill1,
        bool cancelRemainder
    ) public {
        uint256 sellAmount = bound(uint256(rawSellAmount), 2, 1e30);
        uint256 buyAmount = bound(uint256(rawBuyAmount), 1, 1e30);
        uint256 fill1 = bound(uint256(rawFill1), 1, sellAmount);

        MockERC20 fSell = new MockERC20("FuzzSell", "FS", 18);
        MockERC20 fBuy = new MockERC20("FuzzBuy", "FB", 18);

        fSell.mint(maker, sellAmount);
        // Mint generous quote balance to cover ceil rounding across 2 fills
        fBuy.mint(taker1, buyAmount * 2 + 2);
        fBuy.mint(taker2, buyAmount * 2 + 2);

        vm.startPrank(maker);
        fSell.approve(address(escrow), sellAmount);
        uint256 offerId = escrow.createOffer(
            address(fSell), sellAmount, address(fBuy), buyAmount, true, address(0), _defaultExpiry()
        );
        vm.stopPrank();

        assertEq(fSell.balanceOf(address(escrow)), sellAmount);

        // First fill (partial or full)
        (uint256 buy1, uint256 fee1, uint256 makerProceeds1) = escrow.previewFill(offerId, fill1);
        assertGt(buy1, 0);
        assertEq(makerProceeds1 + fee1, buy1);

        vm.startPrank(taker1);
        fBuy.approve(address(escrow), buy1);
        escrow.fillOffer(offerId, fill1);
        vm.stopPrank();

        assertEq(fSell.balanceOf(taker1), fill1);
        assertEq(fBuy.balanceOf(maker), makerProceeds1);
        assertEq(fBuy.balanceOf(feeRecipient), fee1);
        assertEq(fBuy.balanceOf(address(escrow)), 0);
        assertEq(fSell.balanceOf(address(escrow)), sellAmount - fill1);

        uint256 remaining = escrow.getOffer(offerId).remainingSellAmount;
        assertEq(remaining, sellAmount - fill1);

        if (remaining > 0) {
            if (cancelRemainder) {
                vm.prank(maker);
                escrow.cancelOffer(offerId);

                assertEq(fSell.balanceOf(maker), remaining);
                assertEq(fSell.balanceOf(address(escrow)), 0);
                assertEq(fBuy.balanceOf(address(escrow)), 0);
                assertEq(fSell.balanceOf(maker) + fSell.balanceOf(taker1), sellAmount);
            } else {
                (uint256 buy2, uint256 fee2, uint256 makerProceeds2) = escrow.previewFill(offerId, remaining);
                assertGt(buy2, 0);
                assertEq(makerProceeds2 + fee2, buy2);

                vm.startPrank(taker2);
                fBuy.approve(address(escrow), buy2);
                escrow.fillOffer(offerId, remaining);
                vm.stopPrank();

                assertEq(fSell.balanceOf(address(escrow)), 0);
                assertEq(fBuy.balanceOf(address(escrow)), 0);
                assertEq(fSell.balanceOf(taker1) + fSell.balanceOf(taker2), sellAmount);
                assertEq(fBuy.balanceOf(maker), makerProceeds1 + makerProceeds2);
                assertEq(fBuy.balanceOf(feeRecipient), fee1 + fee2);
                assertEq(fBuy.balanceOf(maker) + fBuy.balanceOf(feeRecipient), buy1 + buy2);
                assertGe(buy1 + buy2, buyAmount);
            }
        }
    }
}
