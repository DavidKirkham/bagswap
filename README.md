# BagSwap

BagSwap is a **browser-first, multi-chain AMM DEX** (web + Electron) with **PulseChain (369) as a first-class network**. PulseChain swaps are **PulseX V2-compatible** (verified constant-product router/factory). Other EVMs use an aggregator when a verified backend exists. Navy / teal visual identity. Independent software — not affiliated with PulseX, PulseChain, LI.FI, or Switch.

**Nothing is unhackable.** This software is **unaudited**. Use at your own risk. See [SECURITY.md](./SECURITY.md).

## Visual identity

Theme tokens live in `src/styles/tokens.css` (landing, DEX, and Electron chrome all consume them):

| Token | Value | Use |
| --- | --- | --- |
| `--bg` / `--bg-deep` | `#0b1220` / `#080e18` | Page background |
| `--surface` / `--surface-2` | `#151c2c` / `#1c2438` | Cards / elevated panels |
| `--line` | `#2a3548` | Borders |
| `--text` / `--text-muted` | `#f8fafc` / `#94a3b8` | Primary / secondary copy |
| `--accent` / `--accent-strong` | `#22d3ee` / `#06b6d4` | CTAs, active tabs, links, focus |
| `--on-accent` | `#082f49` | Text on teal/rose (WCAG AA) |
| `--violet` | `#818cf8` | Sparse highlights / charts |
| `--success` / `--danger` | `#34d399` / `#fb7185` | Positive / price-impact |

BagSwap wordmark + bag icon stay; the bag is recolored teal.

## What this is

- **106 EVM networks** in `src/config/networks.json` (searchable chain switcher, favorites, `wallet_addEthereumChain` with RPC / explorer / native currency). Full table: [CHAINS.md](./CHAINS.md).
- **PulseChain 369**: PulseX V2 + V1, 9inch V2, SparkSwap V2 (best-output among verified factories) + **Switch limit orders**
- **65 chains**: same-chain swaps via the public [LI.FI](https://li.quest) quote API (`swapBackend: "lifi"`). No fake router addresses.
- **40 chains**: network switch / add-to-wallet / token browse only until a verified backend exists (`swapBackend: "none"`)
- Injected EIP-1193 wallets + WalletConnect in any modern browser
- BagSwap interface fee: **30 bps (0.30%)** on production market swaps — **50% buy & burn YBAC**, **50% treasury** `0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5`
- Wrong-network banner; switching chains resets the pair; quotes never mix across chains

Non-EVM (Solana, Bitcoin) is **not** included. EVM-first.

## Routing

| Chain class | Count | How swaps work | Limits | Fee |
| --- | --- | --- | --- | --- |
| PulseChain `369` | 1 | Quotes PulseX V2, PulseX V1, 9inch V2, and SparkSwap V2 independently (`getPair` + ≤3 hops). Executes the best output on that venue’s verified router. With `VITE_FEE_ROUTER` set, exact-input swaps go through `BagSwapFeeRouter` so the fee and the swap are one transaction. | Switch EIP-712 + SwitchPLSFlow | 30 bps of **input**, then 50% treasury / 50% YBAC buy-and-burn |
| LI.FI-supported EVMs | 65 | `GET https://li.quest/v1/quote` (same-chain) then the returned `transactionRequest`. Re-quoted with the connected wallet before send. | UI shows unsupported | Same 30 bps skim; YBAC burn is PulseChain-only so the burn half falls back to treasury |
| Other registry EVMs | 40 | No swap call — “no verified backend” / coming soon. Add-to-wallet still works. | Unsupported | No swap, so no fee |
| Wrap native ↔ wrapped | where `wrappedNative` is known (43) | WETH9 `deposit` / `withdraw` | — | No BagSwap fee |

Quotes never mix across chains. PulseChain opens on native PLS / YBAC when the URL has no pair override. Switching to another network resets the pair to that chain’s native token vs a known quote token (USDC/USDT) when listed, otherwise wrapped native.

Registry maintenance: `src/config/networks.json` generated from [viem/chains](https://viem.sh) + [LI.FI `/v1/chains`](https://li.quest/v1/chains), curated for usage (no testnets). Re-generate with `npm run networks:enrich`. **Do not invent routers.** Unverified chains stay `swapBackend: "none"`.

## Protocol fee

Production (`.env.production`, used by `vite build` / desktop):

```
VITE_FEE_RECIPIENT=0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5
VITE_FEE_BPS=30
```

- Address is EIP-55 checksummed (`viem.getAddress`).
- **Market swaps:** 30 bps of **input** is skimmed, then the remainder is swapped. The quote uses the net amount so the UI is not lying about output.
- **PulseChain exact-input (when `VITE_FEE_ROUTER` is set):** one user transaction after any ERC-20 `approve` of `BagSwapFeeRouter`. That call pulls the full input (or uses `msg.value` for PLS), sends **50% of the fee to treasury**, buy-and-burns **50% to YBAC** (or sends that half to treasury if the burn route reverts), and swaps the rest to the user. There is no separate fee-transfer popup. Deploy steps: [contracts/DEPLOY.md](./contracts/DEPLOY.md).
- **PulseChain before the router is configured, and all LI.FI chains:** the same 30 bps split is still done in the wallet as separate transfers before the swap. LI.FI is intentionally not routed through the fee router — an arbitrary aggregator target would be an open call. YBAC burn is PulseChain-only, so on LI.FI the burn half goes to treasury.
- **Split of that 30 bps:**
  - **50% treasury** → `0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5`.
  - **50% buy & burn YBAC** → swap the fee token to YBAC (`0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4`) on a whitelisted PulseChain venue with recipient `0x000000000000000000000000000000000000dEaD`. If the fee token *is* YBAC, that half is transferred directly to the dead address (no self-swap). PulseX V2 WPLS/YBAC pair: `0x0eD8A8565e89f0bf6ecec19d6a8b333a29a80374`.
  - **No YBAC route** (no pool, not PulseChain, or the burn swap would revert): that half is sent to treasury instead and the UI/activity log warns. Swaps are not bricked.
- Odd wei of the fee goes to treasury (`burn = fee / 2`). Exact-output quotes (typing the receive field) still do not skim a fee, matching the previous UI. Wrap/unwrap is not charged.
- The UI **cannot** change the recipient, burn address, or fee rate. Missing/invalid env **fails closed** (fee off) instead of sending to a random address. The fee router checks on-chain `feeBps`, treasury, YBAC, and burn address against this build before it sends.
- **Limit orders:** fills are performed by Switch operators, not BagSwap’s PulseX/LI.FI path. BagSwap sets Switch `partnerAddress` to the treasury when the fee is enabled (Switch partner share of *Switch’s* fee). There is no extra 30 bps input skim on limit place, because an unfilled order would still have paid.
- **Not taken yet:** wrap/unwrap; chains with `swapBackend: "none"`; limit-order fills themselves.

### Verify a YBAC burn on PulseScan

1. Open the fee buy-and-burn (or direct-burn) transaction on [scan.pulsechain.com](https://scan.pulsechain.com).
2. Token transfers: look for **YBAC** `0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4` **to** `0x000000000000000000000000000000000000dEaD`.
3. Direct burns (when you pay the fee in YBAC) are a single ERC-20 `transfer` to that dead address. Buy-and-burns are a router swap whose `to` is the dead address (YBAC never sits in the trader’s wallet).
4. The dead wallet’s YBAC balance on PulseScan is the cumulative burn (plus anyone else’s sends to `dEaD`).

Featured landing pair / share URL:

```
https://bagswap.me/swap?chain=369&from=PLS&to=0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4
```

`from` / `to` also accept `input` / `output`. `from=PLS` (or `NATIVE`) selects Pulse; `to` may be the YBAC contract or the symbol `YBAC`.

Local `.env.example` leaves `VITE_FEE_RECIPIENT` empty so `npm run dev` does not take production fees unless you opt in.

## Limit orders (PulseChain — required)

Protocol: **Switch Limit Orders** on PulseChain. Other chains show a clear unsupported state.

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

PulseX V1 is still quoted (LP fee-accounting bug). Swaps on it are simulated before send, and its router is in the fee-router allowlist.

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

- `VITE_LIFI_API_KEY` — higher LI.FI rate limits (never commit; quotes work without a key). If the key is missing, BagSwap still quotes the public `https://li.quest/v1` endpoint and shows aggregator errors instead of breaking.
- `VITE_LIFI_API_URL` — override aggregator base URL
- `VITE_PULSECHAIN_RPC` / settings RPC override (PulseChain)
- `VITE_TOKEN_LIST_URL` — extra token-list JSON (PulseChain)
- `npm run networks:enrich` — refresh LI.FI backends, RPCs, token lists (does not invent routers)
- `npm run test:fee-router` — Foundry tests for `BagSwapFeeRouter` (install [Foundry](https://book.getfoundry.sh/getting-started/installation) first). `npm run test:fee-router:fork` runs one PulseChain fork swap.

Desktop: `npm run desktop:dev` / `npm run desktop:build:win`. Scheme `bagswap://`. Electron `openExternal` allowlist: `https`, `wc`, `bagswap`. Production desktop bundles use `ELECTRON_BUILD=1` so assets stay relative for `file://`.

## Public website (bagswap.me)

One Vite/React app. Marketing and the DEX ship together.

| Path | Page |
| --- | --- |
| `/` | Marketing site (hero, features, chains, download, fees) |
| `/swap` | DEX — market + limit swap |
| `/app` | Alias → `/swap` |
| `/pool` | PulseX V2 liquidity (PulseChain) |
| `/explore` | Token lists |
| `/portfolio` | Balances + local activity |
| `/bridge` | Ethereum ⇄ PulseChain via the official PulseChain bridge. `?from=pulsechain` selects PulseChain → Ethereum (send on PulseChain, then claim on Ethereum once validators sign; claims can be resumed from a PulseChain tx hash). No BagSwap fee; `npm run verify:bridge` re-checks the contracts in both directions (Node 22.6+) |

Legacy `#/swap` hashes redirect to `/swap` on the web. The desktop app still uses hash routes under `file://` and opens on Swap.

### Deploy on Vercel

1. Import [DavidKirkham/bagswap](https://github.com/DavidKirkham/bagswap) (Framework Preset: Vite, output `dist`, `npm run build`).
2. Production env is already in `.env.production` (WalletConnect + fee recipient). Add `VITE_LIFI_API_KEY` in the Vercel project only if you want higher aggregator limits — never commit it.
3. After the first deploy you get a URL like `https://bagswap.vercel.app` (Vercel may append a hash). Confirm `/` is the landing and `/swap` loads the DEX.

`vercel.json` already: SPA fallback to `index.html`, `/switch-api` proxy to Switch, CSP headers.

### Point bagswap.me (Squarespace Domains) at Vercel

bagswap.me currently uses **Squarespace nameservers**. You can keep them and add records in Squarespace DNS, or change nameservers to Vercel.

**Option A — keep Squarespace nameservers (recommended if email/other DNS stays at Squarespace)**

In Squarespace → Domains → bagswap.me → DNS:

| Type | Host | Data | TTL |
| --- | --- | --- | --- |
| A | `@` | `76.76.21.21` | default |
| CNAME | `www` | `cname.vercel-dns.com` | default |

Then in Vercel → Project → Settings → Domains → add `bagswap.me` and `www.bagswap.me`. Set `bagswap.me` as the primary and redirect `www` → apex (or the reverse). Vercel will issue HTTPS.

If Vercel shows a different A/CNAME after you add the domain, use **those** values — they override the table above.

**Option B — Vercel nameservers**

In Vercel, add `bagswap.me` and choose “Nameservers”. Copy `ns1.vercel-dns.com` / `ns2.vercel-dns.com` (or whatever Vercel displays) into Squarespace → Domain → Nameservers. Apex and www are then managed entirely by Vercel.

`bagswap.com` can be added later as an alias on the same Vercel project with the same A/CNAME pattern.

### Production metadata

`index.html` sets title, description, canonical `https://bagswap.me/`, Open Graph / Twitter image `https://bagswap.me/og.png` (1200×630), and favicon `/favicon.svg`.

## Security (short)

- Slippage + deadline always; high impact needs typed `CONFIRM`
- Exact allowances by default
- Simulate/eth_call before send when possible
- Wrong-network prompt; wallet must match the selected chain before a swap is sent
- CSP on the SPA; no `eval`; no seed-phrase prompts
- See [SECURITY.md](./SECURITY.md) and `npm audit` residual findings (many are Electron/WalletConnect transitive)

## License

GNU GPL-3.0-or-later. See `LICENSE`. Third-party open-source components are used under their licenses; required copyright attribution is in [NOTICE](./NOTICE) only — not in the product UI.
