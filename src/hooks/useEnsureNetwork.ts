import { useCallback, useState } from 'react'
import { useAccount, useSwitchChain } from 'wagmi'
import { getNetwork, type BagNetwork } from '@/config/networks'

export function addEthereumChainParams(network: BagNetwork) {
  return {
    chainId: `0x${network.id.toString(16)}`,
    chainName: network.name,
    nativeCurrency: {
      name: network.nativeName,
      symbol: network.nativeSymbol,
      decimals: network.nativeDecimals
    },
    rpcUrls: network.rpcUrls,
    blockExplorerUrls: network.explorerUrl ? [network.explorerUrl] : []
  }
}

export function useEnsureNetwork() {
  const { connector, chainId, isConnected } = useAccount()
  const { switchChainAsync, isPending } = useSwitchChain()
  const [error, setError] = useState<string | null>(null)

  const requestProvider = useCallback(async () => {
    const provider = await connector?.getProvider?.()
    if (!provider || typeof provider !== 'object' || !('request' in provider)) {
      throw new Error('Connect a wallet that supports EIP-1193 to add this chain.')
    }
    return (provider as { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> }).request
  }, [connector])

  const addChain = useCallback(
    async (target: BagNetwork | number) => {
      const network = typeof target === 'number' ? getNetwork(target) : target
      const request = await requestProvider()
      await request({
        method: 'wallet_addEthereumChain',
        params: [addEthereumChainParams(network)]
      })
    },
    [requestProvider]
  )

  const ensureChain = useCallback(
    async (target: BagNetwork | number) => {
      setError(null)
      const network = typeof target === 'number' ? getNetwork(target) : target
      if (!isConnected) return false
      if (chainId === network.id) return true
      try {
        await switchChainAsync({ chainId: network.id })
        return true
      } catch {
        try {
          const request = await requestProvider()
          try {
            await request({
              method: 'wallet_switchEthereumChain',
              params: [{ chainId: `0x${network.id.toString(16)}` }]
            })
            return true
          } catch (switchErr) {
            const code = typeof switchErr === 'object' && switchErr && 'code' in switchErr ? Number(switchErr.code) : 0
            if (code !== 4902 && code !== -32603) throw switchErr
          }
          await addChain(network)
          return true
        } catch (err) {
          setError(err instanceof Error ? err.message : `Could not switch to ${network.name}`)
          return false
        }
      }
    },
    [addChain, chainId, isConnected, requestProvider, switchChainAsync]
  )

  return { ensureChain, addChain, switching: isPending, error, walletChainId: chainId, isConnected }
}
