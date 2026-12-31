// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title BlockDeskEscrowPQ
/// @notice Non-custodial atomic P2P OTC escrow on X Layer Mainnet (196) with native FIPS 204 ML-DSA-65
///         Post-Quantum Settlement Guard backed by X Layer's ML-DSA-65 verification precompile.
/// @dev Zero admin access to escrowed funds. No pause, no emergency sweep, no offer override.
///      Makers can always cancel directly via `cancelOffer` (0% fee, 100% refund) so lost PQ keys never trap funds.
contract BlockDeskEscrowPQ is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Flat settlement fee in basis points (0.50%), charged ONLY on filled quote amounts.
    uint16 public constant FEE_BPS = 50;

    /// @notice Basis points denominator (100.00%).
    uint16 public constant BPS_DENOMINATOR = 10_000;

    /// @notice X Layer Mainnet (196) native FIPS 204 ML-DSA-65 verification precompile address.
    address public constant ML_DSA_65_PRECOMPILE = 0x786C617965720000000000000000000000000100;

    /// @notice Exact byte length of an ML-DSA-65 public key.
    uint256 public constant ML_DSA_65_PK_LEN = 1952;

    /// @notice Exact byte length of an ML-DSA-65 signature.
    uint256 public constant ML_DSA_65_SIG_LEN = 3309;

    /// @notice Domain-separated typehash for post-quantum fill authorizations.
    bytes32 public constant QUANTUM_FILL_TYPEHASH = keccak256(
        "BlockDeskQuantumFill(uint256 chainId,address escrow,uint256 offerId,address signedTaker,uint256 maxFillAmount,uint256 nonce,uint64 sigDeadline)"
    );

    /// @notice Immutable-custody offer record. `pqPubKeyHash == bytes32(0)` denotes a standard deal;
    ///         non-zero denotes `keccak256(mlDsa65PublicKey)` for a Quantum-Guarded deal.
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
        bytes32 pqPubKeyHash;
    }

    /// @notice Current recipient of the 0.50% settlement fee.
    address public feeRecipient;

    /// @notice Pending recipient in the 2-step fee recipient rotation.
    address public pendingFeeRecipient;

    /// @notice Next 1-based offer ID to be assigned.
    uint256 public nextOfferId = 1;

    /// @notice Tracks consumed post-quantum fill nonces per offer ID to prevent replay attacks.
    mapping(uint256 offerId => mapping(uint256 nonce => bool)) public usedQuantumNonces;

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

    event QuantumGuardEnabled(uint256 indexed offerId, bytes32 indexed pqPubKeyHash);

    event OfferFilled(
        uint256 indexed offerId,
        address indexed taker,
        uint256 fillSellAmount,
        uint256 buyPaid,
        uint256 feeAmount,
        uint256 remainingSellAmount
    );

    event QuantumFillVerified(
        uint256 indexed offerId, address indexed taker, bytes32 indexed pqPubKeyHash, uint256 nonce, bytes32 digest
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

    // Post-Quantum Guard Errors
    error InvalidQuantumPubKeyHash();
    error QuantumSignatureRequired();
    error OfferNotQuantumGuarded();
    error QuantumSignatureExpired();
    error ExceedsSignedFillLimit();
    error UnauthorizedQuantumTaker();
    error QuantumNonceUsed();
    error InvalidQuantumKeyOrSignatureLength();
    error QuantumKeyHashMismatch();
    error InvalidQuantumSignature();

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
    // Offer Creation (Standard & Quantum-Guarded)
    // -------------------------------------------------------------------------

    /// @notice Escrows `sellToken` to create a standard public or private OTC offer (0% create fee).
    function createOffer(
        address sellToken,
        uint256 sellAmount,
        address buyToken,
        uint256 buyAmount,
        bool allowPartialFill,
        address taker,
        uint64 expiry
    ) external payable nonReentrant returns (uint256 offerId) {
        offerId = _createOffer(sellToken, sellAmount, buyToken, buyAmount, allowPartialFill, taker, expiry, bytes32(0));
    }

    /// @notice Escrows `sellToken` to create an ML-DSA-65 Quantum-Guarded OTC offer (0% create fee).
    /// @param pqPubKeyHash `keccak256(mlDsa65PublicKey)` required to authorize every fill via `fillOfferQuantum`.
    function createOfferQuantum(
        address sellToken,
        uint256 sellAmount,
        address buyToken,
        uint256 buyAmount,
        bool allowPartialFill,
        address taker,
        uint64 expiry,
        bytes32 pqPubKeyHash
    ) external payable nonReentrant returns (uint256 offerId) {
        if (pqPubKeyHash == bytes32(0)) revert InvalidQuantumPubKeyHash();
        offerId =
            _createOffer(sellToken, sellAmount, buyToken, buyAmount, allowPartialFill, taker, expiry, pqPubKeyHash);
    }

    // -------------------------------------------------------------------------
    // Post-Quantum Digest & Precompile Verification Helpers
    // -------------------------------------------------------------------------

    /// @notice Computes the domain-separated 32-byte digest signed by the maker's ML-DSA-65 secret key.
    function getQuantumFillDigest(
        uint256 offerId,
        address signedTaker,
        uint256 maxFillAmount,
        uint256 nonce,
        uint64 sigDeadline
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                QUANTUM_FILL_TYPEHASH,
                block.chainid,
                address(this),
                offerId,
                signedTaker,
                maxFillAmount,
                nonce,
                sigDeadline
            )
        );
    }

    /// @notice Verifies a FIPS 204 ML-DSA-65 signature directly against X Layer's native precompile.
    function verifyMlDsa65(bytes calldata pqPublicKey, bytes calldata pqSignature, bytes32 digest)
        public
        view
        returns (bool)
    {
        if (pqPublicKey.length != ML_DSA_65_PK_LEN || pqSignature.length != ML_DSA_65_SIG_LEN) {
            return false;
        }
        (bool ok, bytes memory ret) =
            ML_DSA_65_PRECOMPILE.staticcall(abi.encodePacked(pqPublicKey, pqSignature, digest));
        return ok && ret.length == 32 && abi.decode(ret, (uint256)) == 1;
    }

    // -------------------------------------------------------------------------
    // Settlement & Cancellation
    // -------------------------------------------------------------------------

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

    /// @notice Atomically fills all or part of a standard (non-quantum) OTC offer.
    /// @dev Reverts with `QuantumSignatureRequired` if the offer has a non-zero `pqPubKeyHash`.
    function fillOffer(uint256 offerId, uint256 fillSellAmount) external payable nonReentrant {
        Offer storage offer = _offers[offerId];
        if (offer.id == 0) revert OfferNotFound(offerId);
        if (offer.pqPubKeyHash != bytes32(0)) revert QuantumSignatureRequired();

        _executeFill(offerId, fillSellAmount);
    }

    /// @notice Atomically fills all or part of a Quantum-Guarded OTC offer after verifying an ML-DSA-65 signature
    ///         via X Layer's native precompile (`0x786c617965720000000000000000000000000100`).
    function fillOfferQuantum(
        uint256 offerId,
        uint256 fillSellAmount,
        address signedTaker,
        uint256 maxFillAmount,
        uint256 nonce,
        uint64 sigDeadline,
        bytes calldata pqPublicKey,
        bytes calldata pqSignature
    ) external payable nonReentrant {
        bytes32 digest = _verifyAndConsumeQuantumAuth(
            offerId, fillSellAmount, signedTaker, maxFillAmount, nonce, sigDeadline, pqPublicKey, pqSignature
        );

        _executeFill(offerId, fillSellAmount);

        emit QuantumFillVerified(offerId, msg.sender, _offers[offerId].pqPubKeyHash, nonce, digest);
    }

    /// @notice Cancels an unfilled or partially filled offer and refunds 100% of remaining sell tokens (0% fee).
    /// @dev Callable directly by the offer maker on BOTH standard and Quantum-Guarded deals (before or after expiry)
    ///      so lost PQ keys can never permanently trap maker funds.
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

    function _createOffer(
        address sellToken,
        uint256 sellAmount,
        address buyToken,
        uint256 buyAmount,
        bool allowPartialFill,
        address taker,
        uint64 expiry,
        bytes32 pqPubKeyHash
    ) internal returns (uint256 offerId) {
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
            cancelled: false,
            pqPubKeyHash: pqPubKeyHash
        });

        emit OfferCreated(
            offerId, msg.sender, taker, sellToken, buyToken, actualSell, buyAmount, allowPartialFill, expiry
        );

        if (pqPubKeyHash != bytes32(0)) {
            emit QuantumGuardEnabled(offerId, pqPubKeyHash);
        }
    }

    function _verifyAndConsumeQuantumAuth(
        uint256 offerId,
        uint256 fillSellAmount,
        address signedTaker,
        uint256 maxFillAmount,
        uint256 nonce,
        uint64 sigDeadline,
        bytes calldata pqPublicKey,
        bytes calldata pqSignature
    ) internal returns (bytes32 digest) {
        Offer storage offer = _offers[offerId];
        if (offer.id == 0) revert OfferNotFound(offerId);

        bytes32 expectedHash = offer.pqPubKeyHash;
        if (expectedHash == bytes32(0)) revert OfferNotQuantumGuarded();
        if (block.timestamp > sigDeadline) revert QuantumSignatureExpired();
        if (fillSellAmount > maxFillAmount) revert ExceedsSignedFillLimit();
        if (signedTaker != address(0) && signedTaker != msg.sender) {
            revert UnauthorizedQuantumTaker();
        }
        if (usedQuantumNonces[offerId][nonce]) revert QuantumNonceUsed();
        if (pqPublicKey.length != ML_DSA_65_PK_LEN || pqSignature.length != ML_DSA_65_SIG_LEN) {
            revert InvalidQuantumKeyOrSignatureLength();
        }
        if (keccak256(pqPublicKey) != expectedHash) revert QuantumKeyHashMismatch();

        digest = getQuantumFillDigest(offerId, signedTaker, maxFillAmount, nonce, sigDeadline);
        if (!verifyMlDsa65(pqPublicKey, pqSignature, digest)) {
            revert InvalidQuantumSignature();
        }

        usedQuantumNonces[offerId][nonce] = true;
    }

    function _executeFill(uint256 offerId, uint256 fillSellAmount) internal {
        Offer storage offer = _offers[offerId];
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

    function _transferNative(address to, uint256 amount) internal {
        (bool success,) = payable(to).call{value: amount}("");
        if (!success) revert NativeTransferFailed(to, amount);
    }
}
