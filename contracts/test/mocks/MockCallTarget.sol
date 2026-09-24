// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.24;

interface IERC20Pull {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @dev Minimal stand-in for an aggregator diamond: pulls approved ERC-20 or accepts native,
///      optionally forwards output to a recipient.
contract MockCallTarget {
    address public lastToken;
    uint256 public lastAmount;
    address public lastPayer;
    bool public shouldRevert;

    function setShouldRevert(bool v) external {
        shouldRevert = v;
    }

    /// @notice Pull `amount` of `token` from `from` (the skimmer) into this contract.
    function pullToken(address token, address from, uint256 amount) external payable {
        if (shouldRevert) revert("MOCK_REVERT");
        require(IERC20Pull(token).transferFrom(from, address(this), amount), "PULL");
        lastToken = token;
        lastAmount = amount;
        lastPayer = from;
    }

    /// @notice Accept native value equal to expected net.
    function acceptNative() external payable {
        if (shouldRevert) revert("MOCK_REVERT");
        lastToken = address(0);
        lastAmount = msg.value;
        lastPayer = msg.sender;
    }

    receive() external payable {
        if (shouldRevert) revert("MOCK_REVERT");
        lastToken = address(0);
        lastAmount = msg.value;
        lastPayer = msg.sender;
    }
}
