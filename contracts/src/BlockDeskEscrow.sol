// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title BlockDeskEscrow
/// @notice Non-custodial atomic P2P OTC escrow supporting native OKB (address(0)) and arbitrary ERC-20 tokens.
/// @dev Zero admin access to escrowed funds. No pause, no emergency sweep, no offer override.
contract BlockDeskEscrow is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Flat settlement fee in basis points (0.50%), charged ONLY on filled quote amounts.
    uint16 public constant FEE_BPS = 50;

    /// @notice Basis points denominator (100.00%).
    uint16 public constant BPS_DENOMINATOR = 10_000;

    /// @notice Immutable-custody offer record.
    struct Offer {
        uint256 id;
        address maker;
        address taker;
        address sellToken;
        address buyToken;
        uint256 initialSellAmount;
        uint256 remainingSellAmount;
        uint256 initialBuyAmount;
        uint256 totalBuyFilled;
        uint64 createdAt;
        uint64 expiry;
        bool allowPartialFill;
        bool cancelled;
    }

    /// @notice Current recipient of the 0.50% settlement fee.
    address public feeRecipient;

    /// @notice Pending recipient in the 2-step fee recipient rotation.
    address public pendingFeeRecipient;

    /// @notice Next 1-based offer ID to be assigned.
    uint256 public nextOfferId = 1;

    /// @dev Storage of offers indexed by 1-based offer ID.
    mapping(uint256 => Offer) private _offers;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event FeeRecipientProposed(address indexed currentRecipient, address indexed pendingRecipient);
    event FeeRecipientUpdated(address indexed previousRecipient, address indexed newRecipient);

    event OfferCreated(
        uint256 indexed offerId,
        address indexed maker,
        address indexed taker,
        address sellToken,
        address buyToken,
        uint256 sellAmount,
        uint256 buyAmount,
        bool allowPartialFill,
        uint64 expiry
    );

    event OfferFilled(
        uint256 indexed offerId,
        address indexed taker,
        uint256 fillSellAmount,
        uint256 buyPaid,
        uint256 feeAmount,
        uint256 remainingSellAmount
    );

    event OfferCancelled(uint256 indexed offerId, uint256 refundAmount);

    // -------------------------------------------------------------------------
    // Errors
    // -------------------------------------------------------------------------

    error InvalidFeeRecipient();
    error Unauthorized();
    error SameToken();
    error ZeroAmount();
    error ZeroReceivedAmount();
    error InvalidExpiry();
    error InvalidMsgValue(uint256 expected, uint256 actual);
    error OfferNotFound(uint256 offerId);
    error OfferAlreadyCancelled(uint256 offerId);
    error OfferAlreadyFilled(uint256 offerId);
    error OfferExpired(uint256 offerId);
    error UnauthorizedTaker(uint256 offerId);
    error UnauthorizedMaker(uint256 offerId);
    error InvalidFillAmount();
    error PartialFillNotAllowed(uint256 offerId);
    error NativeTransferFailed(address to, uint256 amount);

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    constructor(address initialFeeRecipient) {
        if (initialFeeRecipient == address(0)) revert InvalidFeeRecipient();
        feeRecipient = initialFeeRecipient;
        emit FeeRecipientUpdated(address(0), initialFeeRecipient);
    }

    // -------------------------------------------------------------------------
    // 2-Step Fee Recipient Rotation (Zero Access to Escrowed Funds)
    // -------------------------------------------------------------------------

    /// @notice Proposes a new fee recipient. Callable only by the current fee recipient.
    function proposeFeeRecipient(address newFeeRecipient) external {
        if (msg.sender != feeRecipient) revert Unauthorized();
        if (newFeeRecipient == address(0)) revert InvalidFeeRecipient();
        pendingFeeRecipient = newFeeRecipient;
        emit FeeRecipientProposed(feeRecipient, newFeeRecipient);
    }

    /// @notice Accepts a pending fee recipient role. Callable only by `pendingFeeRecipient`.
    function acceptFeeRecipient() external {
        if (msg.sender != pendingFeeRecipient || pendingFeeRecipient == address(0)) {
            revert Unauthorized();
        }
        address previous = feeRecipient;
        feeRecipient = pendingFeeRecipient;
        pendingFeeRecipient = address(0);
        emit FeeRecipientUpdated(previous, feeRecipient);
    }

    // -------------------------------------------------------------------------
    // Core Escrow Functions
    // -------------------------------------------------------------------------

    /// @notice Escrows `sellToken` to create a public (`taker == address(0)`) or private OTC offer.
    /// @dev 0% fee to create. Supports native OKB (`address(0)`) and fee-on-transfer ERC-20 tokens.
    function createOffer(
        address sellToken,
        uint256 sellAmount,
        address buyToken,
        uint256 buyAmount,
        bool allowPartialFill,
        address taker,
        uint64 expiry
    ) external payable nonReentrant returns (uint256 offerId) {
        if (sellToken == buyToken) revert SameToken();
        if (sellAmount == 0 || buyAmount == 0) revert ZeroAmount();
        if (expiry <= block.timestamp) revert InvalidExpiry();

        uint256 actualSell;
        if (sellToken == address(0)) {
            if (msg.value != sellAmount) revert InvalidMsgValue(sellAmount, msg.value);
            actualSell = msg.value;
        } else {
            if (msg.value != 0) revert InvalidMsgValue(0, msg.value);
            uint256 balanceBefore = IERC20(sellToken).balanceOf(address(this));
            IERC20(sellToken).safeTransferFrom(msg.sender, address(this), sellAmount);
            uint256 balanceAfter = IERC20(sellToken).balanceOf(address(this));
            if (balanceAfter <= balanceBefore) revert ZeroReceivedAmount();
            actualSell = balanceAfter - balanceBefore;
        }

        offerId = nextOfferId++;
        _offers[offerId] = Offer({
            id: offerId,
            maker: msg.sender,
            taker: taker,
            sellToken: sellToken,
            buyToken: buyToken,
            initialSellAmount: actualSell,
            remainingSellAmount: actualSell,
            initialBuyAmount: buyAmount,
            totalBuyFilled: 0,
            createdAt: uint64(block.timestamp),
            expiry: expiry,
            allowPartialFill: allowPartialFill,
            cancelled: false
        });

        emit OfferCreated(
            offerId, msg.sender, taker, sellToken, buyToken, actualSell, buyAmount, allowPartialFill, expiry
        );
    }

    /// @notice Previews the quote required, protocol fee, and maker proceeds for a given `fillSellAmount`.
    /// @dev Uses ceiling division so partial fills never round down to 0 quote and never overflow uint256.
    function previewFill(uint256 offerId, uint256 fillSellAmount)
        public
        view
        returns (uint256 buyRequired, uint256 feeAmount, uint256 makerProceeds)
    {
        Offer storage offer = _offers[offerId];
        if (offer.id == 0) revert OfferNotFound(offerId);
        if (fillSellAmount == 0 || fillSellAmount > offer.remainingSellAmount) {
            revert InvalidFillAmount();
        }

        buyRequired = Math.mulDiv(fillSellAmount, offer.initialBuyAmount, offer.initialSellAmount, Math.Rounding.Ceil);
        feeAmount = Math.mulDiv(buyRequired, FEE_BPS, BPS_DENOMINATOR);
        makerProceeds = buyRequired - feeAmount;
    }

    /// @notice Atomically fills all or part of an active OTC offer.
    /// @dev Deducts 0.50% fee from the received quote asset; releases `fillSellAmount` of sell asset to caller.
    function fillOffer(uint256 offerId, uint256 fillSellAmount) external payable nonReentrant {
        Offer storage offer = _offers[offerId];
        if (offer.id == 0) revert OfferNotFound(offerId);
        if (offer.cancelled) revert OfferAlreadyCancelled(offerId);
        if (offer.remainingSellAmount == 0) revert OfferAlreadyFilled(offerId);
        if (block.timestamp > offer.expiry) revert OfferExpired(offerId);
        if (offer.taker != address(0) && msg.sender != offer.taker) {
            revert UnauthorizedTaker(offerId);
        }
        if (fillSellAmount == 0 || fillSellAmount > offer.remainingSellAmount) {
            revert InvalidFillAmount();
        }
        if (!offer.allowPartialFill && fillSellAmount != offer.remainingSellAmount) {
            revert PartialFillNotAllowed(offerId);
        }

        uint256 buyRequired =
            Math.mulDiv(fillSellAmount, offer.initialBuyAmount, offer.initialSellAmount, Math.Rounding.Ceil);
        if (buyRequired == 0) revert ZeroAmount();

        // Effects before external interactions.
        offer.remainingSellAmount -= fillSellAmount;

        address buyToken = offer.buyToken;
        address sellToken = offer.sellToken;
        address maker = offer.maker;
        address recipient = feeRecipient;

        uint256 actualBuyReceived;
        uint256 feeAmount;
        uint256 makerProceeds;

        if (buyToken == address(0)) {
            if (msg.value != buyRequired) revert InvalidMsgValue(buyRequired, msg.value);
            actualBuyReceived = msg.value;
            feeAmount = Math.mulDiv(actualBuyReceived, FEE_BPS, BPS_DENOMINATOR);
            makerProceeds = actualBuyReceived - feeAmount;
            offer.totalBuyFilled += actualBuyReceived;

            _transferNative(maker, makerProceeds);
            if (feeAmount > 0) {
                _transferNative(recipient, feeAmount);
            }
        } else {
            if (msg.value != 0) revert InvalidMsgValue(0, msg.value);
            uint256 balanceBefore = IERC20(buyToken).balanceOf(address(this));
            IERC20(buyToken).safeTransferFrom(msg.sender, address(this), buyRequired);
            uint256 balanceAfter = IERC20(buyToken).balanceOf(address(this));
            if (balanceAfter <= balanceBefore) revert ZeroReceivedAmount();

            actualBuyReceived = balanceAfter - balanceBefore;
            feeAmount = Math.mulDiv(actualBuyReceived, FEE_BPS, BPS_DENOMINATOR);
            makerProceeds = actualBuyReceived - feeAmount;
            offer.totalBuyFilled += actualBuyReceived;

            IERC20(buyToken).safeTransfer(maker, makerProceeds);
            if (feeAmount > 0) {
                IERC20(buyToken).safeTransfer(recipient, feeAmount);
            }
        }

        if (sellToken == address(0)) {
            _transferNative(msg.sender, fillSellAmount);
        } else {
            IERC20(sellToken).safeTransfer(msg.sender, fillSellAmount);
        }

        emit OfferFilled(offerId, msg.sender, fillSellAmount, actualBuyReceived, feeAmount, offer.remainingSellAmount);
    }

    /// @notice Cancels an unfilled or partially filled offer and refunds 100% of remaining sell tokens (0% fee).
    /// @dev Callable only by the offer maker, both before and after expiry.
    function cancelOffer(uint256 offerId) external nonReentrant {
        Offer storage offer = _offers[offerId];
        if (offer.id == 0) revert OfferNotFound(offerId);
        if (msg.sender != offer.maker) revert UnauthorizedMaker(offerId);
        if (offer.cancelled) revert OfferAlreadyCancelled(offerId);

        uint256 refundAmount = offer.remainingSellAmount;
        if (refundAmount == 0) revert OfferAlreadyFilled(offerId);

        offer.remainingSellAmount = 0;
        offer.cancelled = true;
        emit OfferCancelled(offerId, refundAmount);

        if (offer.sellToken == address(0)) {
            _transferNative(offer.maker, refundAmount);
        } else {
            IERC20(offer.sellToken).safeTransfer(offer.maker, refundAmount);
        }
    }

    // -------------------------------------------------------------------------
    // Frontend Single-Call Read Helpers
    // -------------------------------------------------------------------------

    /// @notice Returns the full Offer record for `offerId` (`id == 0` if non-existent).
    function getOffer(uint256 offerId) external view returns (Offer memory) {
        return _offers[offerId];
    }

    /// @notice Returns offers in ascending ID order starting from `startId` (clamped safely to `[1 .. totalOffers]`).
    /// @return offers Slice of offers in ascending order, or empty array if out of range.
    /// @return totalOffers Total number of offers ever created (`nextOfferId - 1`).
    function getOffers(uint256 startId, uint256 limit)
        external
        view
        returns (Offer[] memory offers, uint256 totalOffers)
    {
        totalOffers = nextOfferId - 1;
        if (totalOffers == 0 || limit == 0 || startId > totalOffers) {
            return (new Offer[](0), totalOffers);
        }

        uint256 firstId = startId == 0 ? 1 : startId;
        uint256 available = totalOffers - firstId + 1;
        uint256 resultLen = limit < available ? limit : available;

        offers = new Offer[](resultLen);
        for (uint256 i = 0; i < resultLen; ++i) {
            offers[i] = _offers[firstId + i];
        }
    }

    /// @notice Returns up to `count` most recent offers in newest-first order (`totalOffers` down to `1`).
    /// @return offers Slice of offers in descending ID order.
    /// @return totalOffers Total number of offers ever created (`nextOfferId - 1`).
    function getRecentOffers(uint256 count) external view returns (Offer[] memory offers, uint256 totalOffers) {
        totalOffers = nextOfferId - 1;
        if (totalOffers == 0 || count == 0) {
            return (new Offer[](0), totalOffers);
        }

        uint256 resultLen = count < totalOffers ? count : totalOffers;
        offers = new Offer[](resultLen);
        for (uint256 i = 0; i < resultLen; ++i) {
            offers[i] = _offers[totalOffers - i];
        }
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _transferNative(address to, uint256 amount) internal {
        (bool success,) = payable(to).call{value: amount}("");
        if (!success) revert NativeTransferFailed(to, amount);
    }
}
