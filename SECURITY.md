# Security

BagSwap is **not unhackable**. It is unaudited interface software. Anyone who tells you a DEX UI is unhackable is selling a story. This document describes what we actually harden, what we cannot prevent, and how to report issues.

## Threat model

In scope:

- Accidental unlimited approvals
- Obvious phishing-token UX
- Wrong-network swaps
- Silent fee-recipient changes in the UI
- Electron renderer escaping to Node
- Trivial XSS via `dangerouslySetInnerHTML` / `eval` (not used)

Out of scope (you still have to protect yourself):

- Compromised or malicious wallet extensions
- Compromised RPC operators returning bad state
- Smart-contract bugs in PulseX, Switch, LI.FI, or tokens
- Operator/filler MEV on limit orders
- DNS / hosting / supply-chain attacks on this repository’s deploy
- Social engineering (“sign this” / “seed phrase”)

## Transaction safety

- Swaps always pass slippage and a deadline into the selected venue’s constant-product router (PulseX V2/V1, 9inch V2, or SparkSwap V2 on PulseChain).
- Price impact ≥ ~5% warns; ≥ ~15% requires typing `CONFIRM`. Expert mode is **off by default** and does not skip that typed confirm.
- Where the RPC allows it, BagSwap `eth_call` / `simulateContract` dry-runs fee transfers, approvals, and swaps, and surfaces revert reasons.
- ERC-20 allowances default to the **exact** swap amount. Unlimited `MaxUint256` is an explicit settings opt-in with a warning.
- Confirm preview shows amounts, BagSwap fee + truncated recipient, route, and chain id.

## Fee integrity

Production builds bake:

- `VITE_FEE_RECIPIENT=0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5` (EIP-55 checksum verified)
- `VITE_FEE_BPS=30` (0.30%)

There is **no settings control** to change the recipient. Invalid / missing / zero addresses **fail closed** (no fee taken) instead of sending to a guessed address. Market swaps skim **30 bps of input**, then send **50% to treasury** `0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5` and **50% buy-and-burn YBAC** to dead address `0x000000000000000000000000000000000000dEaD` (router recipient on a real PulseChain swap, or a direct YBAC `transfer` if the fee token is already YBAC). If there is no YBAC route, that half goes to treasury with a warning — swaps are not bricked.

On PulseChain, once `VITE_FEE_ROUTER` points at `BagSwapFeeRouter`, that skim and the user’s exact-input swap are **one transaction**. The contract’s fee rate, treasury, YBAC, burn address, and venue list are **immutable**. The owner can pause swaps and rescue tokens that were sent to the contract by mistake; the owner cannot redirect fees. Swaps pull from `msg.sender` only, and there is no arbitrary-call function. The contract is **unaudited**. Until the router address is set, PulseChain keeps the older separate fee transfers so a frontend deploy does not silently drop fees. LI.FI chains still use those separate transfers. Wrap/unwrap does not take a fee. Chains with no swap backend cannot take a fee. Burns are on-chain only; the UI does not increment a fake burn counter.

Limit fills are executed by Switch operators, not BagSwap’s swap path. BagSwap sets Switch `partnerAddress` to the same fee recipient when configured. That is Switch’s partner split of *their* protocol fee, not a second 30 bps BagSwap skim.

## Token / phishing defenses

- Curated vs list vs imported tokens are labeled.
- Pasting an unknown address shows an unverified-contract warning. We do **not** claim honeypot detection.
- Explorer links use `rel="noopener noreferrer"`.
- `shell.openExternal` in Electron only allows `https:`, `wc:`, `bagswap:`, and localhost `http` for WalletConnect.

## App / browser

- CSP on `index.html`, Vite dev, and preview: no `object`, no `eval` in production script-src, `connect-src` allows `https:`/`wss:` because the chain registry uses many public RPCs.
- React text rendering only; no HTML injection helpers.
- Electron: `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webSecurity: true`.
- BagSwap never asks for seed phrases or private keys.

## Limit orders (PulseChain)

- EIP-712 domain binds `chainId` 369, `SwitchLimitOrder` name/version, and the **live** `verifyingContract` from `GET /limit-orders/config`.
- Signed fields include maker, tokens, amounts, deadline, nonce, fee mode, recipient, unwrap, partner.
- Nonces are unique per maker; `invalidateNonce` is on-chain cancel (replay-safe once used/invalidated).
- Fillers: Switch operators. They pull tokens from the maker when the signed min-out is achievable. You must keep balance + allowance until fill or cancel.
- Native PLS uses on-chain SwitchPLSFlow escrow (`createOrder` / `cancelOrder`).
- Switch’s orderbook API CORS-allows `switch.win` only; BagSwap uses a same-origin `/switch-api` proxy (Vite/Vercel/Netlify) or Electron IPC so browsers can submit/list.

## What you must still do

1. Verify the site / app origin before connecting.
2. Read every wallet prompt (token, spender, chain id, value).
3. Prefer hardware wallets and revoke unused approvals.
4. Treat custom tokens as hostile until proven otherwise.
5. Do not use BagSwap with funds you cannot afford to lose.

## Dependency audit

`npm audit --omit=dev` (2026-09-22): **25 findings** (24 moderate, 1 high). The high issue is `ws` via nested WalletConnect/viem copies. `npm audit fix --force` would jump to wagmi v3 (breaking). Residual risk is in wallet-connector stacks BagSwap does not vendor. Re-run audit before each release.

## Reporting

Open a GitHub issue on [DavidKirkham/bagswap](https://github.com/DavidKirkham/bagswap) with “security” in the title. Do not attach private keys.

BagSwap includes third-party open-source libraries under their own licenses (see [NOTICE](./NOTICE) and `LICENSE`). That is license attribution only — the product UI does not use third-party brand names or marks.
