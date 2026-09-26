import { useQuery } from '@tanstack/react-query'
import { zeroAddress } from 'viem'
import { usePublicClient } from 'wagmi'
import {
  AMB_ABI,
  BRIDGE_DEST_CHAIN_ID,
  CLAIM_GAS_ESTIMATE,
  HOME_AMB_ABI,
  HOME_REQUIRED_CONFIRMATIONS_FALLBACK,
  HOME_TO_FOREIGN_FEE,
  REQUIRED_SIGNATURES_FALLBACK,
  REVERSE_LIMITS_ABI,
  REVERSE_SEND_GAS_ESTIMATE,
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
import { combineReverseLimits, plsGasBuffer } from '@/lib/bridgeReverse'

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

// ============================================================ PulseChain → Ethereum

/** Reverse limits: home mediator (source) min/max/daily, foreign mediator (destination) execution limits. */
export function useReverseLimits(asset: BridgeAsset) {
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  return useQuery<BridgeLimits>({
    queryKey: ['bridge-reverse-limits', asset.key],
    enabled: Boolean(eth && pls),
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const [homeDay, foreignDay] = await Promise.all([
        pls!.readContract({ address: H, abi: REVERSE_LIMITS_ABI, functionName: 'getCurrentDay' }),
        eth!.readContract({ address: F, abi: REVERSE_LIMITS_ABI, functionName: 'getCurrentDay' })
      ])
      const [hMin, hMax, hDaily, hSpent] = await pls!.multicall({
        allowFailure: false,
        contracts: [
          { address: H, abi: REVERSE_LIMITS_ABI, functionName: 'minPerTx', args: [asset.pulseAddress] },
          { address: H, abi: REVERSE_LIMITS_ABI, functionName: 'maxPerTx', args: [asset.pulseAddress] },
          { address: H, abi: REVERSE_LIMITS_ABI, functionName: 'dailyLimit', args: [asset.pulseAddress] },
          { address: H, abi: REVERSE_LIMITS_ABI, functionName: 'totalSpentPerDay', args: [asset.pulseAddress, homeDay] }
        ]
      })
      const [fMax, fDaily, fExecuted] = await eth!.multicall({
        allowFailure: false,
        contracts: [
          { address: F, abi: REVERSE_LIMITS_ABI, functionName: 'executionMaxPerTx', args: [asset.ethBridgeToken] },
          { address: F, abi: REVERSE_LIMITS_ABI, functionName: 'executionDailyLimit', args: [asset.ethBridgeToken] },
          { address: F, abi: REVERSE_LIMITS_ABI, functionName: 'totalExecutedPerDay', args: [asset.ethBridgeToken, foreignDay] }
        ]
      })
      return combineReverseLimits({
        homeMinPerTx: hMin,
        homeMaxPerTx: hMax,
        homeDailyLimit: hDaily,
        homeSpentToday: hSpent,
        foreignExecutionMaxPerTx: fMax,
        foreignExecutionDailyLimit: fDaily,
        foreignExecutedToday: fExecuted
      })
    }
  })
}

/**
 * PulseChain → Ethereum bridge fee, read live:
 * homeMediator.feeManager().calculateFee(HOME_TO_FOREIGN_FEE, pulseToken, amount).
 * Deducted on PulseChain by the bridge itself; BagSwap adds nothing.
 */
export function useReverseFee(asset: BridgeAsset, amount: bigint | null) {
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  return useQuery<bigint>({
    queryKey: ['bridge-reverse-fee', asset.key, amount?.toString() ?? '0'],
    enabled: Boolean(pls),
    staleTime: 60_000,
    queryFn: async () => {
      const manager = await pls!.readContract({ address: H, abi: HOME_MEDIATOR_ABI, functionName: 'feeManager' })
      if (!manager || manager === zeroAddress) return 0n
      const probe = amount && amount > 0n ? amount : 10n ** BigInt(asset.decimals)
      return pls!.readContract({
        address: manager,
        abi: FEE_MANAGER_ABI,
        functionName: 'calculateFee',
        args: [HOME_TO_FOREIGN_FEE, asset.pulseAddress, probe]
      })
    }
  })
}

/** PLS to keep aside for the PulseChain send tx. */
export function usePlsGasBuffer() {
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  return useQuery<bigint>({
    queryKey: ['bridge-pls-gas-buffer'],
    enabled: Boolean(pls),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      try {
        const fees = await pls!.estimateFeesPerGas()
        return plsGasBuffer(fees.maxFeePerGas ?? fees.gasPrice ?? null, REVERSE_SEND_GAS_ESTIMATE)
      } catch {
        return plsGasBuffer(null, REVERSE_SEND_GAS_ESTIMATE)
      }
    }
  })
}

/** Rough ETH cost of the Ethereum claim at current gas (display only). */
export function useClaimGasCost() {
  const eth = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  return useQuery<bigint | null>({
    queryKey: ['bridge-claim-gas-cost'],
    enabled: Boolean(eth),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      try {
        const fees = await eth!.estimateFeesPerGas()
        const price = fees.maxFeePerGas ?? fees.gasPrice ?? null
        return price ? price * CLAIM_GAS_ESTIMATE : null
      } catch {
        return null
      }
    }
  })
}

/** PulseChain AMB confirmations + signatures the validators need before a claim is possible. */
export function useHomeAmbParams() {
  const pls = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  return useQuery<{ confirmations: number; signatures: number }>({
    queryKey: ['bridge-home-amb-params'],
    enabled: Boolean(pls),
    staleTime: 3_600_000,
    queryFn: async () => {
      try {
        const [confirmations, signatures] = await Promise.all([
          pls!.readContract({ address: PULSECHAIN_BRIDGE.homeAmb, abi: HOME_AMB_ABI, functionName: 'requiredBlockConfirmations' }),
          pls!.readContract({ address: PULSECHAIN_BRIDGE.homeAmb, abi: HOME_AMB_ABI, functionName: 'requiredSignatures' })
        ])
        return { confirmations: Number(confirmations), signatures: Number(signatures) }
      } catch {
        return { confirmations: HOME_REQUIRED_CONFIRMATIONS_FALLBACK, signatures: REQUIRED_SIGNATURES_FALLBACK }
      }
    }
  })
}
