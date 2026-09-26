/**
 * YBAC/WPLS liquidity rewards estimate: share of pool × 100 YBAC per week.
 *
 * Run: node --experimental-strip-types scripts/check-lp-rewards.ts
 */
import assert from 'node:assert/strict'
import {
  estimateWeeklyReward,
  isRewardPair,
  LP_REWARD_WEEKLY_RAW,
  LP_REWARD_WEEKLY_YBAC,
  rewardPoolPath
} from '../src/lib/lpRewards.ts'

const UNIT = 10n ** 18n

assert.equal(LP_REWARD_WEEKLY_YBAC, 100)
assert.equal(LP_REWARD_WEEKLY_RAW, 100n * UNIT, '100 YBAC in 18-decimal raw units')

assert.equal(estimateWeeklyReward(10n * UNIT, 100n * UNIT), 10n * UNIT, '10% of the pool → 10 YBAC')
assert.equal(estimateWeeklyReward(100n * UNIT, 100n * UNIT), 100n * UNIT, 'whole pool → 100 YBAC')
assert.equal(estimateWeeklyReward(1n * UNIT, 3n * UNIT), 33_333_333_333_333_333_333n, 'floors, never rounds up')
assert.equal(estimateWeeklyReward(1n, 10n ** 30n), 0n, 'dust share floors to 0')
assert.equal(estimateWeeklyReward(0n, 100n * UNIT), 0n, 'no LP → nothing')
assert.equal(estimateWeeklyReward(1n, 0n), 0n, 'empty pool does not divide by zero')
assert.equal(estimateWeeklyReward(200n * UNIT, 100n * UNIT), 100n * UNIT, 'never more than the weekly reward')
assert.equal(estimateWeeklyReward(5n * UNIT, 100n * UNIT, 50n * UNIT), 5n * UNIT / 2n, 'custom weekly amount')

const PAIR = '0x0eD8A8565e89f0bf6ecec19d6a8b333a29a80374'
assert.equal(isRewardPair(PAIR.toLowerCase(), PAIR), true, 'address match is case-insensitive')
assert.equal(isRewardPair('0x146E1f1e060e5b5016Db0D118D2C5a11A240ae32', PAIR), false, 'other pools are not rewarded')
assert.equal(isRewardPair(null, PAIR), false)

const path = rewardPoolPath('0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4', '0xA1077a294dDE1B09bB078844df40758a5D0f9a27')
assert.equal(
  path,
  '/pool?tokenA=0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4&tokenB=0xA1077a294dDE1B09bB078844df40758a5D0f9a27'
)

console.log('lp rewards checks passed')
