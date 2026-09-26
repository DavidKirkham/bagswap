/**
 * YBAC/WPLS liquidity rewards (Pool page announcement).
 *
 * 100 YBAC per week, split by share of the PulseX V2 YBAC/WPLS pool at the
 * Sunday snapshot. Rewards are sent manually, so anything shown in the app is
 * an estimate from the wallet's *current* share, never a promise.
 */

/** Weekly pool reward, whole YBAC. */
export const LP_REWARD_WEEKLY_YBAC = 100
/** YBAC has 18 decimals. */
export const LP_REWARD_DECIMALS = 18
export const LP_REWARD_WEEKLY_RAW = BigInt(LP_REWARD_WEEKLY_YBAC) * 10n ** BigInt(LP_REWARD_DECIMALS)

/** Pool query that preselects YBAC + WPLS in the add-liquidity form. */
export function rewardPoolPath(ybacAddress: string, wplsAddress: string): string {
  const params = new URLSearchParams({ tokenA: ybacAddress, tokenB: wplsAddress })
  return `/pool?${params.toString()}`
}

/** Estimated weekly YBAC (raw units, floored) for an LP balance: share of pool × weekly reward. */
export function estimateWeeklyReward(
  lpBalance: bigint,
  totalSupply: bigint,
  weeklyRaw: bigint = LP_REWARD_WEEKLY_RAW
): bigint {
  if (totalSupply <= 0n || lpBalance <= 0n || weeklyRaw <= 0n) return 0n
  const capped = lpBalance > totalSupply ? totalSupply : lpBalance
  return (capped * weeklyRaw) / totalSupply
}

/** True when `pair` is the rewarded pool (case-insensitive address match). */
export function isRewardPair(pair: string | null | undefined, rewardPair: string): boolean {
  if (!pair) return false
  return pair.toLowerCase() === rewardPair.toLowerCase()
}
