# Free gas on arrival — runbook

New PulseChain users who bridge **$25+** from Ethereum on bagswap.me get **~3,000 PLS** sent to their
PulseChain wallet after the transfer arrives, so they can pay for their first swaps.

## How it works

1. Every Ethereum → PulseChain bridge built on the site ends its calldata with a public attribution marker:
   ERC-8021 schema 0, code `bagswap.me` (`GAS_DROP_MARKER` in `src/lib/gasDrop.ts`, 28 bytes). The bridge
   contracts ignore trailing calldata. `npm run test:gas-drop` checks this read-only on mainnet.
2. The page calls `POST /api/gas-drop/register` with the tx hash, which queues it for the sweep. Once the tracker
   sees the transfer arrive, it calls `POST /api/gas-drop/claim`.
3. The claim trusts nothing from the client except the tx hash. It re-reads the Ethereum tx, the receipt and the
   PulseChain `TokensBridged` event, applies the rules below, takes a lock, then sends a plain PLS transfer to the
   **event's recipient**.
4. A Vercel Cron job (`/api/gas-drop/sweep`, every 5 min on Pro) finishes bridges whose tab was closed.
   It also sends drops that were held back by the daily cap once the next UTC day starts.

## Rules (defaults, all env-overridable)

| Rule | Default | Env |
|---|---|---|
| Drop size | 3,000 PLS | `GAS_DROP_PLS` |
| Minimum received on PulseChain | $25 (stables = $1; ETH via Chainlink; HEX via Uniswap V2, conservative) | `GAS_DROP_MIN_USD` |
| One per PulseChain recipient **and** per Ethereum sender | lifetime | — |
| Recipient balance | < 500 PLS, and not a contract | `GAS_DROP_MAX_RECIPIENT_PLS` |
| Daily cap (UTC) | 100 | `GAS_DROP_DAILY_CAP` |
| Lifetime budget | 3,000,000 PLS | `GAS_DROP_BUDGET_PLS` |
| Bridge age | < 7 days | `GAS_DROP_MAX_AGE_DAYS` |
| Per-IP limit | 10 claim/register requests per hour (IPs stored hashed) | `GAS_DROP_IP_LIMIT` |
| Marker required | yes | — |
| Low wallet | offer hides below 5 drops + gas | — |
| Gas price ceiling for the drop tx | 2,000,000 gwei | `GAS_DROP_MAX_GWEI` |

## Environment (Production only)

| Variable | Purpose |
|---|---|
| `GAS_DROP_ENABLED` | **Kill switch.** The offer is off unless this is exactly `true`. |
| `GAS_DROP_PRIVATE_KEY` | Dedicated drop wallet key. Sensitive, Production only. Never reuse another wallet. |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Upstash Redis REST endpoint (injected by the Marketplace integration). `UPSTASH_REDIS_REST_*` also works. |
| `CRON_SECRET` | Vercel sends it to the cron route; the sweep refuses requests without it. |
| `ETH_RPC`, `PULSECHAIN_RPC` | Optional preferred RPCs (public fallbacks built in). |

If the key, the store or the switch is missing, nothing is sent and the offer stays hidden (fails closed).
Preview deployments get none of these variables, so they never send.

## Turning it on

1. Provision the store: accept the Upstash Marketplace terms for the team, then run
   `vercel integration add upstash/upstash-kv --plan free -m primaryRegion=iad1 -m eviction=false -m autoUpgrade=false -n bagswap-gas-drop -e production`.
2. Fund the drop wallet with PLS (about one week of budget, ~1,000,000 PLS).
3. Set `GAS_DROP_ENABLED=true` for Production and redeploy.
4. Check `GET /api/gas-drop/status`. It should return `"offer":"on"`.

**Turn it off:** set `GAS_DROP_ENABLED` to anything else and redeploy. Moving the PLS out of the wallet also hides
the offer.

**Rotate the key:** create a new wallet, move the funds, update `GAS_DROP_PRIVATE_KEY`, then redeploy.

## Monitoring

Function logs emit one JSON line per event: `gas-drop.sent` (with `dropTxHash`), `gas-drop.ineligible`,
`gas-drop.send-failed` and `gas-drop.sweep`. If a claim record gets stuck in `sending` (the function died between
the reservation and the broadcast), it is never auto-retried. Check the drop wallet's history on PulseScan before
clearing `gd:tx:<hash>`.
