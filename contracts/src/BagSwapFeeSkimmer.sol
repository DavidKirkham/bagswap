// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

/// @title BagSwapFeeSkimmer
/// @notice One-transaction fee skim for LI.FI (and similarly allowlisted) aggregators.
///         Pulls the gross input (or `msg.value` for native), sends 100% of the 30 bps fee
///         to treasury, then forwards the net amount through an allowlisted call target.
///         Fee math matches the BagSwap UI `splitFee`: fee = amount * 30 / 10_000,
///         net = amount - fee. There is no YBAC buy-and-burn on this path.
/// @dev Unaudiited. Economic parameters (treasury, feeBps, wrappedNative) are immutable.
///      The owner may pause, rescue mistaken tokens/native, and manage the allowlisted
///      call-target set. The owner cannot change the fee rate or treasury.
///      Pulls only from `msg.sender`. Calls only reach allowlisted targets — there is no
///      unrestricted arbitrary-call entrypoint. PulseChain continues to use BagSwapFeeRouter.
contract BagSwapFeeSkimmer {
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant FEE_BPS = 30;

    address public immutable treasury;
    address public immutable wrappedNative;
    uint16 public immutable feeBps;

    address public owner;
    bool public paused;
    mapping(address => bool) public allowedTarget;
    address[] public targets;

    uint256 private _locked = 1;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(bool paused);
    event TargetAllowed(address indexed target, bool allowed);
    event Rescued(address indexed token, address indexed to, uint256 amount);
    event FeeSettled(
        address indexed payer,
        address indexed tokenIn,
        uint256 feeAmount,
        uint256 treasuryAmount,
        bool burned
    );
    event SwapExecuted(
        address indexed payer,
        address indexed target,
        address indexed tokenIn,
        uint256 amountIn,
        uint256 netIn,
        bool success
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

    /// @param owner_ May pause, rescue, and manage allowlisted targets. Cannot change fees or treasury.
    /// @param treasury_ Receives 100% of each skimmed fee.
    /// @param wrappedNative_ Chain WETH / WAVAX / WBNB / WMATIC / etc. Stored for operators; not used in fee math.
    /// @param feeBps_ Must be 30. Stored immutably so a mis-typed deploy cannot change economics later.
    /// @param initialTargets_ Typically the LI.FI Diamond. Each must be a deployed contract.
    constructor(
        address owner_,
        address treasury_,
        address wrappedNative_,
        uint16 feeBps_,
        address[] memory initialTargets_
    ) {
        require(owner_ != address(0), "OWNER");
        require(treasury_ != address(0), "TREASURY");
        require(wrappedNative_ != address(0) && wrappedNative_ != treasury_, "WRAPPED");
        require(feeBps_ == FEE_BPS, "FEE_BPS");
        require(initialTargets_.length > 0 && initialTargets_.length <= 16, "TARGETS");

        owner = owner_;
        treasury = treasury_;
        wrappedNative = wrappedNative_;
        feeBps = feeBps_;

        for (uint256 i = 0; i < initialTargets_.length; i++) {
            address target = initialTargets_[i];
            require(target != address(0) && target.code.length > 0, "TARGET");
            require(!allowedTarget[target], "TARGET_DUP");
            allowedTarget[target] = true;
            targets.push(target);
            emit TargetAllowed(target, true);
        }

        emit OwnershipTransferred(address(0), owner_);
    }

    /// @notice Same integer split the frontend uses (`splitFee`). Entire fee goes to treasury.
    function previewFee(uint256 amount) external view returns (uint256 feeAmount, uint256 netAmount) {
        return _feeOn(amount);
    }

    function targetCount() external view returns (uint256) {
        return targets.length;
    }

    /// @notice ERC-20 path. Pulls `amountIn` from `msg.sender`, pays fee to treasury, approves
    ///         `approvalAddress` for the net amount, then calls allowlisted `target` with `data`
    ///         and optional `callValue` (usually 0). Clears the approval afterward.
    function executeTokens(
        address token,
        uint256 amountIn,
        address approvalAddress,
        address target,
        bytes calldata data,
        uint256 callValue
    ) external payable nonReentrant whenNotPaused {
        require(token != address(0), "TOKEN");
        require(amountIn > 0, "AMOUNT");
        require(allowedTarget[target], "TARGET");
        require(approvalAddress != address(0), "APPROVAL");
        require(msg.value == callValue, "CALL_VALUE");

        uint256 beforeBal = _balanceOf(token, address(this));
        uint256 received = _pullExact(token, amountIn);
        (uint256 feeAmount, uint256 netAmount) = _feeOn(received);
        if (feeAmount > 0) {
            _safeTransfer(token, treasury, feeAmount);
            emit FeeSettled(msg.sender, token, feeAmount, feeAmount, false);
        }

        uint256 beforeNative = address(this).balance - msg.value;
        _forceApprove(token, approvalAddress, netAmount);
        (bool ok, bytes memory returndata) = target.call{value: callValue}(data);
        _forceApprove(token, approvalAddress, 0);
        if (!ok) _bubble(returndata);
        emit SwapExecuted(msg.sender, target, token, received, netAmount, true);

        _sweepToken(token, beforeBal);
        _sweepNative(beforeNative);
    }

    /// @notice Native path. Requires `msg.value == amountIn`. Pays fee wei to treasury, then
    ///         calls allowlisted `target` with `value = netAmount` and `data`.
    function executeNative(uint256 amountIn, address target, bytes calldata data)
        external
        payable
        nonReentrant
        whenNotPaused
    {
        require(amountIn > 0 && msg.value == amountIn, "AMOUNT");
        require(allowedTarget[target], "TARGET");

        uint256 beforeNative = address(this).balance - msg.value;
        (uint256 feeAmount, uint256 netAmount) = _feeOn(amountIn);
        if (feeAmount > 0) {
            _sendNative(treasury, feeAmount);
            emit FeeSettled(msg.sender, address(0), feeAmount, feeAmount, false);
        }

        (bool ok, bytes memory returndata) = target.call{value: netAmount}(data);
        if (!ok) _bubble(returndata);
        emit SwapExecuted(msg.sender, target, address(0), amountIn, netAmount, true);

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

    /// @notice Allow or disallow an aggregator / diamond as a call target. Adding requires
    ///         the address already has code.
    function setAllowedTarget(address target, bool allowed) external onlyOwner {
        require(target != address(0), "TARGET");
        if (allowed) {
            require(target.code.length > 0, "TARGET");
            if (!allowedTarget[target]) {
                allowedTarget[target] = true;
                targets.push(target);
            }
        } else {
            allowedTarget[target] = false;
        }
        emit TargetAllowed(target, allowed);
    }

    /// @notice Recover tokens or native accidentally sent here. Does not change fees.
    ///         `token == address(0)` rescues native. Sends only to the current owner.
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

    /// @dev Fee-on-transfer tokens are rejected: received must equal `amountIn`.
    ///      The app also runs `assertNoTransferTax` before LI.FI quotes.
    function _pullExact(address token, uint256 amount) internal returns (uint256 received) {
        uint256 beforeBal = _balanceOf(token, address(this));
        _safeTransferFrom(token, msg.sender, address(this), amount);
        received = _balanceOf(token, address(this)) - beforeBal;
        require(received == amount, "FOT");
    }

    function _feeOn(uint256 amount) internal view returns (uint256 feeAmount, uint256 netAmount) {
        if (amount <= 1 || feeBps == 0) return (0, amount);
        feeAmount = (amount * feeBps) / BPS_DENOMINATOR;
        if (feeAmount == 0 || feeAmount >= amount) return (0, amount);
        netAmount = amount - feeAmount;
    }

    function _sweepToken(address token, uint256 beforeBal) internal {
        uint256 bal = _balanceOf(token, address(this));
        if (bal > beforeBal) _safeTransfer(token, treasury, bal - beforeBal);
    }

    function _sweepNative(uint256 beforeNative) internal {
        uint256 bal = address(this).balance;
        if (bal > beforeNative) _sendNative(treasury, bal - beforeNative);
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
