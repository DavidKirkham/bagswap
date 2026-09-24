# Deploy BagSwapFeeSkimmer (LI.FI chains)

David signs in Remix / MetaMask. Agents do **not** broadcast deploys.

## What this is

`BagSwapFeeSkimmer` pulls the user’s gross input in one transaction, sends **100% of the 30 bps fee to treasury**, then calls the allowlisted LI.FI Diamond with the **net** amount. No YBAC buy-and-burn. PulseChain stays on `BagSwapFeeRouter`.

The contract is **unaudited**.

## Remix steps

1. Open [Remix](https://remix.ethereum.org).
2. Create a file and paste `BagSwapFeeSkimmer.sol` from this folder (or `contracts/src/BagSwapFeeSkimmer.sol`).
3. Compiler: **0.8.24**, optimizer **enabled**, runs **200**.
4. Connect MetaMask to the target network.
5. Deploy with constructor args from `CONSTRUCTOR.md` for that chain.
6. Verify on the chain explorer (flatten if needed).
7. Record the six addresses.

Repeat for: Ethereum, Avalanche, Base, Arbitrum One, BSC, Polygon.

## After deploy — env for the frontend

Preferred (single JSON map):

```bash
VITE_FEE_SKIMMERS={"1":"0x…","56":"0x…","137":"0x…","8453":"0x…","42161":"0x…","43114":"0x…"}
```

Optional per-chain overrides (win over the JSON entry if both are set):

```bash
VITE_FEE_SKIMMER_1=0x…
VITE_FEE_SKIMMER_56=0x…
VITE_FEE_SKIMMER_137=0x…
VITE_FEE_SKIMMER_8453=0x…
VITE_FEE_SKIMMER_42161=0x…
VITE_FEE_SKIMMER_43114=0x…
```

Leave empty / omit keys to **waive** the fee on that chain (fail-closed). Keep existing:

```bash
VITE_FEE_RECIPIENT=0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5
VITE_FEE_BPS=30
VITE_FEE_ROUTER=0x…   # Pulse only
```

Rebuild / redeploy the frontend **after** addresses are live. Merging code with empty skimmer slots is safe: LI.FI swaps stay fee-waived until env is set.

## Quick checks per chain

Replace `$SKIMMER`:

```bash
cast call $SKIMMER "feeBps()(uint16)" --rpc-url $RPC
cast call $SKIMMER "treasury()(address)" --rpc-url $RPC
cast call $SKIMMER "wrappedNative()(address)" --rpc-url $RPC
cast call $SKIMMER "paused()(bool)" --rpc-url $RPC
cast call $SKIMMER "allowedTarget(address)(bool)" 0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE --rpc-url $RPC
```

Expect `30`, the treasury, the chain wrapped native, `false`, and `true`.

## How a user swap works

1. Wallet approves the **skimmer** for the **gross** ERC-20 amount (native needs no approve).
2. App quotes LI.FI with `fromAmount = net`, `fromAddress = skimmer`, `toAddress = user`.
3. User sends one tx to `executeTokens` / `executeNative` on the skimmer.
4. Skimmer: pull gross → transfer fee to treasury → approve LI.FI spender for net → call Diamond → clear approval.
5. If the LI.FI call reverts, the whole tx reverts (fee is not kept).

## Open risks / notes

- LI.FI `toAddress` is supported by the public quote API; if a route ignores it, output could land on the skimmer (owner can `rescue`).
- LI.FI Diamond `0x1231…EaE` is the common multi-chain address; if a chain returns a different `transactionRequest.to`, the skimmer will reject until the owner `setAllowedTarget`s it.
- Fee-on-transfer tokens revert (`FOT`); the UI already runs `assertNoTransferTax` for LI.FI.
