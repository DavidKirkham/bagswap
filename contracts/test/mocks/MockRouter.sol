// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

import {MockERC20} from "./MockERC20.sol";

/// @notice Minimal UniswapV2-router stand-in. Reports `WPLS()` so the fee router
///         accepts it the same way it accepts PulseX. Set `revertOutput` to the
///         output token that should fail (used to force the YBAC burn fallback).
contract MockRouter {
    address public immutable wpls;
    uint256 public nextOut;
    address public revertOutput;
    bool public lieAboutOut;

    constructor(address wpls_) {
        wpls = wpls_;
    }

    function WPLS() external view returns (address) {
        return wpls;
    }

    function setNextOut(uint256 amount) external {
        nextOut = amount;
    }

    function setRevertOutput(address token) external {
        revertOutput = token;
    }

    function setLieAboutOut(bool value) external {
        lieAboutOut = value;
    }

    receive() external payable {}

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts) {
        _check(path, deadline);
        MockERC20(path[0]).transferFrom(msg.sender, address(this), amountIn);
        amounts = _payToken(path, to, amountIn, amountOutMin);
    }

    function swapExactETHForTokens(uint256 amountOutMin, address[] calldata path, address to, uint256 deadline)
        external
        payable
        returns (uint256[] memory amounts)
    {
        _check(path, deadline);
        require(msg.value > 0, "VALUE");
        amounts = _payToken(path, to, msg.value, amountOutMin);
    }

    function swapExactTokensForETH(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts) {
        _check(path, deadline);
        MockERC20(path[0]).transferFrom(msg.sender, address(this), amountIn);
        amounts = _payEth(path, to, amountIn, amountOutMin);
    }

    function _check(address[] calldata path, uint256 deadline) internal view {
        require(path.length >= 2, "PATH");
        require(block.timestamp <= deadline, "EXPIRED");
        if (revertOutput != address(0) && path[path.length - 1] == revertOutput) revert("BURN_REVERT");
    }

    function _payToken(address[] calldata path, address to, uint256 amountIn, uint256 amountOutMin)
        internal
        returns (uint256[] memory amounts)
    {
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        if (lieAboutOut) {
            amounts[path.length - 1] = amountOutMin;
            return amounts;
        }
        require(nextOut >= amountOutMin, "SLIPPAGE");
        MockERC20(path[path.length - 1]).transfer(to, nextOut);
        amounts[path.length - 1] = nextOut;
    }

    function _payEth(address[] calldata path, address to, uint256 amountIn, uint256 amountOutMin)
        internal
        returns (uint256[] memory amounts)
    {
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        if (lieAboutOut) {
            amounts[path.length - 1] = amountOutMin;
            return amounts;
        }
        require(nextOut >= amountOutMin, "SLIPPAGE");
        (bool ok,) = to.call{value: nextOut}("");
        require(ok, "ETH_SEND");
        amounts[path.length - 1] = nextOut;
    }
}
