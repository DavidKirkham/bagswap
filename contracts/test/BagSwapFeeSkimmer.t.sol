// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {BagSwapFeeSkimmer} from "../src/BagSwapFeeSkimmer.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {MockCallTarget} from "./mocks/MockCallTarget.sol";

contract BagSwapFeeSkimmerTest is Test {
    MockERC20 internal weth;
    MockERC20 internal token;
    MockCallTarget internal diamond;
    BagSwapFeeSkimmer internal skimmer;

    address internal owner;
    address internal treasury;
    address internal user;

    function setUp() public {
        owner = makeAddr("owner");
        treasury = makeAddr("treasury");
        user = makeAddr("user");

        weth = new MockERC20("Wrapped Ether", "WETH", 18);
        token = new MockERC20("Token", "TKN", 18);
        diamond = new MockCallTarget();

        address[] memory targets = new address[](1);
        targets[0] = address(diamond);
        skimmer = new BagSwapFeeSkimmer(owner, treasury, address(weth), 30, targets);

        token.mint(user, 1_000_000 ether);
        vm.deal(user, 1_000 ether);
    }

    function testPreviewFeeMatchesUiSplit_fullToTreasury() public view {
        (uint256 feeAmount, uint256 netAmount) = skimmer.previewFee(10_000 ether);
        assertEq(feeAmount, 30 ether);
        assertEq(netAmount, 9_970 ether);

        (feeAmount, netAmount) = skimmer.previewFee(1000);
        assertEq(feeAmount, 3);
        assertEq(netAmount, 997);

        (feeAmount, netAmount) = skimmer.previewFee(1);
        assertEq(feeAmount, 0);
        assertEq(netAmount, 1);

        (feeAmount, netAmount) = skimmer.previewFee(100);
        assertEq(feeAmount, 0);
        assertEq(netAmount, 100);
    }

    function testConstructorRejectsBadFeeBps() public {
        address[] memory targets = new address[](1);
        targets[0] = address(diamond);
        vm.expectRevert(bytes("FEE_BPS"));
        new BagSwapFeeSkimmer(owner, treasury, address(weth), 29, targets);
    }

    function testExecuteTokens_skimsFullFeeToTreasury() public {
        uint256 gross = 10_000 ether;
        bytes memory data = abi.encodeWithSelector(
            MockCallTarget.pullToken.selector, address(token), address(skimmer), 9_970 ether
        );

        vm.startPrank(user);
        token.approve(address(skimmer), gross);
        skimmer.executeTokens(address(token), gross, address(diamond), address(diamond), data, 0);
        vm.stopPrank();

        assertEq(token.balanceOf(treasury), 30 ether, "100% fee to treasury");
        assertEq(token.balanceOf(address(diamond)), 9_970 ether, "net to target");
        assertEq(token.balanceOf(address(skimmer)), 0, "no custody");
        assertEq(token.allowance(address(skimmer), address(diamond)), 0, "approval cleared");
        assertEq(diamond.lastAmount(), 9_970 ether);
    }

    function testExecuteNative_skimsFullFeeToTreasury() public {
        uint256 gross = 10 ether;
        bytes memory data = abi.encodeWithSelector(MockCallTarget.acceptNative.selector);

        vm.prank(user);
        skimmer.executeNative{value: gross}(gross, address(diamond), data);

        assertEq(treasury.balance, 0.03 ether, "100% fee to treasury");
        assertEq(address(diamond).balance, 9.97 ether, "net to target");
        assertEq(address(skimmer).balance, 0, "no custody");
    }

    function testExecuteTokens_rejectsUnallowlistedTarget() public {
        address rogue = makeAddr("rogue");
        vm.etch(rogue, hex"00");
        bytes memory data = hex"";

        vm.startPrank(user);
        token.approve(address(skimmer), 100 ether);
        vm.expectRevert(bytes("TARGET"));
        skimmer.executeTokens(address(token), 100 ether, address(diamond), rogue, data, 0);
        vm.stopPrank();
    }

    function testExecuteTokens_rejectsFeeOnTransfer() public {
        token.setTransferFeeBps(100); // 1%
        uint256 gross = 10_000 ether;
        bytes memory data = abi.encodeWithSelector(
            MockCallTarget.pullToken.selector, address(token), address(skimmer), 9_970 ether
        );

        vm.startPrank(user);
        token.approve(address(skimmer), gross);
        vm.expectRevert(bytes("FOT"));
        skimmer.executeTokens(address(token), gross, address(diamond), address(diamond), data, 0);
        vm.stopPrank();
    }

    function testExecuteTokens_revertsClearApprovalOnTargetFail() public {
        diamond.setShouldRevert(true);
        uint256 gross = 10_000 ether;
        bytes memory data = abi.encodeWithSelector(
            MockCallTarget.pullToken.selector, address(token), address(skimmer), 9_970 ether
        );

        vm.startPrank(user);
        token.approve(address(skimmer), gross);
        vm.expectRevert(bytes("MOCK_REVERT"));
        skimmer.executeTokens(address(token), gross, address(diamond), address(diamond), data, 0);
        vm.stopPrank();

        assertEq(token.balanceOf(treasury), 0, "fee rolled back");
        assertEq(token.balanceOf(user), 1_000_000 ether, "user refunded by revert");
        assertEq(token.allowance(address(skimmer), address(diamond)), 0);
    }

    function testPauseBlocksExecute() public {
        vm.prank(owner);
        skimmer.pause();

        vm.prank(user);
        vm.expectRevert(bytes("PAUSED"));
        skimmer.executeNative{value: 1 ether}(1 ether, address(diamond), "");
    }

    function testOwnerCanAllowNewTarget() public {
        MockCallTarget other = new MockCallTarget();
        vm.prank(owner);
        skimmer.setAllowedTarget(address(other), true);
        assertTrue(skimmer.allowedTarget(address(other)));

        uint256 gross = 10 ether;
        bytes memory data = abi.encodeWithSelector(MockCallTarget.acceptNative.selector);
        vm.prank(user);
        skimmer.executeNative{value: gross}(gross, address(other), data);
        assertEq(address(other).balance, 9.97 ether);
    }

    function testRescueNative() public {
        vm.deal(address(skimmer), 1 ether);
        vm.prank(owner);
        skimmer.rescue(address(0), 1 ether);
        assertEq(owner.balance, 1 ether);
    }
}
