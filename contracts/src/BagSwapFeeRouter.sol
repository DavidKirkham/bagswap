// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

/// @title BagSwapFeeRouter
/// @notice One-transaction PulseChain swap executor. Pulls the full input (or `msg.value`
///         for PLS), skims the protocol fee, swaps the remainder on a whitelisted
///         UniswapV2-style router, and pays the user. Fee math matches the BagSwap UI:
///         30 bps of input, odd wei to treasury, burn half = fee / 2.
///         Burn half: YBAC transfers to the dead address; other tokens try a caller-supplied
///         YBAC route and, if that swap reverts, send that half to treasury so the user's
///         swap is not bricked.
/// @dev Unaudiited. Economic parameters and the router set are immutable. The owner can
///      pause swaps and rescue tokens that were sent here by mistake. The owner cannot
///      change the fee rate, treasury, YBAC, or burn address.
///      Swaps pull from `msg.sender` only — a third party cannot spend another wallet's
///      approval. There is no arbitrary-call entrypoint.
contract BagSwapFeeRouter {
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant FEE_BPS = 30;
    uint8 public constant MAX_PATH = 4;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    address public immutable treasury;
    address public immutable ybac;
    address public immutable burnAddress;
    address public immutable wpls;
    uint16 public immutable feeBps;

    address public owner;
    bool public paused;
    mapping(address => bool) public allowedRouter;
    address[] public routers;

    uint256 private _locked = 1;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(bool paused);
    event Rescued(address indexed token, address indexed to, uint256 amount);
    event FeeSettled(
        address indexed payer,
        address indexed tokenIn,
        uint256 feeAmount,
        uint256 treasuryAmount,
        uint256 burnAmount,
        uint256 ybacOut,
        bool burned
    );
    event SwapExecuted(
        address indexed payer,
        address indexed router,
        address indexed recipient,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 netIn,
        uint256 amountOut
    );

    modifier onlyOwner() {
        require(msg.sender == owner, "OWNER");
        _;
    }

    modifier nonReentrant() {
        require(_locked == 1, "REENTRANT");
        _locked = 2;
        _;
        _locked = 1;
    }

    modifier whenNotPaused() {
        require(!paused, "PAUSED");
        _;
    }

    /// @param owner_ May pause and rescue. Cannot change fees or recipients.
    /// @param treasury_ Receives the treasury half (and the burn half when no YBAC route fills).
    /// @param ybac_ Product YBAC. Direct burns and buy-and-burn output.
    /// @param burnAddress_ Must be the canonical dead address.
    /// @param wpls_ Wrapped PLS. Native routes must start or end here.
    /// @param feeBps_ Must be 30. Stored immutably so a mis-typed deploy cannot change economics later.
    /// @param routers_ PulseX V2, PulseX V1, 9inch V2, SparkSwap V2. Each must report WPLS via `WPLS()` or `WETH()`.
    constructor(
        address owner_,
        address treasury_,
        address ybac_,
        address burnAddress_,
        address wpls_,
        uint16 feeBps_,
        address[] memory routers_
    ) {
        require(owner_ != address(0), "OWNER");
        require(treasury_ != address(0) && treasury_ != DEAD, "TREASURY");
        require(ybac_ != address(0) && ybac_ != DEAD && ybac_ != treasury_, "YBAC");
        require(burnAddress_ == DEAD, "BURN");
        require(wpls_ != address(0) && wpls_ != ybac_ && wpls_ != treasury_, "WPLS");
        require(feeBps_ == FEE_BPS, "FEE_BPS");
        require(routers_.length > 0 && routers_.length <= 8, "ROUTERS");

        owner = owner_;
        treasury = treasury_;
        ybac = ybac_;
        burnAddress = burnAddress_;
        wpls = wpls_;
        feeBps = feeBps_;

        for (uint256 i = 0; i < routers_.length; i++) {
            address router = routers_[i];
            require(router != address(0) && router.code.length > 0, "ROUTER");
            require(!allowedRouter[router], "ROUTER_DUP");
            require(_wrappedNative(router) == wpls_, "ROUTER_WPLS");
            allowedRouter[router] = true;
            routers.push(router);
        }

        emit OwnershipTransferred(address(0), owner_);
    }

    /// @notice Same integer split the frontend uses (`splitFee` + `splitFeeShares`).
    function previewFee(uint256 amount)
        external
        view
        returns (uint256 feeAmount, uint256 netAmount, uint256 treasuryAmount, uint256 burnAmount)
    {
        (feeAmount, netAmount) = _feeOn(amount);
        (treasuryAmount, burnAmount) = _splitShares(feeAmount);
    }

    function routerCount() external view returns (uint256) {
        return routers.length;
    }

    /// @notice Packed so the compiler can keep the router on the EVM stack. `amountIn` is the
    ///          gross input (fee included). For PLS input, `amountIn` is ignored and `msg.value` is used.
    struct Order {
        address router;
        uint256 amountIn;
        uint256 amountOutMin;
        address[] path;
        address to;
        uint256 deadline;
        address burnRouter;
        address[] burnPath;
        uint256 burnAmountOutMin;
    }

    /// @notice ERC-20 → ERC-20. `path` is the venue route for the net amount.
    ///         `amountOutMin` applies to that net swap. `burnPath` is empty, or a route ending in YBAC.
    ///         A bad or reverting burn route pays that half to treasury inside this same transaction.
    function swapExactTokensForTokens(Order calldata order) external nonReentrant whenNotPaused returns (uint256 amountOut) {
        _checkCommon(order.router, order.to, order.deadline, order.path, false, false);
        require(order.amountIn > 0, "AMOUNT");
        address tokenIn = order.path[0];
        uint256 beforeBal = _balanceOf(tokenIn, address(this));
        uint256 received = _pull(tokenIn, order.amountIn);
        amountOut = _swapTokens(order, tokenIn, received);
        _sweepToken(tokenIn, beforeBal);
    }

    /// @notice PLS → ERC-20. `msg.value` is the gross amount (fee included).
    function swapExactETHForTokens(Order calldata order) external payable nonReentrant whenNotPaused returns (uint256 amountOut) {
        _checkCommon(order.router, order.to, order.deadline, order.path, true, false);
        require(msg.value > 0, "AMOUNT");
        uint256 beforeNative = address(this).balance - msg.value;
        amountOut = _swapNativeIn(order, msg.value);
        _sweepNative(beforeNative);
    }

    /// @notice ERC-20 → PLS. `order.amountIn` is the gross amount (fee included).
    function swapExactTokensForETH(Order calldata order) external nonReentrant whenNotPaused returns (uint256 amountOut) {
        _checkCommon(order.router, order.to, order.deadline, order.path, false, true);
        require(order.amountIn > 0, "AMOUNT");
        address tokenIn = order.path[0];
        uint256 beforeBal = _balanceOf(tokenIn, address(this));
        uint256 beforeNative = address(this).balance;
        uint256 received = _pull(tokenIn, order.amountIn);
        amountOut = _swapTokensForEth(order, tokenIn, received);
        _sweepToken(tokenIn, beforeBal);
        _sweepNative(beforeNative);
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused(true);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Paused(false);
    }

    function transferOwnership(address nextOwner) external onlyOwner {
        require(nextOwner != address(0), "OWNER");
        emit OwnershipTransferred(owner, nextOwner);
        owner = nextOwner;
    }

    /// @notice Recover tokens or PLS accidentally sent to this contract. Does not change fees.
    ///         `token == address(0)` rescues PLS. Sends only to the current owner.
    function rescue(address token, uint256 amount) external onlyOwner nonReentrant {
        if (token == address(0)) {
            require(amount <= address(this).balance, "RESCUE");
            _sendNative(owner, amount);
        } else {
            require(amount <= _balanceOf(token, address(this)), "RESCUE");
            _safeTransfer(token, owner, amount);
        }
        emit Rescued(token, owner, amount);
    }

    receive() external payable {}

    function _swapTokens(Order calldata order, address tokenIn, uint256 received) internal returns (uint256 amountOut) {
        (uint256 feeAmount, uint256 netAmount) = _feeOn(received);
        _settle(tokenIn, feeAmount, order.burnRouter, order.burnPath, order.burnAmountOutMin, order.deadline);
        address tokenOut = order.path[order.path.length - 1];
        uint256 outBefore = _balanceOf(tokenOut, order.to);
        _forceApprove(tokenIn, order.router, netAmount);
        uint256[] memory amounts = IUniswapV2Router(order.router)
            .swapExactTokensForTokens(netAmount, order.amountOutMin, order.path, order.to, order.deadline);
        _forceApprove(tokenIn, order.router, 0);
        amountOut = _outputReceived(tokenOut, order.to, outBefore, amounts, order.amountOutMin);
        emit SwapExecuted(msg.sender, order.router, order.to, tokenIn, tokenOut, received, netAmount, amountOut);
    }

    function _swapNativeIn(Order calldata order, uint256 received) internal returns (uint256 amountOut) {
        (uint256 feeAmount, uint256 netAmount) = _feeOn(received);
        _settle(address(0), feeAmount, order.burnRouter, order.burnPath, order.burnAmountOutMin, order.deadline);
        address tokenOut = order.path[order.path.length - 1];
        uint256 outBefore = _balanceOf(tokenOut, order.to);
        uint256[] memory amounts = IUniswapV2Router(order.router)
            .swapExactETHForTokens{value: netAmount}(order.amountOutMin, order.path, order.to, order.deadline);
        amountOut = _outputReceived(tokenOut, order.to, outBefore, amounts, order.amountOutMin);
        emit SwapExecuted(msg.sender, order.router, order.to, address(0), tokenOut, received, netAmount, amountOut);
    }

    function _swapTokensForEth(Order calldata order, address tokenIn, uint256 received) internal returns (uint256 amountOut) {
        (uint256 feeAmount, uint256 netAmount) = _feeOn(received);
        _settle(tokenIn, feeAmount, order.burnRouter, order.burnPath, order.burnAmountOutMin, order.deadline);
        uint256 outBefore = order.to.balance;
        _forceApprove(tokenIn, order.router, netAmount);
        IUniswapV2Router(order.router)
            .swapExactTokensForETH(netAmount, order.amountOutMin, order.path, order.to, order.deadline);
        _forceApprove(tokenIn, order.router, 0);
        require(order.to.balance >= outBefore, "SLIPPAGE");
        amountOut = order.to.balance - outBefore;
        require(amountOut >= order.amountOutMin, "SLIPPAGE");
        emit SwapExecuted(msg.sender, order.router, order.to, tokenIn, address(0), received, netAmount, amountOut);
    }

    function _settle(
        address tokenIn,
        uint256 feeAmount,
        address burnRouter,
        address[] calldata burnPath,
        uint256 burnAmountOutMin,
        uint256 deadline
    ) internal {
        if (feeAmount == 0) return;
        (uint256 treasuryShare, uint256 burnShare) = _splitShares(feeAmount);
        bool burned;
        uint256 ybacOut;
        uint256 treasurySent = treasuryShare;

        if (tokenIn == address(0)) {
            _sendNative(treasury, treasuryShare);
            if (burnShare > 0) {
                uint256 deadBefore = _balanceOf(ybac, burnAddress);
                if (_burnPathOk(address(0), burnRouter, burnPath)) {
                    try IUniswapV2Router(burnRouter).swapExactETHForTokens{value: burnShare}(
                        burnAmountOutMin, burnPath, burnAddress, deadline
                    ) {
                        // A successful router call spent `burnShare`. Do not pay it out again.
                        burned = true;
                    } catch {
                        burned = false;
                    }
                }
                if (burned) {
                    ybacOut = _ybacDelta(deadBefore);
                } else {
                    _sendNative(treasury, burnShare);
                    treasurySent = feeAmount;
                }
            }
        } else {
            _safeTransfer(tokenIn, treasury, treasuryShare);
            if (burnShare > 0 && tokenIn == ybac) {
                uint256 deadBefore = _balanceOf(ybac, burnAddress);
                _safeTransfer(ybac, burnAddress, burnShare);
                burned = true;
                ybacOut = _ybacDelta(deadBefore);
            } else if (burnShare > 0) {
                uint256 deadBefore = _balanceOf(ybac, burnAddress);
                if (_burnPathOk(tokenIn, burnRouter, burnPath)) {
                    _forceApprove(tokenIn, burnRouter, burnShare);
                    try IUniswapV2Router(burnRouter).swapExactTokensForTokens(
                        burnShare, burnAmountOutMin, burnPath, burnAddress, deadline
                    ) {
                        burned = true;
                    } catch {
                        burned = false;
                    }
                    _forceApprove(tokenIn, burnRouter, 0);
                }
                if (burned) {
                    ybacOut = _ybacDelta(deadBefore);
                } else {
                    _safeTransfer(tokenIn, treasury, burnShare);
                    treasurySent = feeAmount;
                }
            }
        }

        emit FeeSettled(
            msg.sender,
            tokenIn,
            feeAmount,
            treasurySent,
            burned ? burnShare : 0,
            ybacOut,
            burned
        );
    }

    function _ybacDelta(uint256 deadBefore) internal view returns (uint256) {
        uint256 deadAfter = _balanceOf(ybac, burnAddress);
        return deadAfter > deadBefore ? deadAfter - deadBefore : 0;
    }

    function _burnPathOk(address tokenIn, address burnRouter, address[] calldata burnPath) internal view returns (bool) {
        if (burnRouter == address(0) || !allowedRouter[burnRouter]) return false;
        uint256 n = burnPath.length;
        if (n < 2 || n > MAX_PATH) return false;
        if (burnPath[n - 1] != ybac) return false;
        if (tokenIn == address(0)) return burnPath[0] == wpls;
        return burnPath[0] == tokenIn;
    }

    function _checkCommon(
        address router,
        address to,
        uint256 deadline,
        address[] calldata path,
        bool ethIn,
        bool ethOut
    ) internal view {
        require(allowedRouter[router], "ROUTER");
        require(to != address(0) && to != address(this), "TO");
        require(block.timestamp <= deadline, "EXPIRED");
        uint256 n = path.length;
        require(n >= 2 && n <= MAX_PATH, "PATH");
        if (ethIn) require(path[0] == wpls, "PATH_IN");
        if (ethOut) require(path[n - 1] == wpls, "PATH_OUT");
        for (uint256 i = 0; i < n; i++) {
            require(path[i] != address(0), "PATH");
        }
    }

    function _outputReceived(
        address tokenOut,
        address to,
        uint256 outBefore,
        uint256[] memory amounts,
        uint256 amountOutMin
    ) internal view returns (uint256 amountOut) {
        require(amounts.length > 0, "AMOUNTS");
        amountOut = _balanceOf(tokenOut, to) - outBefore;
        require(amountOut >= amountOutMin, "SLIPPAGE");
    }

    /// @dev Fee is taken on the amount that actually arrived, so a fee-on-transfer input
    ///      cannot make the contract over-spend. The UI quotes standard (non-tax) tokens.
    function _pull(address token, uint256 amount) internal returns (uint256 received) {
        uint256 beforeBal = _balanceOf(token, address(this));
        _safeTransferFrom(token, msg.sender, address(this), amount);
        received = _balanceOf(token, address(this)) - beforeBal;
        require(received > 0, "NO_PULL");
    }

    function _feeOn(uint256 amount) internal view returns (uint256 feeAmount, uint256 netAmount) {
        if (amount <= 1 || feeBps == 0) return (0, amount);
        feeAmount = (amount * feeBps) / BPS_DENOMINATOR;
        if (feeAmount == 0 || feeAmount >= amount) return (0, amount);
        netAmount = amount - feeAmount;
    }

    function _splitShares(uint256 feeAmount) internal pure returns (uint256 treasuryAmount, uint256 burnAmount) {
        if (feeAmount <= 1) return (feeAmount, 0);
        burnAmount = feeAmount / 2;
        treasuryAmount = feeAmount - burnAmount;
    }

    /// @dev Anything left above the pre-swap balance (router refund, transfer-tax dust) goes to
    ///      treasury so it cannot be used to dodge the fee. Pre-existing donations stay put.
    function _sweepToken(address token, uint256 beforeBal) internal {
        uint256 bal = _balanceOf(token, address(this));
        if (bal > beforeBal) _safeTransfer(token, treasury, bal - beforeBal);
    }

    function _sweepNative(uint256 beforeNative) internal {
        uint256 bal = address(this).balance;
        if (bal > beforeNative) _sendNative(treasury, bal - beforeNative);
    }

    function _wrappedNative(address router) internal view returns (address wrapped) {
        (bool ok, bytes memory data) = router.staticcall(abi.encodeWithSignature("WPLS()"));
        if (ok && data.length >= 32) {
            wrapped = abi.decode(data, (address));
            if (wrapped != address(0)) return wrapped;
        }
        (ok, data) = router.staticcall(abi.encodeWithSignature("WETH()"));
        require(ok && data.length >= 32, "NO_WRAPPED");
        wrapped = abi.decode(data, (address));
        require(wrapped != address(0), "NO_WRAPPED");
    }

    function _balanceOf(address token, address account) internal view returns (uint256) {
        (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSelector(IERC20.balanceOf.selector, account));
        require(ok && data.length >= 32, "BALANCE");
        return abi.decode(data, (uint256));
    }

    function _forceApprove(address token, address spender, uint256 amount) internal {
        uint256 current = _allowance(token, address(this), spender);
        if (current == amount) return;
        if (current != 0) _callOptionalReturn(token, abi.encodeWithSelector(IERC20.approve.selector, spender, 0));
        if (amount != 0) _callOptionalReturn(token, abi.encodeWithSelector(IERC20.approve.selector, spender, amount));
    }

    function _allowance(address token, address account, address spender) internal view returns (uint256) {
        (bool ok, bytes memory data) =
            token.staticcall(abi.encodeWithSelector(IERC20.allowance.selector, account, spender));
        require(ok && data.length >= 32, "ALLOWANCE");
        return abi.decode(data, (uint256));
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        _callOptionalReturn(token, abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        _callOptionalReturn(token, abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, amount));
    }

    function _callOptionalReturn(address token, bytes memory data) internal {
        (bool success, bytes memory returndata) = token.call(data);
        if (!success) _bubble(returndata);
        if (returndata.length > 0) require(abi.decode(returndata, (bool)), "ERC20_FALSE");
    }

    function _sendNative(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok, bytes memory returndata) = to.call{value: amount}("");
        if (!ok) _bubble(returndata);
    }

    function _bubble(bytes memory returndata) internal pure {
        if (returndata.length == 0) revert("CALL_FAILED");
        assembly ("memory-safe") {
            revert(add(returndata, 32), mload(returndata))
        }
    }
}

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface IUniswapV2Router {
    function swapExactETHForTokens(uint256 amountOutMin, address[] calldata path, address to, uint256 deadline)
        external
        payable
        returns (uint256[] memory amounts);

    function swapExactTokensForETH(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);
}
