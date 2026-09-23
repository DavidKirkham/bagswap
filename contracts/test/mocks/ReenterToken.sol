// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

import {BagSwapFeeRouter} from "../../src/BagSwapFeeRouter.sol";

/// @notice On `transferFrom` into the fee router, attempts a nested swap.
contract ReenterToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    BagSwapFeeRouter public target;
    bool internal _attacked;

    function setTarget(BagSwapFeeRouter target_) external {
        target = target_;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            require(allowed >= amount, "ALLOW");
            allowance[from][msg.sender] = allowed - amount;
        }
        _move(from, to, amount);
        if (!_attacked && address(target) != address(0) && to == address(target)) {
            _attacked = true;
            address[] memory path = new address[](2);
            path[0] = address(this);
            path[1] = address(this);
            address[] memory empty = new address[](0);
            target.swapExactTokensForTokens(
                BagSwapFeeRouter.Order({
                    router: address(target),
                    amountIn: amount,
                    amountOutMin: 0,
                    path: path,
                    to: from,
                    deadline: block.timestamp,
                    burnRouter: address(0),
                    burnPath: empty,
                    burnAmountOutMin: 0
                })
            );
        }
        return true;
    }

    function _move(address from, address to, uint256 amount) internal {
        require(balanceOf[from] >= amount, "BAL");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}
