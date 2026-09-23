// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {BagSwapFeeRouter} from "../src/BagSwapFeeRouter.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {MockRouter} from "./mocks/MockRouter.sol";
import {ReenterToken} from "./mocks/ReenterToken.sol";

contract BagSwapFeeRouterTest is Test {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    MockERC20 internal wpls;
    MockERC20 internal ybac;
    MockERC20 internal token;
    MockERC20 internal outToken;
    MockRouter internal router;
    BagSwapFeeRouter internal feeRouter;

    address internal owner;
    address internal treasury;
    address internal user;

    function setUp() public {
        owner = makeAddr("owner");
        treasury = makeAddr("treasury");
        user = makeAddr("user");

        wpls = new MockERC20("Wrapped PLS", "WPLS", 18);
        ybac = new MockERC20("Youll Buy Any Coin", "YBAC", 18);
        token = new MockERC20("Token", "TKN", 18);
        outToken = new MockERC20("Out", "OUT", 18);
        router = new MockRouter(address(wpls));
        feeRouter = _deploy(owner, address(router));

        token.mint(user, 1_000_000 ether);
        ybac.mint(user, 1_000_000 ether);
        ybac.mint(address(router), 1_000_000 ether);
        outToken.mint(address(router), 1_000_000 ether);
        vm.deal(address(router), 1_000 ether);
        vm.deal(user, 1_000 ether);
        router.setNextOut(500 ether);
    }

    function testPreviewFeeMatchesUiSplit() public view {
        (uint256 feeAmount, uint256 netAmount, uint256 treasuryAmount, uint256 burnAmount) =
            feeRouter.previewFee(10_000 ether);
        assertEq(feeAmount, 30 ether);
        assertEq(netAmount, 9_970 ether);
        assertEq(treasuryAmount, 15 ether);
        assertEq(burnAmount, 15 ether);

        // 1000 wei * 30 / 10_000 = 3 wei. Odd wei stays with treasury.
        (feeAmount, netAmount, treasuryAmount, burnAmount) = feeRouter.previewFee(1000);
        assertEq(feeAmount, 3);
        assertEq(netAmount, 997);
        assertEq(treasuryAmount, 2);
        assertEq(burnAmount, 1);

        (feeAmount, netAmount, treasuryAmount, burnAmount) = feeRouter.previewFee(1);
        assertEq(feeAmount, 0);
        assertEq(netAmount, 1);
        assertEq(treasuryAmount, 0);
        assertEq(burnAmount, 0);

        (feeAmount, netAmount,,) = feeRouter.previewFee(100);
        assertEq(feeAmount, 0);
        assertEq(netAmount, 100);
    }

    function testSwapExactTokensForTokens_takesFeeAndBurnsInOneCall() public {
        uint256 gross = 10_000 ether;
        uint256 userBefore = token.balanceOf(user);

        _swapToken(gross, _path(address(token), address(outToken)), _path(address(token), address(ybac)), 1);

        assertEq(userBefore - token.balanceOf(user), gross, "user pays gross");
        assertEq(token.balanceOf(treasury), 15 ether, "treasury half");
        assertEq(ybac.balanceOf(DEAD), 500 ether, "ybac burned");
        assertEq(outToken.balanceOf(user), 500 ether, "user receives net swap");
        assertEq(token.balanceOf(address(feeRouter)), 0, "no custody");
        assertEq(token.allowance(address(feeRouter), address(router)), 0, "approval cleared");
    }

    function testOddFeeWeiGoesToTreasury() public {
        _swapToken(1000, _path(address(token), address(outToken)), _path(address(token), address(ybac)), 1);
        assertEq(token.balanceOf(treasury), 2);
        assertGt(ybac.balanceOf(DEAD), 0);
    }

    function testYbacInputBurnsDirectly() public {
        vm.startPrank(user);
        ybac.approve(address(feeRouter), type(uint256).max);
        vm.stopPrank();

        vm.prank(user);
        feeRouter.swapExactTokensForTokens(
            _order(10_000 ether, 1, _path(address(ybac), address(outToken)), address(0), new address[](0), 0)
        );

        assertEq(ybac.balanceOf(treasury), 15 ether, "treasury half of YBAC");
        assertEq(ybac.balanceOf(DEAD), 15 ether, "direct burn, not a self-swap");
        assertEq(outToken.balanceOf(user), 500 ether);
    }

    function testBurnRevertSendsThatHalfToTreasuryAndStillSwaps() public {
        router.setRevertOutput(address(ybac));
        _swapToken(10_000 ether, _path(address(token), address(outToken)), _path(address(token), address(ybac)), 1);
        assertEq(token.balanceOf(treasury), 30 ether, "full fee to treasury");
        assertEq(ybac.balanceOf(DEAD), 0);
        assertEq(outToken.balanceOf(user), 500 ether, "main swap still filled");
    }

    function testInvalidBurnPathFallsBackToTreasury() public {
        _swapToken(10_000 ether, _path(address(token), address(outToken)), _path(address(token), address(outToken)), 1);
        assertEq(token.balanceOf(treasury), 30 ether);
        assertEq(ybac.balanceOf(DEAD), 0);
        assertEq(outToken.balanceOf(user), 500 ether);
    }

    function testMainSwapRevertRollsBackTheFee() public {
        uint256 treasuryBefore = token.balanceOf(treasury);
        uint256 userBefore = token.balanceOf(user);
        vm.startPrank(user);
        token.approve(address(feeRouter), type(uint256).max);
        vm.stopPrank();

        vm.expectRevert(bytes("SLIPPAGE"));
        vm.prank(user);
        feeRouter.swapExactTokensForTokens(
            _order(10_000 ether, 500 ether + 1, _path(address(token), address(outToken)), address(router), _path(address(token), address(ybac)), 1)
        );

        assertEq(token.balanceOf(treasury), treasuryBefore);
        assertEq(token.balanceOf(user), userBefore);
        assertEq(ybac.balanceOf(DEAD), 0);
    }

    function testRouterThatDoesNotDeliverOutputCannotKeepTheFee() public {
        router.setLieAboutOut(true);
        vm.startPrank(user);
        token.approve(address(feeRouter), type(uint256).max);
        vm.stopPrank();

        vm.expectRevert(bytes("SLIPPAGE"));
        vm.prank(user);
        feeRouter.swapExactTokensForTokens(
            _order(10_000 ether, 1, _path(address(token), address(outToken)), address(0), new address[](0), 0)
        );
        assertEq(token.balanceOf(treasury), 0);
        assertEq(token.balanceOf(user), 1_000_000 ether);
    }

    function testNativeInTakesFeeFromMsgValue() public {
        uint256 gross = 10_000 ether;
        vm.deal(user, gross);
        uint256 treasuryBefore = treasury.balance;
        vm.prank(user);
        feeRouter.swapExactETHForTokens{value: gross}(
            _order(gross, 1, _path(address(wpls), address(outToken)), address(router), _path(address(wpls), address(ybac)), 1)
        );

        assertEq(user.balance, 0);
        assertEq(treasury.balance - treasuryBefore, 15 ether);
        assertEq(ybac.balanceOf(DEAD), 500 ether);
        assertEq(outToken.balanceOf(user), 500 ether);
        assertEq(address(feeRouter).balance, 0);
    }

    function testTokensForEth() public {
        uint256 treasuryBefore = treasury.balance;
        vm.startPrank(user);
        token.approve(address(feeRouter), type(uint256).max);
        vm.stopPrank();

        uint256 userEthBefore = user.balance;
        vm.prank(user);
        feeRouter.swapExactTokensForETH(
            _order(10_000 ether, 1, _path(address(token), address(wpls)), address(router), _path(address(token), address(ybac)), 1)
        );

        assertEq(token.balanceOf(treasury), 15 ether);
        assertEq(ybac.balanceOf(DEAD), 500 ether);
        assertEq(user.balance - userEthBefore, 500 ether);
        assertEq(treasury.balance, treasuryBefore, "token fee is not native");
    }

    function testPreexistingDonationIsNotSwept() public {
        token.mint(address(feeRouter), 5 ether);
        _swapToken(10_000 ether, _path(address(token), address(outToken)), _path(address(token), address(ybac)), 1);
        assertEq(token.balanceOf(address(feeRouter)), 5 ether);
        assertEq(token.balanceOf(treasury), 15 ether);
    }

    function testSecondSwapWorksAfterAllowanceReset() public {
        _swapToken(10_000 ether, _path(address(token), address(outToken)), _path(address(token), address(ybac)), 1);
        _swapToken(10_000 ether, _path(address(token), address(outToken)), _path(address(token), address(ybac)), 1);
        assertEq(token.balanceOf(treasury), 30 ether);
        assertEq(outToken.balanceOf(user), 1_000 ether);
    }

    function testFeeOnTransferInputIsMeasuredOnReceivedAmount() public {
        token.setTransferFeeBps(100); // 1% transfer tax
        uint256 gross = 10_000 ether;
        _swapToken(gross, _path(address(token), address(outToken)), _path(address(token), address(ybac)), 1);

        uint256 received = gross - (gross * 100) / 10_000;
        (uint256 feeAmount,, uint256 treasuryAmount,) = feeRouter.previewFee(received);
        // The mock also taxes the treasury transfer itself.
        uint256 treasuryAfterTax = treasuryAmount - (treasuryAmount * 100) / 10_000;
        assertEq(token.balanceOf(treasury), treasuryAfterTax);
        assertEq(feeAmount, received * 30 / 10_000);
        assertEq(outToken.balanceOf(user), 500 ether);
    }

    function testReentrancyIsRejected() public {
        ReenterToken evil = new ReenterToken();
        evil.setTarget(feeRouter);
        evil.mint(user, 10_000 ether);
        vm.prank(user);
        evil.approve(address(feeRouter), type(uint256).max);

        vm.expectRevert(bytes("REENTRANT"));
        vm.prank(user);
        feeRouter.swapExactTokensForTokens(
            _order(10_000 ether, 0, _path(address(evil), address(outToken)), address(0), new address[](0), 0)
        );
        assertEq(evil.balanceOf(user), 10_000 ether);
        assertEq(token.balanceOf(treasury), 0);
    }

    function testRejectsUnknownRouterExpiredAndBadRecipient() public {
        vm.startPrank(user);
        token.approve(address(feeRouter), type(uint256).max);
        vm.stopPrank();

        BagSwapFeeRouter.Order memory badRouter =
            _order(10_000 ether, 1, _path(address(token), address(outToken)), address(0), new address[](0), 0);
        badRouter.router = address(0x1234);
        vm.expectRevert(bytes("ROUTER"));
        vm.prank(user);
        feeRouter.swapExactTokensForTokens(badRouter);

        BagSwapFeeRouter.Order memory badTo =
            _order(10_000 ether, 1, _path(address(token), address(outToken)), address(0), new address[](0), 0);
        badTo.to = address(feeRouter);
        vm.expectRevert(bytes("TO"));
        vm.prank(user);
        feeRouter.swapExactTokensForTokens(badTo);

        vm.warp(1_000);
        BagSwapFeeRouter.Order memory expired =
            _order(10_000 ether, 1, _path(address(token), address(outToken)), address(0), new address[](0), 0);
        expired.deadline = 999;
        vm.expectRevert(bytes("EXPIRED"));
        vm.prank(user);
        feeRouter.swapExactTokensForTokens(expired);
    }

    function testPauseAndRescue() public {
        vm.prank(owner);
        feeRouter.pause();

        vm.startPrank(user);
        token.approve(address(feeRouter), type(uint256).max);
        vm.expectRevert(bytes("PAUSED"));
        feeRouter.swapExactTokensForTokens(
            _order(10_000 ether, 1, _path(address(token), address(outToken)), address(0), new address[](0), 0)
        );
        vm.stopPrank();

        vm.prank(user);
        vm.expectRevert(bytes("OWNER"));
        feeRouter.unpause();

        token.mint(address(feeRouter), 7 ether);
        vm.deal(address(feeRouter), 3 ether);

        vm.prank(user);
        vm.expectRevert(bytes("OWNER"));
        feeRouter.rescue(address(token), 7 ether);

        vm.startPrank(owner);
        feeRouter.rescue(address(token), 7 ether);
        feeRouter.rescue(address(0), 3 ether);
        vm.stopPrank();

        assertEq(token.balanceOf(owner), 7 ether);
        assertEq(owner.balance, 3 ether);
        assertEq(token.balanceOf(address(feeRouter)), 0);
    }

    function testConstructorGuards() public {
        address[] memory routers = new address[](1);
        routers[0] = address(router);

        vm.expectRevert(bytes("FEE_BPS"));
        new BagSwapFeeRouter(owner, treasury, address(ybac), DEAD, address(wpls), 31, routers);

        vm.expectRevert(bytes("BURN"));
        new BagSwapFeeRouter(owner, treasury, address(ybac), treasury, address(wpls), 30, routers);

        vm.expectRevert(bytes("OWNER"));
        new BagSwapFeeRouter(address(0), treasury, address(ybac), DEAD, address(wpls), 30, routers);

        address[] memory dup = new address[](2);
        dup[0] = address(router);
        dup[1] = address(router);
        vm.expectRevert(bytes("ROUTER_DUP"));
        new BagSwapFeeRouter(owner, treasury, address(ybac), DEAD, address(wpls), 30, dup);

        MockRouter wrong = new MockRouter(address(0x1234));
        address[] memory bad = new address[](1);
        bad[0] = address(wrong);
        vm.expectRevert(bytes("ROUTER_WPLS"));
        new BagSwapFeeRouter(owner, treasury, address(ybac), DEAD, address(wpls), 30, bad);

        assertEq(feeRouter.feeBps(), 30);
        assertEq(feeRouter.treasury(), treasury);
        assertEq(feeRouter.ybac(), address(ybac));
        assertEq(feeRouter.burnAddress(), DEAD);
        assertTrue(feeRouter.allowedRouter(address(router)));
        assertEq(feeRouter.routerCount(), 1);
    }

    function testNativePathMustUseWpls() public {
        vm.expectRevert(bytes("PATH_IN"));
        vm.prank(user);
        feeRouter.swapExactETHForTokens{value: 1 ether}(
            _order(1 ether, 0, _path(address(token), address(outToken)), address(0), new address[](0), 0)
        );

        vm.startPrank(user);
        token.approve(address(feeRouter), type(uint256).max);
        vm.expectRevert(bytes("PATH_OUT"));
        feeRouter.swapExactTokensForETH(
            _order(10_000 ether, 0, _path(address(token), address(outToken)), address(0), new address[](0), 0)
        );
        vm.stopPrank();
    }

    function _deploy(address owner_, address router_) internal returns (BagSwapFeeRouter) {
        address[] memory routers = new address[](1);
        routers[0] = router_;
        return new BagSwapFeeRouter(owner_, treasury, address(ybac), DEAD, address(wpls), 30, routers);
    }

    function _path(address a, address b) internal pure returns (address[] memory path) {
        path = new address[](2);
        path[0] = a;
        path[1] = b;
    }

    function _order(
        uint256 amountIn,
        uint256 minOut,
        address[] memory path,
        address burnRouter,
        address[] memory burnPath,
        uint256 burnMin
    ) internal view returns (BagSwapFeeRouter.Order memory order) {
        order = BagSwapFeeRouter.Order({
            router: address(router),
            amountIn: amountIn,
            amountOutMin: minOut,
            path: path,
            to: user,
            deadline: block.timestamp + 60,
            burnRouter: burnRouter,
            burnPath: burnPath,
            burnAmountOutMin: burnMin
        });
    }

    function _swapToken(uint256 gross, address[] memory path, address[] memory burnPath, uint256 minOut) internal {
        vm.startPrank(user);
        token.approve(address(feeRouter), type(uint256).max);
        feeRouter.swapExactTokensForTokens(_order(gross, minOut, path, address(router), burnPath, 1));
        vm.stopPrank();
    }
}
