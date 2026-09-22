# BagSwap

BagSwap is a **browser-first, multi-chain DEX interface** (web + Electron) with **PulseChain (369) as a first-class network**. It is derived from the Uniswap V2 interface/SDK, rebranded (espresso / kraft / amber), and is **not affiliated with Uniswap Labs, PulseX, PulseChain, LI.FI, or Switch**.

**Nothing is unhackable.** This software is **unaudited**. Use at your own risk. See [SECURITY.md](./SECURITY.md).

## What this is

- **106 EVM networks** in `src/config/networks.json` (searchable chain switcher, favorites, `wallet_addEthereumChain`)
- **PulseChain 369**: PulseX V2 AMM swaps (verified router/factory/init hash) + **Switch limit orders**
- **65 chains**: same-chain swaps via the public [LI.FI](https://li.quest) quote API (`swapBackend: "lifi"`). No fake router addresses.
- **40 chains**: network switch / add-to-wallet / token browse only until a verified backend exists (`swapBackend: "none"`)
- Injected EIP-1193 wallets + WalletConnect in any modern browser
- BagSwap interface fee: **30 bps (0.30%)** to `0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5` on production market swaps

Non-EVM (Solana, Bitcoin) is **not** included. EVM-first.

## Routing

| Chain class | How swaps work | Limits |
| --- | --- | --- |
| PulseChain `369` | PulseX V2 via `@uniswap/v2-sdk` (`bestTradeExactIn` / `ExactOut`, ≤3 hops) | Switch EIP-712 + SwitchPLSFlow |
| LI.FI-supported EVMs | `GET https://li.quest/v1/quote` then the returned `transactionRequest` | UI shows unsupported |
| Other registry EVMs | No swap call — “no verified backend” | Unsupported |

Quotes never mix across chains. Switching networks resets the pair to that chain’s native token.

Registry maintenance: `src/config/networks.json` generated from [viem/chains](https://viem.sh) + [LI.FI `/v1/chains`](https://li.quest/v1/chains), curated for usage (no testnets). Re-generate when adding a chain; **do not invent routers**.

## Protocol fee

Production (`.env.production`, used by `vite build` / desktop):

```
VITE_FEE_RECIPIENT=0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5
VITE_FEE_BPS=30
```

- Address is EIP-55 checksummed (`viem.getAddress`).
- **Market swaps:** 30 bps of **input** is transferred to the recipient (`token.transfer` or native send), then the remainder is swapped. The quote uses the net amount so the UI is not lying about output.
- The UI **cannot** change the recipient. Missing/invalid env **fails closed** (fee off) instead of sending to a random address.
- **Limit orders:** fills are performed by Switch operators, not BagSwap’s PulseX/LI.FI path. BagSwap sets Switch `partnerAddress` to the same recipient when the fee is enabled (Switch partner share of *Switch’s* fee). There is no extra 30 bps input skim on limit place, because an unfilled order would still have paid.

Local `.env.example` leaves `VITE_FEE_RECIPIENT` empty so `npm run dev` does not take production fees unless you opt in.

## Limit orders (PulseChain — required)

Protocol: **Switch Limit Orders** on PulseChain.

- Live config: `GET https://quote.switch.win/limit-orders/config?network=pulsechain` (current V3 LO `0x2afBf0aB8d958a0227742F7a8BdA00c96372E4D7`, PLSFlow `0x0362177FF2ad25a33a879c881a5055575C63a4cE` as of 2026-09-22 — **always prefer the live payload**).
- ERC-20: approve SwitchLimitOrder → EIP-712 sign (`chainId` 369) → `POST /limit-orders`. Tokens stay in the wallet until a Switch operator fills.
- Native PLS: `SwitchPLSFlow.createOrder{value}` (on-chain escrow). Cancel: `cancelOrder(nonce)`.
- Cancel ERC-20: `invalidateNonce(nonce)` on the **order’s** `limitOrderContract`.
- List: `GET /limit-orders?network=pulsechain&owner=0x…`
- Switch API CORS is locked to `switch.win`. BagSwap uses `/switch-api` proxy (Vite, Vercel, Netlify `_redirects`) or Electron IPC.

### Test place + cancel in the browser

1. `npm install && npm run dev` → http://127.0.0.1:5173
2. Connect injected or WalletConnect; chain-switcher → **PulseChain (369)** (add chain if needed).
3. Swap → **Limit**. Pick a pair, sell amount, limit price, expiry (1 day / 1 week / 1 month / custom).
4. ERC-20: approve if asked, **sign** the typed data, wait until the UI says the order is `ACTIVE` (do not navigate away during POST).
5. Native PLS: one `createOrder` transaction; watch PulseScan.
6. **Open orders**: status, filled 0%/100% (Switch is all-or-nothing), explorer links, **Cancel** (on-chain).
7. Confirm cancel on PulseScan (`invalidateNonce` or `cancelOrder`).

## PulseX V2 (PulseChain)

Verified on 2026-09-20 (`npm run verify:pulsechain`):

| Item | Value |
| --- | --- |
| Chain id | 369 |
| WPLS | `0xA1077a294dDE1B09bB078844df40758a5D0f9a27` |
| Router | `0x165C3410fC91EF562C50559f7d2289fEbed552d9` |
| Factory | `0x29eA7545DEf87022BAdc76323F373EA1e707C523` |
| Init code | `0x5dff1ac2d132f5ac2841294c6e9fc0ebafae8d447fac7996ef21c21112f411f1` |

PulseX V1 is documented and unused (fee bug).

## Run

```bash
cp .env.example .env          # optional; production fee/WC live in .env.production
npm install
npm run dev                   # http://127.0.0.1:5173
npm run build
npm run preview
```

WalletConnect project id is baked in `.env.production`: `f726a097917412158d509d6024310b9f`.

Optional:

- `VITE_LIFI_API_KEY` — higher LI.FI rate limits (never commit)
- `VITE_PULSECHAIN_RPC` / settings RPC override (PulseChain)
- `VITE_TOKEN_LIST_URL` — extra Uniswap-format list (PulseChain)

Desktop: `npm run desktop:dev` / `npm run desktop:build:win`. Scheme `bagswap://`. Electron `openExternal` allowlist: `https`, `wc`, `bagswap`.

## Security (short)

- Slippage + deadline always; high impact needs typed `CONFIRM`
- Exact allowances by default
- Simulate/eth_call before send when possible
- CSP on the SPA; no `eval`; no seed-phrase prompts
- See [SECURITY.md](./SECURITY.md) and `npm audit` residual findings (many are Electron/WalletConnect transitive)

## License

GNU GPL-3.0-or-later. See `LICENSE` and `NOTICE`.
