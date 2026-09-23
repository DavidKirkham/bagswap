# Move BagSwapFeeRouter owner to a multisig (audit M3)

**Why:** Today `owner` is EOA `0x2ed4699b146cd236c483b84c6a229f67ec25ec26`. That key can pause all atomic swaps and `rescue` stranded dust. It **cannot** steal the 0.30% fee parameters (immutable). Still, a compromised owner key is a DoS + dust risk.

## Recommended end state

- 2-of-3 (or 2-of-2) Safe (Gnosis Safe) on **PulseChain** as `owner`  
- Signers on hardware wallets  
- Keep a documented pause runbook

## Steps

### 1. Create a PulseChain Safe

1. Open a Safe UI that supports PulseChain (chain 369), or use Safe{Wallet} with a custom network if needed.  
2. Create a new Safe; add 2–3 signer addresses you control.  
3. Confirm the Safe address on PulseScan: https://scan.pulsechain.com/

If Safe-on-PulseChain is awkward, a **hardware-wallet-only EOA** used solely for ownership is better than a hot MetaMask seed — but multisig is preferred.

### 2. Call `transferOwnership` from the current owner

Contract: `0xa1101Fd313FaAb56594121634aCad9C7e8E6Ace6`

Function: `transferOwnership(address nextOwner)`

ABI snippet:

```json
[{
  "type": "function",
  "name": "transferOwnership",
  "stateMutability": "nonpayable",
  "inputs": [{"name": "nextOwner", "type": "address"}],
  "outputs": []
}]
```

**Remix:** Connect MetaMask as the current owner → PulseChain → load contract at the address → `transferOwnership` → paste Safe address → confirm.

**cast (foundry):**

```bash
cast send 0xa1101Fd313FaAb56594121634aCad9C7e8E6Ace6 \
  "transferOwnership(address)" \
  <SAFE_OR_NEW_OWNER> \
  --rpc-url https://rpc.pulsechain.com \
  --private-key <OWNER_KEY>
```

Prefer hardware / Remix over pasting a raw key.

### 3. Verify

```bash
cast call 0xa1101Fd313FaAb56594121634aCad9C7e8E6Ace6 "owner()(address)" --rpc-url https://rpc.pulsechain.com
```

Expect the Safe (or new owner). `paused()` should still be false unless you paused.

### 4. After transfer

- Store Safe address in your password manager / runbook  
- Test `pause` / `unpause` once from the Safe (optional) during a low-traffic window  
- Tell BagSwap ops (this agent) the new owner so docs/audit package stay current  

## What BagSwap cannot do for you

Ownership transfer **must** be signed by the current owner key. No assistant can move ownership without that signature.
