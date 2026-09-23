# BagSwapFeeRouter — external audit package

**Date:** 2026-09-23  
**Requester:** David Kirkham (BagSwap)  
**Status:** Contract is live and **unaudited**. This package is for engaging a reviewer.

## In-scope contract (live)

| Field | Value |
| --- | --- |
| Network | PulseChain (chain id **369**) |
| Address | `0xa1101Fd313FaAb56594121634aCad9C7e8E6Ace6` |
| Source | `contracts/src/BagSwapFeeRouter.sol` @ GitHub `DavidKirkham/bagswap` |
| Solidity | 0.8.24 |
| Proxy? | **No** (immutable implementation) |
| Fee | **30 bps** immutable |
| Treasury | `0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5` |
| YBAC | `0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4` |
| Burn | `0x000000000000000000000000000000000000dEaD` |
| WPLS | `0xA1077a294dDE1B09bB078844df40758a5D0f9a27` |
| Owner (today) | `0x2ed4699b146cd236c483b84c6a229f67ec25ec26` (EOA — migrate to multisig) |
| Owner powers | `pause` / `unpause`, `transferOwnership`, `rescue` only — **cannot** change fee, treasury, YBAC, burn, or router allowlist |

Whitelisted routers (constructor): PulseX V2, PulseX V1, 9inch V2, SparkSwap V2.

## Threat model / ask the auditor to focus on

1. ERC-20 pull / approve / router interaction (weird tokens, reentrancy, approval race).
2. Fee skim vs net swap accounting; burn fallback to treasury; surplus sweep to treasury.
3. Native PLS paths (`swapExactETHForTokens` / `…ForETH`).
4. Path validation / router allowlist bypass.
5. Pause and rescue abuse (availability / dust, not fee diversion).
6. Integration assumptions vs the BagSwap frontend (`Order` ABI encoding).

## Out of scope (unless quoted separately)

- Full BagSwap React frontend  
- PulseX / 9inch / SparkSwap router implementations  
- LI.FI aggregator  
- Token list curation  

## Suggested engagement size

Small focused review (1–3 auditors, ~3–7 days): single non-upgradeable router ~500–700 LOC + Foundry tests in `contracts/test/`.

## Artifacts in this folder

- `SCOPE.md` — engagement one-pager for vendors  
- `OWNER-MULTISIG.md` — how to move ownership off the EOA  
- `VENDOR-SHORTLIST.md` — firms that do Solidity audits (get current quotes)  
- Source: pull latest from https://github.com/DavidKirkham/bagswap/tree/main/contracts  

## Verification commands (auditor)

```bash
forge test --root contracts --no-match-path 'test/fork/*' -vv
# optional fork
forge test --root contracts --match-path 'test/fork/*' -vv
```

On-chain view checks (any PulseChain RPC):

```text
feeBps() → 30
paused() → false
owner() → 0x2ed4…ec26
treasury() / ybac() / burnAddress() / wpls() → as table above
```
