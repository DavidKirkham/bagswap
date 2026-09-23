// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {BagSwapFeeRouter} from "../../src/BagSwapFeeRouter.sol";

interface IPulseErc20 {
    function balanceOf(address account) external view returns (uint256);
}

/// @notice Live PulseChain fork: PLS → HEX through PulseX V2, fee skim + YBAC burn
///         in the same transaction. Run with:
///         PULSE_RPC=https://rpc.pulsechain.com forge test --root contracts --match-path test/fork/* -vv
contract BagSwapFeeRouterForkTest is Test {
    address internal constant TREASURY = 0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5;
    address internal constant YBAC = 0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    address internal constant WPLS = 0xA1077a294dDE1B09bB078844df40758a5D0f9a27;
    address internal constant PULSEX_V2 = 0x165C3410fC91EF562C50559f7d2289fEbed552d9;
    address internal constant PULSEX_V1 = 0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02;
    address internal constant NINEINCH = 0xeB45a3c4aedd0F47F345fB4c8A1802BB5740d725;
    address internal constant SPARK = 0x76C08825b4A675FD6a17A244660BabeB4ADA79d5;
    address internal constant HEX = 0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39;

    function setUp() public {
        vm.createSelectFork(vm.envOr("PULSE_RPC", string("https://rpc.pulsechain.com")));
    }

    function testFork_plsToHex_feeAndBurnInOneTransaction() public {
        address[] memory routers = new address[](4);
        routers[0] = PULSEX_V2;
        routers[1] = PULSEX_V1;
        routers[2] = NINEINCH;
        routers[3] = SPARK;

        BagSwapFeeRouter feeRouter = new BagSwapFeeRouter(address(this), TREASURY, YBAC, DEAD, WPLS, 30, routers);

        uint256 gross = 10_000 ether;
        address user = makeAddr("user");
        vm.deal(user, gross);

        address[] memory path = new address[](2);
        path[0] = WPLS;
        path[1] = HEX;
        address[] memory burnPath = new address[](2);
        burnPath[0] = WPLS;
        burnPath[1] = YBAC;

        uint256 treasuryBefore = TREASURY.balance;
        uint256 deadBefore = IPulseErc20(YBAC).balanceOf(DEAD);
        uint256 hexBefore = IPulseErc20(HEX).balanceOf(user);

        vm.prank(user);
        feeRouter.swapExactETHForTokens{value: gross}(
            BagSwapFeeRouter.Order({
                router: PULSEX_V2,
                amountIn: gross,
                amountOutMin: 1,
                path: path,
                to: user,
                deadline: block.timestamp + 20 minutes,
                burnRouter: PULSEX_V2,
                burnPath: burnPath,
                burnAmountOutMin: 1
            })
        );

        uint256 feeAmount = (gross * 30) / 10_000;
        uint256 treasuryShare = feeAmount - (feeAmount / 2);
        assertEq(TREASURY.balance - treasuryBefore, treasuryShare, "treasury half of 30 bps");
        assertGt(IPulseErc20(YBAC).balanceOf(DEAD), deadBefore, "YBAC minted to dead");
        assertGt(IPulseErc20(HEX).balanceOf(user), hexBefore, "user received HEX");
        assertEq(user.balance, 0, "full msg.value consumed");
        assertEq(address(feeRouter).balance, 0, "router keeps no PLS");
    }
}
