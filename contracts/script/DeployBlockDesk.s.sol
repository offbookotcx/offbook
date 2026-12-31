// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {BlockDeskEscrow} from "../src/BlockDeskEscrow.sol";

/// @title DeployBlockDesk
/// @notice Deploys BlockDeskEscrow to X Layer Mainnet (196) or any target EVM network.
/// @dev Reads optional `FEE_RECIPIENT` env var (defaults to deployer / `msg.sender` if unset).
contract DeployBlockDesk is Script {
    function run() external returns (BlockDeskEscrow escrow) {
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

        escrow = new BlockDeskEscrow(feeRecipient);
        vm.stopBroadcast();

        console2.log("BlockDeskEscrow deployed at:", address(escrow));
        console2.log("Fee recipient:", escrow.feeRecipient());
        console2.log("Fee BPS:", escrow.FEE_BPS());
    }
}
