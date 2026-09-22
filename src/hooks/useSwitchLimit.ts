import { useQuery } from '@tanstack/react-query'
import { fetchLimitOrderConfig, fetchLimitOrders, fetchLimitOrderStats, type LimitOrderStatus } from '@/lib/switchApi'
import {
  SWITCH_LIMIT_ORDER_V3,
  SWITCH_PLS_FLOW_V3,
  SWITCH_ROUTER_CURRENT
} from '@/config/switch'

export function useSwitchLimitConfig() {
  return useQuery({
    queryKey: ['switch-limit-config'],
    queryFn: fetchLimitOrderConfig,
    staleTime: 5 * 60_000,
    retry: 2,
    placeholderData: {
      limitOrderContract: SWITCH_LIMIT_ORDER_V3,
      limitOrderRouter: SWITCH_ROUTER_CURRENT,
      plsFlowContract: SWITCH_PLS_FLOW_V3,
      eip712Domain: {
        name: 'SwitchLimitOrder',
        version: '2',
        chainId: 369,
        verifyingContract: SWITCH_LIMIT_ORDER_V3
      }
    }
  })
}

export function useSwitchLimitStats() {
  return useQuery({
    queryKey: ['switch-limit-stats'],
    queryFn: fetchLimitOrderStats,
    staleTime: 30_000,
    retry: 1
  })
}

export function useWalletLimitOrders(owner?: string, status: LimitOrderStatus | 'ALL' = 'ACTIVE') {
  return useQuery({
    queryKey: ['switch-limit-orders', owner, status],
    queryFn: () => fetchLimitOrders({ owner, status, limit: 100 }),
    enabled: Boolean(owner),
    refetchInterval: 20_000
  })
}
