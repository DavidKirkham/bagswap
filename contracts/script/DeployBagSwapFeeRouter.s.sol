// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {BagSwapFeeRouter} from "../src/BagSwapFeeRouter.sol";

/// @notice PulseChain deploy. See contracts/DEPLOY.md.
///         Required env: PRIVATE_KEY, FEE_ROUTER_OWNER.
contract DeployBagSwapFeeRouter is Script {
    address internal constant TREASURY = 0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5;
    address internal constant YBAC = 0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    address internal constant WPLS = 0xA1077a294dDE1B09bB078844df40758a5D0f9a27;

    function run() external returns (BagSwapFeeRouter deployed) {
        address owner = vm.envAddress("FEE_ROUTER_OWNER");
        uint256 key = vm.envUint("PRIVATE_KEY");

        address[] memory routers = new address[](4);
        routers[0] = 0x165C3410fC91EF562C50559f7d2289fEbed552d9; // PulseX V2
        routers[1] = 0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02; // PulseX V1
        routers[2] = 0xeB45a3c4aedd0F47F345fB4c8A1802BB5740d725; // 9inch V2
        routers[3] = 0x76C08825b4A675FD6a17A244660BabeB4ADA79d5; // SparkSwap V2

        vm.startBroadcast(key);
        deployed = new BagSwapFeeRouter(owner, TREASURY, YBAC, DEAD, WPLS, 30, routers);
        vm.stopBroadcast();

        console2.log("BagSwapFeeRouter", address(deployed));
        console2.log("owner", owner);
    }
}
