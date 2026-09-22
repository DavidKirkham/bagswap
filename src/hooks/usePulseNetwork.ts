import { useCallback, useState } from 'react'
import { useAccount, useSwitchChain } from 'wagmi'
import { DEFAULT_RPCS, EXPLORER_URL, PULSECHAIN_ID } from '@/config/chain'

export function usePulseNetwork() {
  const { connector, chainId, isConnected } = useAccount()
  const { switchChainAsync, isPending } = useSwitchChain()
  const [error, setError] = useState<string | null>(null)

  const wrongNetwork = isConnected && chainId !== PULSECHAIN_ID

  const ensurePulseChain = useCallback(async () => {
    setError(null)
    if (!isConnected) return false
    if (chainId === PULSECHAIN_ID) return true
    try {
      await switchChainAsync({ chainId: PULSECHAIN_ID })
      return true
    } catch {
      try {
        const provider = await connector?.getProvider?.()
        if (!provider || typeof provider !== 'object' || !('request' in provider)) {
          throw new Error('This wallet cannot add PulseChain automatically. Add chain 369 in the wallet, then reconnect.')
        }
        const request = (provider as { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> }).request
        try {
          await request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: '0x171' }]
          })
          return true
        } catch (switchErr) {
          const code = typeof switchErr === 'object' && switchErr && 'code' in switchErr ? Number(switchErr.code) : 0
          if (code !== 4902 && code !== -32603) throw switchErr
        }
        await request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: '0x171',
              chainName: 'PulseChain',
              nativeCurrency: { name: 'Pulse', symbol: 'PLS', decimals: 18 },
              rpcUrls: DEFAULT_RPCS,
              blockExplorerUrls: [EXPLORER_URL]
            }
          ]
        })
        return true
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not switch to PulseChain')
        return false
      }
    }
  }, [chainId, connector, isConnected, switchChainAsync])

  return { wrongNetwork, ensurePulseChain, switching: isPending, error, chainId }
}
