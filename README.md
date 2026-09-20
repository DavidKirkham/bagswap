# BagSwap

BagSwap is a PulseChain-only DEX interface (web + desktop) derived from the official Uniswap V2 interface and Uniswap V2 SDK. It talks to **PulseX V2** — the Uniswap-V2-compatible AMM on PulseChain mainnet — and is branded independently of Uniswap and PulseX.

**BagSwap is an independent fork/rebrand. It is not affiliated with, endorsed by, or sponsored by Uniswap Labs, PulseX, or PulseChain.**

## What this is

- Default and only network: **PulseChain**, `chainId` **369**
- Swap UX against PulseX V2 routing (`@uniswap/v2-sdk` `bestTradeExactIn` / `ExactOut`, up to 3 hops)
- Two-panel desktop layout: kraft swap card on the left, market/route summary on the right
- Espresso / kraft / amber theme (no Uniswap pink, no unicorn)
- Electron desktop shell with Windows installer + portable `.exe` (macOS `.dmg` and Linux `.AppImage` configs included)

The product started from [Uniswap/interface@v2.6.5](https://github.com/Uniswap/interface/tree/v2.6.5) (the last Uniswap-V2-only tagged interface). The current app is a Vite + wagmi remake of that swap/pool flow so it can run on modern Node, WalletConnect v2, and PulseChain. License and attribution are preserved — see `LICENSE` and `NOTICE`.

## PulseChain configuration

Verified on 2026-09-20 against public RPCs (`eth_chainId` = `0x171` = 369). Re-check any time with `npm run verify:pulsechain`.

| Item | Address / value | Notes |
| --- | --- | --- |
| Chain id | `369` | PulseChain mainnet |
| Native token | PLS | 18 decimals |
| WPLS | `0xA1077a294dDE1B09bB078844df40758a5D0f9a27` | Wrapped Pulse; `symbol()` returns `WPLS` |
| PulseX V2 router | `0x165C3410fC91EF562C50559f7d2289fEbed552d9` | Explorer-labeled `PulseXRouter02`; `factory()` returns the V2 factory |
| PulseX V2 factory | `0x29eA7545DEf87022BAdc76323F373EA1e707C523` | Explorer-labeled `PulseXFactory`; `allPairsLength` ~187k |
| V2 `INIT_CODE_PAIR_HASH` | `0x5dff1ac2d132f5ac2841294c6e9fc0ebafae8d447fac7996ef21c21112f411f1` | Read from `INIT_CODE_PAIR_HASH()` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | Same CREATE2 address used on many EVM chains |
| Sample pair WPLS/PLSX | `0x149b2c629e652f2e89e11cd57e5d4d77ee166f9f` | `factory.getPair(WPLS, PLSX)` |

PulseX V1 (not used — documented fee bug on V1):

| Item | Address |
| --- | --- |
| V1 router | `0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02` |
| V1 factory | `0x1715a3E4A142d8b698131108995174F37aEBA10D` |
| V1 init hash | `0x59fffffddd756cba9095128e53f3291a6ba38b21e3df744936e7289326555d62` |

Sources cross-checked: [hexpulse PulseX docs](https://hexpulse.info/docs/pulsex), [PulseChain forum address list](https://www.pulsechain.forum/t/common-pulsechain-addresses/416), [pulsechain.com](https://pulsechain.com/) network details, and live `eth_call` against the contracts.

### Public RPCs

Defaults (override with env; never commit API keys):

- `https://rpc.pulsechain.com` (documented on pulsechain.com)
- `https://pulsechain-rpc.publicnode.com`
- `https://rpc-pulsechain.g4mm4.io`

### Token list

Shipped curated starter list (`public/tokenlist.json` + `src/config/tokens.ts`): **PLS, WPLS, PLSX, INC, HEX, eHEX, DAI, USDC, USDT, WETH, WBTC** — addresses match the public [Piteas PulseChain token list](https://github.com/piteasio/app-tokens) and common PulseChain address tables.

On load, BagSwap also merges `VITE_TOKEN_LIST_URL` (default: the Piteas JSON). You can paste any PRC-20 address to import an unlisted token. Bases used for multi-hop routing: WPLS, PLSX, HEX, INC, DAI, USDC.

**Assumption:** PulseX V2 is the canonical liquid AMM. BagSwap does not route through PulseX V1 or other PulseChain DEXes.

**Fee math:** Quotes use `@uniswap/v2-sdk` Uniswap V2 pair math (0.30%, `997/1000`). PulseX is a PancakeSwap-style fork and may use a slightly different LP fee. If PulseX’s fee is lower than 0.30%, quotes are conservative (min-out is easier to hit). If you observe systematic quote misses, treat this as the first thing to re-check.

Router `WETH()` / `WPLS()` getters both reverted on the public RPC at verification time; WPLS is therefore hardcoded from the documented / `symbol()`-checked address above.

## Web app

```bash
cp .env.example .env          # optional local overrides
npm install
npm run dev
```

Opens at http://127.0.0.1:5173

```bash
npm run build      # production web bundle -> dist/
npm run preview    # serve the production bundle
```

WalletConnect is enabled in production builds via committed `.env.production` (`VITE_WALLETCONNECT_PROJECT_ID`). Injected browser wallets (MetaMask, Rabby) also work without WalletConnect.

## Desktop app (Electron)

Dev (Vite + Electron):

```bash
npm run desktop:dev
```

Window title, tray tooltip, and app name are **BagSwap**.

WalletConnect in the desktop app:

- Project id is baked in at `vite build` time from `.env.production` (no extra env vars needed to run the `.exe`).
- Connect Wallet shows **WalletConnect**, which opens the QR modal for mobile wallets.
- Electron registers the custom URL scheme **`bagswap://`** (`app.setAsDefaultProtocolClient` + electron-builder `protocols`) so wallet apps can return a pairing URI.
- `wc:`, `https:`, and common wallet schemes opened by the QR modal are sent to the OS with `shell.openExternal`.
- Incoming `bagswap://` / `wc:` links are forwarded to the renderer over IPC (`protocol-url`). Pairing itself uses the WalletConnect v2 relay; the deep link mainly restores focus and passes a URI if a wallet redirects back.
- WalletConnect `metadata.url` is `https://github.com/DavidKirkham/bagswap` because `file://` is not a valid WC verify origin.

### Build installers

Artifacts land in `release/`.

```bash
npm run icons                 # writes build/icon.png
npm run desktop:build:win     # Windows NSIS installer + portable .exe
npm run desktop:build:linux   # AppImage
npm run desktop:build:mac     # DMG (needs macOS)
npm run desktop:build         # current-platform defaults
```

Typical Windows filenames:

- `release/BagSwap-Setup-1.0.1.exe` — NSIS installer
- `release/BagSwap-Portable-1.0.1.exe` — portable executable

Public downloads (GitHub Releases):

- https://github.com/DavidKirkham/bagswap/releases/download/v1.0.1/BagSwap-Setup-1.0.1.exe
- https://github.com/DavidKirkham/bagswap/releases/download/v1.0.1/BagSwap-Portable-1.0.1.exe

Building the Windows `.exe` from Linux/macOS requires [Wine](https://www.winehq.org/) (used by electron-builder for NSIS and rcedit). A 64-bit + 32-bit Wine install is needed (`wine32:i386` on Debian/Ubuntu). On Windows, run `npm run desktop:build:win` directly.

## Theme

Tokens live in `src/styles/tokens.css`:

- Espresso background `#0F0B08`
- Kraft / cream panels `#F3E6D4`
- Amber accent `#F5A524`

## License

GNU GPL-3.0-or-later. Uniswap interface and SDK are GPL-3.0-or-later; this derived work stays under the same license. See `LICENSE` and `NOTICE`.

## Follow-ups

- Prefer a dedicated PulseChain RPC (the public endpoints can rate-limit).
- Optional: quote PulseX V1 as a comparison path, or add other PulseChain AMMs.
- Optional: signed Uniswap token-list hosting and analytics.
