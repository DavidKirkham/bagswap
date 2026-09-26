import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PublicClient } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import {
  BRIDGE_DEST_CHAIN_ID,
  BRIDGE_SOURCE_CHAIN_ID,
  FOREIGN_AMB_ABI,
  HOME_AMB_ABI,
  PULSECHAIN_BRIDGE,
  RELAYED_MESSAGE_EVENT,
  REQUIRED_SIGNATURES_FALLBACK
} from '@/config/bridge'
import { useBridgeList } from '@/hooks/useBridgeTracker'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import type { Hex } from '@/lib/bridge'
import {
  buildClaimCall,
  decodeSignedCount,
  describeReverseMessage,
  extractReverseSentAmount,
  extractSignatureRequest,
  messageHash,
  nextReverseStatus,
  REVERSE_OPEN_STATUSES,
  type ReverseTransferInfo
} from '@/lib/bridgeReverse'
import { getBridge, isReverse, listBridges, patchBridge, saveBridge, type ReverseBridge } from '@/lib/bridgeStore'
import { revertReason, simulateWrite } from '@/lib/simulate'

const POLL_MS = 20_000
const OPEN: readonly string[] = REVERSE_OPEN_STATUSES

// ------------------------------------------------------------------ reads

export type PulseTxInspection =
  | { kind: 'pending' }
  | { kind: 'reverted' }
  | { kind: 'no-message' }
  | { kind: 'invalid'; reason: string }
  | {
      kind: 'ok'
      from: Hex
      blockNumber: bigint
      messageId: Hex
      message: Hex
      info: ReverseTransferInfo
      sent: bigint
    }

/** Read a PulseChain tx and pull out the bridge message (UserRequestForSignature on the home AMB). */
export async function inspectPulseTx(pls: PublicClient, hash: Hex): Promise<PulseTxInspection> {
  let receipt
  try {
    receipt = await pls.getTransactionReceipt({ hash })
  } catch {
    return { kind: 'pending' }
  }
  if (receipt.status !== 'success') return { kind: 'reverted' }
  const request = extractSignatureRequest(receipt.logs)
  if (!request) return { kind: 'no-message' }
  let info: ReverseTransferInfo
  try {
    info = describeReverseMessage(request.encodedData)
  } catch (err) {
    return { kind: 'invalid', reason: err instanceof Error ? err.message : String(err) }
  }
  const sent = extractReverseSentAmount(receipt.logs, request.messageId)
  return {
    kind: 'ok',
    from: receipt.from,
    blockNumber: receipt.blockNumber,
    messageId: request.messageId,
    message: request.encodedData,
    info,
    sent: sent?.value ?? info.value
  }
}

export type SignatureState = { count: number; collected: boolean; required: number }

export async function readSignatureState(pls: PublicClient, message: Hex): Promise<SignatureState> {
  const hash = messageHash(message)
  const [signed, required] = await Promise.all([
    pls.readContract({ address: PULSECHAIN_BRIDGE.homeAmb, abi: HOME_AMB_ABI, functionName: 'numMessagesSigned', args: [hash] }),
    pls
      .readContract({ address: PULSECHAIN_BRIDGE.homeAmb, abi: HOME_AMB_ABI, functionName: 'requiredSignatures' })
      .catch(() => BigInt(REQUIRED_SIGNATURES_FALLBACK))
  ])
  return { ...decodeSignedCount(signed), required: Number(required) }
}

/** Fetch the collected validator signatures (signature(hash, i) for i < requiredSignatures). */
export async function readSignatures(pls: PublicClient, message: Hex, required: number): Promise<Hex[]> {
  const hash = messageHash(message)
  const sigs = await Promise.all(
    Array.from({ length: required }, (_, i) =>
      pls.readContract({
        address: PULSECHAIN_BRIDGE.homeAmb,
        abi: HOME_AMB_ABI,
        functionName: 'signature',
        args: [hash, BigInt(i)]
      })
    )
  )
  return sigs.filter((sig) => sig !== '0x')
}

/** Ethereum AMB: relayedMessages = executed at all; messageCallStatus = executed successfully. */
export async function readRelayed(eth: PublicClient, messageId: Hex): Promise<{ relayed: boolean; success: boolean }> {
  const [relayed, success] = await Promise.all([
    eth.readContract({ address: PULSECHAIN_BRIDGE.foreignAmb, abi: FOREIGN_AMB_ABI, functionName: 'relayedMessages', args: [messageId] }),
    eth.readContract({ address: PULSECHAIN_BRIDGE.foreignAmb, abi: FOREIGN_AMB_ABI, functionName: 'messageCallStatus', args: [messageId] })
  ])
  return { relayed: relayed || success, success }
}

/** Best effort: the Ethereum claim tx for a message claimed elsewhere (public RPCs only serve recent logs). */
export async function findClaimTx(eth: PublicClient, messageId: Hex): Promise<Hex | undefined> {
  const head = await eth.getBlockNumber()
  const WINDOW = 2_000n
  for (let i = 0n; i < 3n; i += 1n) {
    const toBlock = head - i * WINDOW
    const logs = await eth.getLogs({
      address: PULSECHAIN_BRIDGE.foreignAmb,
      event: RELAYED_MESSAGE_EVENT,
      args: { messageId },
      fromBlock: toBlock - WINDOW + 1n,
      toBlock
    })
    if (logs[0]?.transactionHash) return logs[0].transactionHash
  }
  return undefined
}

function applyStatus(item: ReverseBridge, obs: Parameters<typeof nextReverseStatus>[1], extra: Partial<ReverseBridge> = {}) {
  const status = nextReverseStatus(item.status, obs)
  if (status === item.status && Object.keys(extra).length === 0) return item
  const patch: Partial<ReverseBridge> = { ...extra, status }
  patchBridge(item.pulseTxHash, patch)
  return { ...item, ...patch }
}

const RELAY_FAILED =
  'The bridge executed this message on Ethereum but the token release failed. Open the official bridge to recover it.'

// ---------------------------------------------------------------- tracker

/** Polls open PulseChain → Ethereum transfers every 20 s: Sent → signatures → Ready to claim → Claimed. */
export function useReverseBridgeTracker() {
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  const [pulseBlock, setPulseBlock] = useState<bigint | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const busy = useRef(false)
  const bridges = useBridgeList()
  // Re-arm the poller whenever the set (or status) of open reverse transfers changes.
  const openKey = useMemo(
    () =>
      bridges
        .filter((b): b is ReverseBridge => isReverse(b) && OPEN.includes(b.status))
        .map((b) => `${b.pulseTxHash}:${b.status}`)
        .join(','),
    [bridges]
  )

  useEffect(() => {
    if (!eth || !pls || !openKey) return
    let cancelled = false

    async function checkOne(start: ReverseBridge) {
      let item = start
      if (item.status === 'sent') {
        const res = await inspectPulseTx(pls!, item.pulseTxHash)
        if (res.kind === 'pending' || cancelled) return
        if (res.kind === 'reverted') {
          applyStatus(item, { kind: 'receipt-reverted' }, { error: 'The PulseChain transaction reverted. Nothing was bridged.' })
          return
        }
        if (res.kind === 'no-message' || res.kind === 'invalid') {
          applyStatus(item, { kind: 'receipt-no-message' }, {
            error: res.kind === 'invalid' ? res.reason : 'No PulseChain bridge message found in this transaction.'
          })
          return
        }
        item = applyStatus(item, { kind: 'receipt-ok' }, {
          messageId: res.messageId,
          message: res.message,
          pulseBlock: res.blockNumber.toString(),
          expected: res.info.value.toString()
        })
      }
      if (!item.messageId || !item.message) return
      // Claimed already (here, in another tab, or by anyone — claims are permissionless)?
      const relayed = await readRelayed(eth!, item.messageId).catch(() => null)
      if (cancelled) return
      if (relayed?.relayed) {
        const claimTxHash = item.claimTxHash ?? (await findClaimTx(eth!, item.messageId).catch(() => undefined))
        if (cancelled) return
        applyStatus(item, { kind: 'relayed', success: relayed.success }, {
          ...(claimTxHash ? { claimTxHash } : {}),
          ...(relayed.success ? { claimedAt: item.claimedAt ?? Date.now(), error: undefined } : { error: RELAY_FAILED })
        })
        return
      }
      if (item.status === 'signing') {
        const sig = await readSignatureState(pls!, item.message).catch(() => null)
        if (!sig || cancelled) return
        applyStatus(item, { kind: 'signatures', collected: sig.collected }, {
          signatures: sig.collected ? sig.required : sig.count,
          requiredSignatures: sig.required,
          ...(sig.collected ? { readyAt: Date.now() } : {})
        })
        return
      }
      if (item.status === 'claiming' && item.claimTxHash) {
        try {
          const receipt = await eth!.getTransactionReceipt({ hash: item.claimTxHash })
          if (receipt.status !== 'success') {
            applyStatus(item, { kind: 'claim-reverted' }, { error: 'The claim transaction reverted on Ethereum. You can try again.' })
          }
        } catch {
          /* not mined yet */
        }
      }
    }

    async function tick() {
      if (busy.current) return
      busy.current = true
      try {
        setNow(Date.now())
        const head = await pls!.getBlockNumber().catch(() => null)
        if (!cancelled && head != null) setPulseBlock(head)
        const open = listBridges().filter((b): b is ReverseBridge => isReverse(b) && OPEN.includes(b.status))
        await Promise.allSettled(open.map((item) => checkOne(item)))
      } finally {
        busy.current = false
      }
    }

    void tick()
    const id = window.setInterval(() => void tick(), POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [eth, pls, openKey])

  return { pulseBlock, now }
}

// ------------------------------------------------------------------ claim

export type ClaimUiState = { busy: boolean; message: string | null; error: string | null; hash: Hex | null }
const IDLE: ClaimUiState = { busy: false, message: null, error: null, hash: null }

function isUserRejection(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  return /user rejected|user denied|rejected the request|UserRejectedRequestError/i.test(text)
}

/** "Claim on Ethereum": fresh signatures → simulate → wallet → wait → Claimed. Never double-claims. */
export function useReverseClaim() {
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  const { address, isConnected } = useAccount()
  const { ensureChain, walletChainId } = useEnsureNetwork()
  const { writeContractAsync } = useWriteContract()
  const [states, setStates] = useState<Record<string, ClaimUiState>>({})

  const set = useCallback((key: string, next: Partial<ClaimUiState>) => {
    setStates((prev) => ({ ...prev, [key]: { ...(prev[key] ?? IDLE), ...next } }))
  }, [])

  const claim = useCallback(
    async (key: string) => {
      const item = getBridge(key)
      if (!item || !isReverse(item) || !item.message || !item.messageId) return
      if (!isConnected || !address || !eth || !pls) {
        set(key, { error: 'Connect a wallet to claim.' })
        return
      }
      set(key, { busy: true, error: null, message: null, hash: null })
      try {
        if (walletChainId !== BRIDGE_SOURCE_CHAIN_ID) {
          set(key, { message: 'Switch your wallet to Ethereum to claim…' })
          const ok = await ensureChain(BRIDGE_SOURCE_CHAIN_ID)
          if (!ok) throw new Error('Wallet is not on Ethereum.')
        }
        set(key, { message: 'Checking it has not been claimed already…' })
        const before = await readRelayed(eth, item.messageId)
        if (before.relayed) {
          patchBridge(key, before.success ? { status: 'claimed', claimedAt: Date.now() } : { status: 'failed', error: RELAY_FAILED })
          set(key, { busy: false, message: before.success ? 'Already claimed — the tokens are on Ethereum.' : null })
          return
        }
        set(key, { message: 'Fetching validator signatures from PulseChain…' })
        const state = await readSignatureState(pls, item.message)
        if (!state.collected) throw new Error(`Only ${state.count}/${state.required} validator signatures so far — try again shortly.`)
        const signatures = await readSignatures(pls, item.message, state.required)
        const call = buildClaimCall(item.message, signatures, state.required)
        set(key, { message: 'Simulating the claim on Ethereum…' })
        const sim = await simulateWrite(eth, {
          account: address,
          address: call.address,
          abi: call.abi,
          functionName: call.functionName,
          args: call.args
        })
        if (!sim.ok) throw new Error(`Claim would revert: ${sim.reason}`)
        set(key, { message: 'Confirm the claim in your wallet (Ethereum gas)…' })
        const hash = await writeContractAsync({
          address: call.address,
          abi: call.abi,
          functionName: call.functionName,
          args: call.args,
          chainId: BRIDGE_SOURCE_CHAIN_ID
        })
        patchBridge(key, { status: 'claiming', claimTxHash: hash, error: undefined })
        set(key, { hash, message: 'Claim submitted. Waiting for Ethereum to confirm…' })
        const receipt = await eth.waitForTransactionReceipt({
          hash,
          onReplaced: (replacement) => {
            if (replacement.reason !== 'cancelled') patchBridge(key, { claimTxHash: replacement.transaction.hash })
          }
        })
        if (receipt.status === 'success') {
          patchBridge(key, { status: 'claimed', claimedAt: Date.now(), claimTxHash: receipt.transactionHash })
          set(key, { busy: false, message: 'Claimed. The tokens are in the Ethereum wallet.' })
        } else {
          patchBridge(key, { status: 'ready', error: 'The claim transaction reverted on Ethereum. You can try again.' })
          set(key, { busy: false, message: null, error: 'The claim transaction reverted.' })
        }
      } catch (err) {
        const current = getBridge(key)
        if (current && isReverse(current) && current.status === 'claiming' && !current.claimTxHash) patchBridge(key, { status: 'ready' })
        set(key, { busy: false, message: null, error: isUserRejection(err) ? 'Cancelled in wallet.' : revertReason(err) })
      }
    },
    [address, ensureChain, eth, isConnected, pls, set, walletChainId, writeContractAsync]
  )

  return { claim, states }
}

// --------------------------------------------------------------- recovery

/** Rebuild a PulseChain → Ethereum entry from a PulseChain tx hash (lost local state, other device…). */
export function useReverseRecovery() {
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  const [state, setState] = useState<{ busy: boolean; error: string | null; message: string | null }>({
    busy: false,
    error: null,
    message: null
  })

  const recover = useCallback(
    async (hash: Hex) => {
      if (!pls) return
      if (getBridge(hash)) {
        setState({ busy: false, error: null, message: 'Already in your list below.' })
        return
      }
      setState({ busy: true, error: null, message: 'Reading the PulseChain transaction…' })
      const res = await inspectPulseTx(pls, hash).catch(() => ({ kind: 'pending' as const }))
      if (res.kind === 'pending') {
        setState({ busy: false, error: 'Transaction not found on PulseChain (yet). Check the hash, or wait until it is mined.', message: null })
        return
      }
      if (res.kind === 'reverted') {
        setState({ busy: false, error: 'That PulseChain transaction reverted, so nothing was bridged.', message: null })
        return
      }
      if (res.kind === 'no-message') {
        setState({ busy: false, error: 'No PulseChain → Ethereum bridge transfer found in that transaction.', message: null })
        return
      }
      if (res.kind === 'invalid') {
        setState({ busy: false, error: res.reason, message: null })
        return
      }
      let block: { timestamp: bigint } | null = null
      try {
        block = await pls.getBlock({ blockNumber: res.blockNumber })
      } catch {
        /* use now */
      }
      const entry: ReverseBridge = {
        direction: 'pls-to-eth',
        pulseTxHash: hash,
        asset: res.info.asset.key,
        amount: res.sent.toString(),
        expected: res.info.value.toString(),
        sender: res.from,
        recipient: res.info.recipient,
        unwrapEth: res.info.unwrapEth,
        submittedAt: block ? Number(block.timestamp) * 1000 : Date.now(),
        status: 'signing',
        pulseBlock: res.blockNumber.toString(),
        messageId: res.messageId,
        message: res.message,
        recovered: true
      }
      saveBridge(entry)
      setState({ busy: false, error: null, message: 'Found it — tracking below.' })
    },
    [pls]
  )

  return { recover, ...state }
}
