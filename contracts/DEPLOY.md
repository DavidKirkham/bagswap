# Deploy BagSwapFeeRouter (PulseChain)

`BagSwapFeeRouter` is the contract that takes the 30 bps protocol fee **inside** the user’s swap. Until `VITE_FEE_ROUTER` is set, the website keeps the older separate fee transfers. Deploy this contract before pointing production at it. Do not merge a frontend that sets the address until the contract is live and the checks below pass.

The contract is **unaudited**.

## What is fixed at deploy time

These values are immutable. A wrong constructor argument means deploying a new contract, not calling a setter.

| Parameter | Value |
| --- | --- |
| Chain | PulseChain `369` |
| `feeBps` | `30` (the constructor reverts on any other rate) |
| Treasury | `0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5` |
| YBAC | `0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4` |
| Burn address | `0x000000000000000000000000000000000000dEaD` (constructor requires this exact address) |
| WPLS | `0xA1077a294dDE1B09bB078844df40758a5D0f9a27` |
| PulseX V2 router | `0x165C3410fC91EF562C50559f7d2289fEbed552d9` (`WPLS()`) |
| PulseX V1 router | `0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02` (`WPLS()`) |
| 9inch V2 router | `0xeB45a3c4aedd0F47F345fB4c8A1802BB5740d725` (`WETH()` returns WPLS) |
| SparkSwap V2 router | `0x76C08825b4A675FD6a17A244660BabeB4ADA79d5` (`WETH()` returns WPLS) |

Owner (constructor argument, **not** immutable): the address that may `pause` / `unpause`, `transferOwnership`, and `rescue` tokens accidentally sent to the contract. The owner **cannot** change the fee, treasury, YBAC, burn address, or router allowlist. Use a key you control (a hardware wallet is appropriate). It does not have to be the treasury.

Compiler: Solidity `0.8.24`, optimizer on, 200 runs, EVM version **shanghai** (PulseChain is Shanghai + Capella, not Cancun). `via_ir` is off.

## Deploy

Install [Foundry](https://book.getfoundry.sh/getting-started/installation), then from the repo:

```bash
cd contracts
forge install
export PRIVATE_KEY=0x...          # deployer; needs a little PLS for gas
export FEE_ROUTER_OWNER=0x...     # pause / rescue key
forge script script/DeployBagSwapFeeRouter.s.sol \
  --rpc-url https://rpc.pulsechain.com \
  --broadcast
```

The script logs the deployed address. `contracts/broadcast/` can contain the private key in simulation metadata — it is gitignored. Do not commit it.

There is no public PulseScan verifier wired into this script. After deploy, verify the source on [scan.pulsechain.com](https://scan.pulsechain.com) (flatten with `forge flatten src/BagSwapFeeRouter.sol` if the UI asks for a single file) using the compiler settings above. Constructor arguments are the owner you set, then the table above, with the four routers as an address array in that order.

## Check the deployment

Replace `$ROUTER` with the new address.

```bash
cast call $ROUTER "feeBps()(uint16)" --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "treasury()(address)" --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "ybac()(address)" --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "burnAddress()(address)" --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "wpls()(address)" --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "paused()(bool)" --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "allowedRouter(address)(bool)" 0x165C3410fC91EF562C50559f7d2289fEbed552d9 --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "allowedRouter(address)(bool)" 0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02 --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "allowedRouter(address)(bool)" 0xeB45a3c4aedd0F47F345fB4c8A1802BB5740d725 --rpc-url https://rpc.pulsechain.com
cast call $ROUTER "allowedRouter(address)(bool)" 0x76C08825b4A675FD6a17A244660BabeB4ADA79d5 --rpc-url https://rpc.pulsechain.com
```

Expect `30`, the treasury, YBAC, the dead address, WPLS, `false`, and `true` for each router.

## Turn it on in the app

In `.env.production` (and the host’s env, if it overrides the file):

```bash
VITE_FEE_ROUTER=0x...   # checksummed address from the deploy
```

Leave `VITE_FEE_RECIPIENT` and `VITE_FEE_BPS=30` as they are. The app refuses to send if the on-chain treasury, YBAC, burn address, WPLS, or `feeBps` disagree with the build.

Rebuild and deploy the frontend **after** the contract checks pass. Then do a small PulseChain ERC-20 → ERC-20 swap:

1. Wallet shows an `approve` of the fee router only if allowance is short.
2. The next prompt is a single swap to the fee router — not a “Sending TOKEN to treasury” transfer.
3. On PulseScan, that swap’s token transfers include the treasury half and, when a YBAC route exists, YBAC arriving at `0x000…dEaD`.
4. PLS input is the same shape with `msg.value` and no approve.

## Tests before mainnet value

```bash
npm run test:fee-router
PULSE_RPC=https://rpc.pulsechain.com npm run test:fee-router:fork
```

The fork test deploys the router against live PulseX V2 and swaps 10,000 PLS to HEX, asserting the treasury received 15 PLS (half of 30 bps) and the dead address’s YBAC balance increased.

## Scope that is still the old flow

- **LI.FI chains.** The aggregator returns an arbitrary transaction. Sending that through this contract would be an open call, so those swaps still transfer the fee first. The burn half goes to treasury off PulseChain.
- **Exact-output quotes** (amount typed in “You receive”). The previous UI did not skim a fee on those, and this router is not used for them.
- **Wrap / unwrap** and chains with no swap backend. No fee.
- **Limit orders.** Still Switch’s partner fee, not this 30 bps skim.

Adding a venue later requires a new deployment. The owner cannot push a new router.
