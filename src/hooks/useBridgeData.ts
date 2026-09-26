import { useQuery } from '@tanstack/react-query'
import { zeroAddress } from 'viem'
import { usePublicClient } from 'wagmi'
import {
  AMB_ABI,
  BRIDGE_DEST_CHAIN_ID,
  BRIDGE_SOURCE_CHAIN_ID,
  FEE_MANAGER_ABI,
  FOREIGN_MEDIATOR_ABI,
  FOREIGN_REQUIRED_CONFIRMATIONS_FALLBACK,
  FOREIGN_TO_HOME_FEE,
  HOME_MEDIATOR_ABI,
  PULSECHAIN_BRIDGE,
  type BridgeAsset
} from '@/config/bridge'
import { combineLimits, ethGasBuffer, type BridgeLimits } from '@/lib/bridge'

const F = PULSECHAIN_BRIDGE.foreignMediator
const H = PULSECHAIN_BRIDGE.homeMediator

/** Per-token limits read live from both mediators (same math as the official UI). */
export function useBridgeLimits(asset: BridgeAsset) {
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  return useQuery<BridgeLimits>({
    queryKey: ['bridge-limits', asset.key],
    enabled: Boolean(eth && pls),
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const token = asset.ethBridgeToken
      const [foreignDay, homeDay] = await Promise.all([
        eth!.readContract({ address: F, abi: FOREIGN_MEDIATOR_ABI, functionName: 'getCurrentDay' }),
        pls!.readContract({ address: H, abi: HOME_MEDIATOR_ABI, functionName: 'getCurrentDay' })
      ])
      const [fMin, fMax, fDaily, fSpent] = await eth!.multicall({
        allowFailure: false,
        contracts: [
          { address: F, abi: FOREIGN_MEDIATOR_ABI, functionName: 'minPerTx', args: [token] },
          { address: F, abi: FOREIGN_MEDIATOR_ABI, functionName: 'maxPerTx', args: [token] },
          { address: F, abi: FOREIGN_MEDIATOR_ABI, functionName: 'dailyLimit', args: [token] },
          { address: F, abi: FOREIGN_MEDIATOR_ABI, functionName: 'totalSpentPerDay', args: [token, foreignDay] }
        ]
      })
      const [hMax, hDaily, hExecuted] = await pls!.multicall({
        allowFailure: false,
        contracts: [
          { address: H, abi: HOME_MEDIATOR_ABI, functionName: 'executionMaxPerTx', args: [asset.pulseAddress] },
          { address: H, abi: HOME_MEDIATOR_ABI, functionName: 'executionDailyLimit', args: [asset.pulseAddress] },
          { address: H, abi: HOME_MEDIATOR_ABI, functionName: 'totalExecutedPerDay', args: [asset.pulseAddress, homeDay] }
        ]
      })
      return combineLimits({
        foreignMinPerTx: fMin,
        foreignMaxPerTx: fMax,
        foreignDailyLimit: fDaily,
        foreignSpentToday: fSpent,
        homeExecutionMaxPerTx: hMax,
        homeExecutionDailyLimit: hDaily,
        homeExecutedToday: hExecuted
      })
    }
  })
}

/**
 * Bridge fee for this amount, read from the PulseChain fee manager
 * (homeMediator.feeManager().calculateFee(FOREIGN_TO_HOME_FEE, bridgedToken, amount)).
 * The fee is deducted on PulseChain; BagSwap adds nothing on top.
 */
export function useBridgeFee(asset: BridgeAsset, amount: bigint | null) {
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  return useQuery<bigint>({
    queryKey: ['bridge-fee', asset.key, amount?.toString() ?? '0'],
    enabled: Boolean(pls),
    staleTime: 60_000,
    queryFn: async () => {
      const manager = await pls!.readContract({ address: H, abi: HOME_MEDIATOR_ABI, functionName: 'feeManager' })
      if (!manager || manager === zeroAddress) return 0n
      // Probe with 1 whole token when no amount is typed so the UI can show the rate.
      const probe = amount && amount > 0n ? amount : 10n ** BigInt(asset.decimals)
      return pls!.readContract({
        address: manager,
        abi: FEE_MANAGER_ABI,
        functionName: 'calculateFee',
        args: [FOREIGN_TO_HOME_FEE, asset.pulseAddress, probe]
      })
    }
  })
}

/** ETH to keep aside for gas when bridging native ETH. */
export function useEthGasBuffer() {
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  return useQuery<bigint>({
    queryKey: ['bridge-gas-buffer'],
    enabled: Boolean(eth),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      try {
        const fees = await eth!.estimateFeesPerGas()
        return ethGasBuffer(fees.maxFeePerGas ?? fees.gasPrice ?? null)
      } catch {
        return ethGasBuffer(null)
      }
    }
  })
}

/** Ethereum AMB block confirmations the validators wait for before signing. */
export function useForeignConfirmations() {
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  return useQuery<number>({
    queryKey: ['bridge-foreign-confirmations'],
    enabled: Boolean(eth),
    staleTime: 3_600_000,
    queryFn: async () => {
      try {
        const n = await eth!.readContract({
          address: PULSECHAIN_BRIDGE.foreignAmb,
          abi: AMB_ABI,
          functionName: 'requiredBlockConfirmations'
        })
        return Number(n)
      } catch {
        return FOREIGN_REQUIRED_CONFIRMATIONS_FALLBACK
      }
    }
  })
}
