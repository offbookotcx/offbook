// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {BlockDeskEscrowPQ} from "../src/BlockDeskEscrowPQ.sol";

/// @title DeployBlockDeskPQ
/// @notice Deploys BlockDeskEscrowPQ (ML-DSA-65 Post-Quantum Settlement Guard) to X Layer Mainnet (196).
/// @dev Reads optional `FEE_RECIPIENT` env var (defaults to deployer / `msg.sender` if unset).
contract DeployBlockDeskPQ is Script {
    function run() external returns (BlockDeskEscrowPQ escrow) {
        uint256 deployerPrivateKey = vm.envOr("PRIVATE_KEY", uint256(0));
        address defaultRecipient = deployerPrivateKey != 0 ? vm.addr(deployerPrivateKey) : msg.sender;
        address feeRecipient = vm.envOr("FEE_RECIPIENT", defaultRecipient);
        if (feeRecipient == address(0)) {
            feeRecipient = defaultRecipient;
        }

        if (deployerPrivateKey != 0) {
            vm.startBroadcast(deployerPrivateKey);
        } else {
            vm.startBroadcast();
        }

        escrow = new BlockDeskEscrowPQ(feeRecipient);
        vm.stopBroadcast();

        console2.log("BlockDeskEscrowPQ deployed at:", address(escrow));
        console2.log("Fee recipient:", escrow.feeRecipient());
        console2.log("Fee BPS:", escrow.FEE_BPS());
        console2.log("ML-DSA-65 precompile:", escrow.ML_DSA_65_PRECOMPILE());
    }
}
