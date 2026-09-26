import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { zeroAddress } from 'viem'
import { usePublicClient } from 'wagmi'
import { AMB_ABI, BRIDGE_DEST_CHAIN_ID, BRIDGE_SOURCE_CHAIN_ID, PULSECHAIN_BRIDGE, TOKENS_BRIDGED_EVENT } from '@/config/bridge'
import { extractBridgeMessage } from '@/lib/bridge'
import { isForward, listBridges, patchBridge, subscribeBridges, type PendingBridge, type StoredBridge } from '@/lib/bridgeStore'

const POLL_MS = 20_000
const PULSE_LOG_WINDOW = 10_000n

export function useBridgeList(): StoredBridge[] {
  return useSyncExternalStore(subscribeBridges, listBridges, listBridges)
}

/**
 * Arrival detection:
 *  1. Ethereum receipt → TokensBridgingInitiated(messageId) from the Ethereum mediator.
 *  2. PulseChain AMB messageCallStatus(messageId) flips to true once validators execute it
 *     (the same check the official bridge UI uses). failedMessageSender(messageId) ≠ 0 means
 *     the execution failed on PulseChain.
 *  3. Best effort: find the PulseChain TokensBridged(messageId) log for a PulseScan tx link.
 */
export function useBridgeTracker() {
  const bridges = useBridgeList()
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  const [ethBlock, setEthBlock] = useState<bigint | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const busy = useRef(false)
  const openCount = bridges.filter((b) => isForward(b) && (b.status === 'submitted' || b.status === 'waiting')).length

  useEffect(() => {
    if (!eth || !pls || openCount === 0) return
    let cancelled = false

    async function tick() {
      if (busy.current) return
      busy.current = true
      try {
        setNow(Date.now())
        const head = await eth!.getBlockNumber().catch(() => null)
        if (!cancelled && head != null) setEthBlock(head)
        await Promise.allSettled(
          listBridges().filter(isForward).map(async (item) => {
            if (cancelled) return
            if (item.status === 'submitted') {
              const next = await checkEthereum(item)
              if (next && !cancelled) await checkPulse(next)
            } else if (item.status === 'waiting') await checkPulse(item)
          })
        )
      } finally {
        busy.current = false
      }
    }

    async function checkEthereum(item: PendingBridge): Promise<PendingBridge | null> {
      let receipt
      try {
        receipt = await eth!.getTransactionReceipt({ hash: item.ethTxHash })
      } catch {
        return null // not mined yet (or RPC hiccup) — try again next tick
      }
      if (receipt.status !== 'success') {
        patchBridge(item.ethTxHash, { status: 'failed', error: 'The Ethereum transaction reverted. Nothing was bridged.' })
        return null
      }
      const message = extractBridgeMessage(receipt.logs)
      if (!message) {
        patchBridge(item.ethTxHash, {
          status: 'failed',
          ethBlock: receipt.blockNumber.toString(),
          error: 'No bridge event found in this transaction.'
        })
        return null
      }
      const patch = { status: 'waiting' as const, messageId: message.messageId, ethBlock: receipt.blockNumber.toString() }
      patchBridge(item.ethTxHash, patch)
      return { ...item, ...patch }
    }

    async function checkPulse(item: PendingBridge) {
      if (!item.messageId) return
      let done = false
      try {
        done = await pls!.readContract({
          address: PULSECHAIN_BRIDGE.homeAmb,
          abi: AMB_ABI,
          functionName: 'messageCallStatus',
          args: [item.messageId]
        })
      } catch {
        return
      }
      if (!done) {
        try {
          const failedSender = await pls!.readContract({
            address: PULSECHAIN_BRIDGE.homeAmb,
            abi: AMB_ABI,
            functionName: 'failedMessageSender',
            args: [item.messageId]
          })
          if (failedSender && failedSender !== zeroAddress) {
            patchBridge(item.ethTxHash, {
              status: 'failed',
              error: 'The bridge could not execute this transfer on PulseChain. Open the official bridge to recover it.'
            })
          }
        } catch {
          /* ignore */
        }
        return
      }
      patchBridge(item.ethTxHash, { status: 'arrived', arrivedAt: Date.now() })
      try {
        const head = await pls!.getBlockNumber()
        for (let i = 0n; i < 2n; i += 1n) {
          const toBlock = head - i * PULSE_LOG_WINDOW
          const fromBlock = toBlock - PULSE_LOG_WINDOW + 1n
          const logs = await pls!.getLogs({
            address: PULSECHAIN_BRIDGE.homeMediator,
            event: TOKENS_BRIDGED_EVENT,
            args: { messageId: item.messageId },
            fromBlock: fromBlock > 0n ? fromBlock : 0n,
            toBlock
          })
          const hit = logs[0]
          if (hit?.transactionHash) {
            let arrivedAt: number | undefined
            try {
              const block = await pls!.getBlock({ blockNumber: hit.blockNumber })
              arrivedAt = Number(block.timestamp) * 1000
            } catch {
              /* keep detection time */
            }
            patchBridge(item.ethTxHash, { pulseTxHash: hit.transactionHash, ...(arrivedAt ? { arrivedAt } : {}) })
            break
          }
        }
      } catch {
        /* tx link is optional */
      }
    }

    void tick()
    const id = window.setInterval(() => void tick(), POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [eth, pls, openCount])

  return { bridges, ethBlock, now }
}
