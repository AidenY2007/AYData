// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Fixed-supply AYD token. The entire supply is minted at deployment
/// to `initialHolder` (the AYDataEngine contract). There is no further
/// minting or burning — all movement happens via plain ERC20 transfers
/// initiated by AYDataEngine as a normal token holder/spender.
contract AYDToken is ERC20 {
    uint256 public constant TOTAL_SUPPLY = 100 ether; // 100 AYD, 18 decimals

    constructor(address initialHolder) ERC20("AYData Token", "AYD") {
        _mint(initialHolder, TOTAL_SUPPLY);
    }
}
