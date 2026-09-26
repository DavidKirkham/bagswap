import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { maxUint256 } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { CurrencyField } from '@/components/CurrencyField'
import { RemoveLiquidityModal } from '@/components/RemoveLiquidityModal'
import { SettingsMenu } from '@/components/SettingsMenu'
import { TokenLogo } from '@/components/TokenLogo'
import { TokenModal } from '@/components/TokenModal'
import { TxStatus } from '@/components/TxStatus'
import { WalletButton } from '@/components/WalletButton'
import { ERC20_ABI, ROUTER_ABI } from '@/config/abis'
import { PULSEX_V2 } from '@/config/chain'
import { explorerAddressUrl, getNetwork } from '@/config/networks'
import { WPLS_ADDRESS } from '@/config/chain'
import {
  CURATED_TOKENS,
  isNativeListed,
  listedToToken,
  YBAC_ADDRESS,
  YBAC_PULSEX_V2_PAIR,
  type ListedToken
} from '@/config/tokens'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import { useLpPositions } from '@/hooks/useLpPositions'
import { useSettings } from '@/hooks/useSettings'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { useTokenList } from '@/hooks/useTokenList'
import { useUsdPrices } from '@/hooks/useUsdPrices'
import { formatRawAmount, formatUsd, parseTypedAmount } from '@/lib/format'
import { pricingAddress } from '@/lib/prices'
import { swapSideFiatLabel } from '@/lib/swapFiat'
import {
  formatExactUnits,
  liquidityErrorMessage,
  maxSpendable,
  quoteAddLiquidity,
  readWalletBalance,
  slippageMin
} from '@/lib/liquidity'
import {
  estimateWeeklyReward,
  isRewardPair,
  LP_REWARD_DECIMALS,
  LP_REWARD_WEEKLY_YBAC,
  rewardPoolPath
} from '@/lib/lpRewards'
import { lpUsdLabel, totalLpUsd, valueLpPosition, type LpValuation } from '@/lib/lpValue'
import { displaySymbol, LP_SCAN_TOKEN_CAP, poolShareLabel, type LpPosition } from '@/lib/positions'
import { simulateWrite } from '@/lib/simulate'
import { resolveListedToken } from '@/lib/swapLink'
import { deadlineTimestamp } from '@/lib/swap'
import { recordLocalTx } from '@/lib/txLog'

function liquidityBalance(
  walletReady: boolean,
  balance: { formatted: string; isLoading: boolean; isError: boolean },
  onMax: () => void
): {
  balance?: string
  balanceLoading?: boolean
  balancePlaceholder?: string
  onMax?: () => void
} {
  if (!walletReady) return { balancePlaceholder: '—' }
  if (balance.isLoading) return { balanceLoading: true }
  if (balance.isError) return { balancePlaceholder: 'unavailable' }
  return { balance: balance.formatted, onMax }
}

export function PoolPage() {
  const tokens = useTokenList(369)
  const { address, isConnected } = useAccount()
  const client = usePublicClient({ chainId: 369 })
  const { writeContractAsync, isPending } = useWriteContract()
  const { slippageBips, deadlineMinutes, unlimitedApproval } = useSettings()
  const { walletChainId } = useEnsureNetwork()
  const { positions, loading, error: positionsError, refetch } = useLpPositions(address, tokens)
  const [tokenA, setTokenA] = useState<ListedToken>(CURATED_TOKENS[0])
  const [tokenB, setTokenB] = useState<ListedToken>(CURATED_TOKENS[2])
  const [amountA, setAmountA] = useState('1')
  const [amountB, setAmountB] = useState('')
  const [field, setField] = useState<'A' | 'B'>('A')
  const [hint, setHint] = useState<{ tone: 'muted' | 'danger'; text: string } | null>(null)
  const [picking, setPicking] = useState<'A' | 'B' | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null)
  const [removing, setRemoving] = useState<LpPosition | null>(null)
  const quoteGeneration = useRef(0)
  const [searchParams] = useSearchParams()
  const appliedPairQuery = useRef<string | null>(null)
  const formRef = useRef<HTMLElement | null>(null)

  const currencyA = listedToToken(tokenA)
  const currencyB = listedToToken(tokenB)
  const balanceA = useCurrencyBalance(currencyA, 369)
  const balanceB = useCurrencyBalance(currencyB, 369)
  const walletReady = Boolean(isConnected && address)
  const independentAmount = field === 'A' ? amountA : amountB
  const network = getNetwork(369)
  const wrappedNative = network.wrappedNative?.toLowerCase() ?? null
  const usdPrices = useUsdPrices(369, [tokenA, tokenB], true)
  const pricesLoading = usdPrices.isLoading
  const fiatFor = (token: ListedToken, raw: bigint | null) => {
    const key = pricingAddress(token, wrappedNative)
    const priceUsd = key ? usdPrices.data?.quotes.get(key)?.usd : null
    return swapSideFiatLabel(raw, token.decimals, priceUsd ?? null, pricesLoading, formatUsd)
  }
  const fiatA = fiatFor(tokenA, parseTypedAmount(amountA, tokenA.decimals) ?? null)
  const fiatB = fiatFor(tokenB, parseTypedAmount(amountB, tokenB.decimals) ?? null)

  // Your liquidity: value each LP position from the same USD price book as Swap / Add liquidity / Portfolio.
  const positionTokens = useMemo(() => {
    const unique = new Map<string, ListedToken>()
    for (const position of positions) {
      for (const token of [position.token0, position.token1]) {
        const key = token.address.toLowerCase()
        if (!unique.has(key)) unique.set(key, token)
      }
    }
    return [...unique.values()]
  }, [positions])
  const lpPrices = useUsdPrices(369, positionTokens, positions.length > 0)
  const lpPricesLoading = lpPrices.isLoading
  const valuations = useMemo(() => {
    const priceOf = (token: ListedToken) => {
      const key = pricingAddress(token, wrappedNative)
      return key ? (lpPrices.data?.quotes.get(key)?.usd ?? null) : null
    }
    const map = new Map<string, LpValuation>()
    for (const position of positions) {
      map.set(
        position.id,
        valueLpPosition(
          {
            lpBalance: position.lpBalance,
            totalSupply: position.totalSupply,
            reserve0: position.reserve0,
            reserve1: position.reserve1,
            decimals0: position.token0.decimals,
            decimals1: position.token1.decimals
          },
          priceOf(position.token0),
          priceOf(position.token1)
        )
      )
    }
    return map
  }, [positions, lpPrices.data, wrappedNative])
  const lpTotal = useMemo(
    () => totalLpUsd(positions.map((position) => valuations.get(position.id)?.usd ?? null)),
    [positions, valuations]
  )
  const showLpTotal = Boolean(isConnected && !loading && !positionsError && positions.length > 0)
  const lpTotalValue = lpTotal.priced > 0 ? formatUsd(lpTotal.total) : lpPricesLoading ? '…' : '—'
  const lpTotalNote = (() => {
    const count = positions.length
    const noun = `${count} position${count === 1 ? '' : 's'}`
    if (lpTotal.priced > 0 && lpTotal.partial) {
      return `${noun} · partial — ${lpTotal.unpriced} unpriced`
    }
    if (lpTotal.priced > 0) return noun
    if (lpPricesLoading) return 'Fetching public prices…'
    return `${noun} · USD unavailable`
  })()

  // /pool?tokenA=…&tokenB=… preselects the add-liquidity pair (same resolver as /swap?from=…&to=…).
  const tokenAQuery = searchParams.get('tokenA')
  const tokenBQuery = searchParams.get('tokenB')
  useEffect(() => {
    if (!tokenAQuery && !tokenBQuery) return
    const key = `${tokenAQuery ?? ''}|${tokenBQuery ?? ''}`
    if (appliedPairQuery.current === key) return
    const nextA = resolveListedToken(tokens, tokenAQuery, network)
    const nextB = resolveListedToken(tokens, tokenBQuery, network)
    // Wait for the token list if a side does not resolve yet; never apply half a pair or A === B.
    if ((tokenAQuery && !nextA) || (tokenBQuery && !nextB)) return
    if (nextA && nextB && nextA.address.toLowerCase() === nextB.address.toLowerCase()) return
    appliedPairQuery.current = key
    selectPair(nextA, nextB)
    // selectPair only calls state setters; the query + token list are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenAQuery, tokenBQuery, tokens, network])

  function selectPair(nextA: ListedToken | null, nextB: ListedToken | null) {
    quoteGeneration.current += 1
    if (nextA) setTokenA(nextA)
    if (nextB) setTokenB(nextB)
    setField('A')
    setAmountA('')
    setAmountB('')
    setHint(null)
  }

  function selectRewardPair() {
    const ybac = resolveListedToken(tokens, YBAC_ADDRESS, network)
    const wpls = resolveListedToken(tokens, WPLS_ADDRESS, network)
    if (ybac && wpls) selectPair(ybac, wpls)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Liquidity rewards: current share of the PulseX V2 YBAC/WPLS pool × weekly reward (estimate only).
  const rewardPosition = positions.find((position) => isRewardPair(position.pair, YBAC_PULSEX_V2_PAIR)) ?? null
  const rewardEstimate = rewardPosition
    ? estimateWeeklyReward(rewardPosition.lpBalance, rewardPosition.totalSupply)
    : null

  useEffect(() => {
    if (!client) return
    const generation = quoteGeneration.current
    const decimals = field === 'A' ? tokenA.decimals : tokenB.decimals
    const raw = parseTypedAmount(independentAmount, decimals)
    if (!raw) {
      setHint(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled || generation !== quoteGeneration.current) return
      setHint({ tone: 'muted', text: 'Reading the PulseX V2 pool…' })
      void quoteAddLiquidity(client, tokenA, tokenB, field, raw)
        .then((quote) => {
          if (cancelled || generation !== quoteGeneration.current) return
          if (quote.mode === 'invalid') {
            setHint({ tone: 'danger', text: quote.message })
            return
          }
          if (quote.mode === 'empty') {
            setHint({ tone: 'muted', text: 'No PulseX V2 pool yet. Enter both amounts to set the starting price.' })
            return
          }
          const nextA = formatExactUnits(quote.amountA, tokenA.decimals)
          const nextB = formatExactUnits(quote.amountB, tokenB.decimals)
          if (field === 'A') setAmountB(nextB)
          else setAmountA(nextA)
          setHint({ tone: 'muted', text: 'The other amount matches the current pool price.' })
        })
        .catch(() => {
          if (!cancelled && generation === quoteGeneration.current) {
            setHint({ tone: 'danger', text: 'Could not read the pool price. Enter both amounts manually.' })
          }
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [client, tokenA, tokenB, field, independentAmount])

  async function approveIfNeeded(token: ListedToken, amount: bigint) {
    if (!address || !client || isNativeListed(token)) return
    const allowance = await client.readContract({
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [address, PULSEX_V2.router]
    })
    if (allowance >= amount) return
    // Match swap / remove-LP: exact amount by default; unlimited only when settings allow it.
    const approveAmount = unlimitedApproval ? maxUint256 : amount
    const sim = await simulateWrite(client, {
      account: address,
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [PULSEX_V2.router, approveAmount]
    })
    if (!sim.ok) throw new Error(sim.reason)
    const hash = await writeContractAsync({
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [PULSEX_V2.router, approveAmount],
      chainId: 369
    })
    await client.waitForTransactionReceipt({ hash })
    recordLocalTx({
      hash,
      kind: 'approve',
      summary: unlimitedApproval
        ? `Approve unlimited ${token.symbol} for PulseX V2 LP`
        : `Approve ${token.symbol} for PulseX V2 LP`,
      at: Date.now()
    })
  }

  async function addLiquidity() {
    if (!address || !client) return
    if (walletChainId != null && walletChainId !== 369) {
      setError('Switch wallet to PulseChain (369) first.')
      return
    }
    try {
      setError(null)
      setStatus(null)
      setTxHash(null)
      const typed = parseTypedAmount(independentAmount, field === 'A' ? tokenA.decimals : tokenB.decimals)
      if (!typed) throw new Error('Enter an amount.')
      const quote = await quoteAddLiquidity(client, tokenA, tokenB, field, typed)
      if (quote.mode === 'invalid') throw new Error(quote.message)
      let rawA: bigint
      let rawB: bigint
      if (quote.mode === 'priced') {
        rawA = quote.amountA
        rawB = quote.amountB
        setAmountA(formatExactUnits(rawA, tokenA.decimals))
        setAmountB(formatExactUnits(rawB, tokenB.decimals))
      } else {
        const otherTyped = parseTypedAmount(field === 'A' ? amountB : amountA, field === 'A' ? tokenB.decimals : tokenA.decimals)
        if (!otherTyped) throw new Error('No PulseX V2 pool yet. Enter both amounts to set the starting price.')
        rawA = field === 'A' ? typed : otherTyped
        rawB = field === 'A' ? otherTyped : typed
      }
      if (rawA === 0n || rawB === 0n) throw new Error('Enter an amount greater than 0.')

      const balanceOfA = await readWalletBalance(client, tokenA, address)
      const balanceOfB = await readWalletBalance(client, tokenB, address)
      if (balanceOfA < rawA) {
        throw new Error(
          `Not enough ${tokenA.symbol}. This wallet has ${formatExactUnits(balanceOfA, tokenA.decimals)} ${tokenA.symbol}.`
        )
      }
      if (balanceOfB < rawB) {
        throw new Error(
          `Not enough ${tokenB.symbol}. This wallet has ${formatExactUnits(balanceOfB, tokenB.decimals)} ${tokenB.symbol}.`
        )
      }

      const minA = slippageMin(rawA, slippageBips)
      const minB = slippageMin(rawB, slippageBips)
      const deadline = deadlineTimestamp(deadlineMinutes)
      const nativeA = isNativeListed(tokenA)
      const nativeB = isNativeListed(tokenB)

      const chainClient = client
      async function finishAdd(hash: `0x${string}`) {
        const receipt = await chainClient.waitForTransactionReceipt({ hash })
        if (receipt.status !== 'success') throw new Error('The liquidity transaction reverted on-chain.')
        recordLocalTx({
          hash,
          kind: 'add-liquidity',
          summary: `Add ${tokenA.symbol}/${tokenB.symbol} on PulseX V2`,
          at: Date.now()
        })
      }

      if (nativeA || nativeB) {
        const token = nativeA ? tokenB : tokenA
        const tokenAmount = nativeA ? rawB : rawA
        const ethAmount = nativeA ? rawA : rawB
        const tokenMin = nativeA ? minB : minA
        const ethMin = nativeA ? minA : minB
        await approveIfNeeded(token, tokenAmount)
        const sim = await simulateWrite(client, {
          account: address,
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidityETH',
          args: [token.address as `0x${string}`, tokenAmount, tokenMin, ethMin, address, deadline],
          value: ethAmount
        })
        if (!sim.ok) throw new Error(sim.reason)
        const hash = await writeContractAsync({
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidityETH',
          args: [token.address as `0x${string}`, tokenAmount, tokenMin, ethMin, address, deadline],
          value: ethAmount,
          chainId: 369
        })
        setTxHash(hash)
        await finishAdd(hash)
      } else {
        await approveIfNeeded(tokenA, rawA)
        await approveIfNeeded(tokenB, rawB)
        const sim = await simulateWrite(client, {
          account: address,
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidity',
          args: [
            tokenA.address as `0x${string}`,
            tokenB.address as `0x${string}`,
            rawA,
            rawB,
            minA,
            minB,
            address,
            deadline
          ]
        })
        if (!sim.ok) throw new Error(sim.reason)
        const hash = await writeContractAsync({
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidity',
          args: [
            tokenA.address as `0x${string}`,
            tokenB.address as `0x${string}`,
            rawA,
            rawB,
            minA,
            minB,
            address,
            deadline
          ],
          chainId: 369
        })
        setTxHash(hash)
        await finishAdd(hash)
      }
      setStatus('Liquidity added.')
      // Ignore an in-flight pool quote so it cannot refill the inputs we just cleared.
      quoteGeneration.current += 1
      setAmountA('')
      setAmountB('')
      setHint(null)
      refetch()
      void balanceA.refetch()
      void balanceB.refetch()
    } catch (err) {
      setError(liquidityErrorMessage(err))
      setStatus(null)
    }
  }

  return (
    <div className="two-panel pool-page">
      <section className="lp-rewards" aria-labelledby="lp-rewards-title">
        <div className="lp-rewards-body">
          <span className="lp-rewards-eyebrow">Liquidity rewards</span>
          <h2 id="lp-rewards-title">
            {LP_REWARD_WEEKLY_YBAC} YBAC every week for YBAC/WPLS liquidity providers
          </h2>
          <p>
            Rewards are split by each wallet's share of the YBAC/WPLS pool on PulseX V2. A snapshot is taken every
            Sunday, and rewards are sent to eligible wallets afterward.
          </p>
          {isConnected && rewardPosition && rewardEstimate != null ? (
            <p className="lp-rewards-eligible">
              <strong>You're eligible.</strong> Estimated weekly share: ~
              {formatRawAmount(rewardEstimate, LP_REWARD_DECIMALS, 4)} YBAC (
              {poolShareLabel(rewardPosition.lpBalance, rewardPosition.totalSupply)} of the pool ×{' '}
              {LP_REWARD_WEEKLY_YBAC} YBAC). Estimate based on your current LP; the Sunday snapshot decides.
            </p>
          ) : null}
          <p className="lp-rewards-fine">
            Rewards are sent manually by the BagSwap team and may change or end at any time. Contracts are not eligible.
          </p>
        </div>
        <Link
          className="lp-rewards-cta"
          to={rewardPoolPath(YBAC_ADDRESS, WPLS_ADDRESS)}
          onClick={selectRewardPair}
        >
          Add YBAC + WPLS liquidity
        </Link>
      </section>

      <section className="card-kraft swap-card" ref={formRef} id="add-liquidity">
        <header>
          <div>
            <h1>Add liquidity</h1>
            <p>PulseX V2 on PulseChain (369). Amounts follow the pool price. Leftover tokens are refunded within slippage.</p>
          </div>
          <SettingsMenu />
        </header>
        <div className="pool-amounts">
          <CurrencyField
            label="Token A"
            token={tokenA}
            value={amountA}
            fiat={fiatA}
            {...liquidityBalance(walletReady, balanceA, () => {
              setField('A')
              setAmountA(formatExactUnits(maxSpendable(tokenA, balanceA.value), tokenA.decimals))
            })}
            onChange={(value) => {
              setField('A')
              setAmountA(value)
            }}
            onPick={() => setPicking('A')}
          />
          <CurrencyField
            label="Token B"
            token={tokenB}
            value={amountB}
            fiat={fiatB}
            {...liquidityBalance(walletReady, balanceB, () => {
              setField('B')
              setAmountB(formatExactUnits(maxSpendable(tokenB, balanceB.value), tokenB.decimals))
            })}
            onChange={(value) => {
              setField('B')
              setAmountB(value)
            }}
            onPick={() => setPicking('B')}
          />
        </div>
        {hint ? <p className={hint.tone === 'danger' ? 'pool-hint danger' : 'pool-hint'}>{hint.text}</p> : null}
        <button type="button" className="swap-go" disabled={!isConnected || isPending} onClick={() => void addLiquidity()}>
          {isConnected ? (isPending ? 'Check wallet…' : 'Supply') : 'Connect wallet to supply'}
        </button>
        <TxStatus hash={txHash} chainId={369} message={status} error={error} />
        <p className="fine">
          Slippage {(slippageBips / 100).toFixed(2)}% · deadline {deadlineMinutes} minutes · PulseX V2 router ·{' '}
          {unlimitedApproval ? 'unlimited token approvals' : 'exact token approvals'}
        </p>
        <TokenModal
          open={picking !== null}
          tokens={tokens}
          selected={picking === 'A' ? tokenA : tokenB}
          chainId={369}
          onClose={() => setPicking(null)}
          onSelect={(token) => {
            if (picking === 'A') setTokenA(token)
            else setTokenB(token)
            if (field === 'A') setAmountB('')
            else setAmountA('')
          }}
        />
      </section>

      <aside className="card-dark positions">
        <header className="positions-head">
          <div>
            <h2>Your liquidity</h2>
            <p>LP balances on PulseX V1/V2, 9inch V2, and SparkSwap V2 among listed tokens.</p>
          </div>
          {showLpTotal ? (
            <div className="lp-total" aria-live="polite">
              <span className="lp-total-label">Total value</span>
              <strong>{lpTotalValue}</strong>
              <span className="lp-total-note">{lpTotalNote}</span>
            </div>
          ) : null}
        </header>
        {!isConnected ? (
          <div className="empty">
            <p>Connect a wallet to load your PulseChain LP positions.</p>
            <WalletButton />
          </div>
        ) : loading ? (
          <p className="muted">Scanning factories for LP tokens…</p>
        ) : positionsError ? (
          <p className="err">{positionsError}</p>
        ) : positions.length === 0 ? (
          <p className="muted">
            No LP tokens found for this address in scanned pairs (up to {LP_SCAN_TOKEN_CAP} listed tokens × four
            factories). Exotic pools outside the curated/list set are not enumerated — PulseX V2 has too many pairs for
            a full <code>allPairs</code> walk in the browser.
          </p>
        ) : (
          <ul>
            {positions.map((position) => {
              const valuation = valuations.get(position.id)
              const sides = [
                { token: position.token0, amount: valuation?.amount0 ?? 0n, usd: valuation?.usd0 ?? null },
                { token: position.token1, amount: valuation?.amount1 ?? 0n, usd: valuation?.usd1 ?? null }
              ]
              const unpriced = sides.filter((side) => side.usd == null).map((side) => displaySymbol(side.token))
              return (
                <li key={position.id}>
                  <div className="pair-head">
                    <TokenLogo token={position.token0} />
                    <TokenLogo token={position.token1} />
                    <div>
                      <strong>
                        {displaySymbol(position.token0)} / {displaySymbol(position.token1)}
                      </strong>
                      <em>
                        {position.venue.name} · {poolShareLabel(position.lpBalance, position.totalSupply)} of pool
                      </em>
                    </div>
                    <span className="lp-usd" title="Estimated USD value of your share of the pool">
                      {lpUsdLabel(valuation?.usd, lpPricesLoading, formatUsd)}
                    </span>
                  </div>
                  <div className="lp-underlying">
                    {sides.map((side) => (
                      <div className="lp-side" key={side.token.address}>
                        <span>
                          {formatRawAmount(side.amount, side.token.decimals, 6)} {displaySymbol(side.token)}
                        </span>
                        <span className="lp-side-usd">{lpUsdLabel(side.usd, lpPricesLoading, formatUsd)}</span>
                      </div>
                    ))}
                  </div>
                  {!lpPricesLoading && valuation?.usd == null && unpriced.length > 0 ? (
                    <p className="lp-note">No USD price for {unpriced.join(' or ')} — position value unavailable.</p>
                  ) : null}
                  <p className="lp">
                    LP {formatRawAmount(position.lpBalance, 18, 6)}{' '}
                    <a href={explorerAddressUrl(369, position.pair)} target="_blank" rel="noopener noreferrer">
                      pair
                    </a>
                  </p>
                  <button type="button" className="remove" onClick={() => setRemoving(position)}>
                    Remove
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </aside>

      {removing ? (
        <RemoveLiquidityModal
          position={removing}
          onClose={() => setRemoving(null)}
          onDone={() => refetch()}
        />
      ) : null}

      <style>{`
        .pool-page h1, .positions h2 { font-family: var(--font-display); margin: 0; }
        .pool-page header, .positions header { margin-bottom: 16px; }
        .pool-page header p, .positions header p { margin: 6px 0 0; color: var(--text-muted); font-size: 13px; }
        .pool-amounts { display: grid; gap: 12px; margin-bottom: 10px; }
        .pool-hint { margin: 0 0 14px; color: var(--text-muted); font-size: 13px; line-height: 1.4; }
        .pool-hint.danger { color: var(--danger); }
        .swap-go {
          width: 100%; border: 0; border-radius: 16px; padding: 16px;
          background: var(--accent); color: var(--on-accent); font-size: 18px; font-weight: 700;
        }
        .swap-go:disabled { opacity: 0.55; cursor: not-allowed; }
        .fine { color: var(--text-dim); font-size: 12px; margin: 12px 0 0; }
        .positions { padding: 22px; }
        .positions .empty {
          display: grid; gap: 14px; justify-items: start;
          background: var(--surface-2); border: 1px solid var(--line);
          border-radius: var(--radius-lg); padding: 16px;
        }
        .positions .muted, .positions .empty p { color: var(--text-muted); margin: 0; font-size: 14px; line-height: 1.45; }
        .positions .err { color: var(--danger); }
        .positions ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
        .positions li {
          background: var(--surface-2); border: 1px solid var(--line);
          border-radius: var(--radius-lg); padding: 14px; display: grid; gap: 8px;
        }
        .pair-head { display: flex; gap: 8px; align-items: center; }
        .pair-head .token-logo:nth-child(2) { margin-left: -10px; box-shadow: 0 0 0 2px var(--surface-2); }
        .pair-head div { display: grid; min-width: 0; }
        .pair-head em { font-style: normal; font-size: 12px; color: var(--text-muted); }
        .lp { margin: 0; font-size: 13px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
        .positions-head { display: flex; flex-wrap: wrap; gap: 12px 16px; align-items: flex-start; justify-content: space-between; }
        .positions-head > div:first-child { flex: 1 1 220px; min-width: 0; }
        .lp-total {
          display: grid; gap: 2px; justify-items: end; text-align: right;
          background: var(--surface-2); border: 1px solid var(--line);
          border-radius: var(--radius-lg); padding: 10px 14px;
        }
        .lp-total-label { font-size: 12px; color: var(--text-muted); }
        .lp-total strong { font-size: 22px; line-height: 1.15; color: var(--text); font-variant-numeric: tabular-nums; }
        .positions header .lp-total-note, .lp-total-note { font-size: 12px; color: var(--text-muted); margin: 0; }
        .pair-head .lp-usd {
          margin-left: auto; padding-left: 8px; white-space: nowrap;
          font-size: 17px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums;
        }
        .lp-underlying { display: grid; gap: 4px; }
        .lp-side {
          display: flex; justify-content: space-between; gap: 12px;
          font-size: 13px; color: var(--text); font-variant-numeric: tabular-nums;
        }
        .lp-side span:first-child { min-width: 0; overflow-wrap: anywhere; }
        .lp-side-usd { color: var(--text-muted); white-space: nowrap; }
        .lp-note { margin: 0; font-size: 12px; color: var(--text-muted); }
        .lp-rewards {
          grid-column: 1 / -1; min-width: 0;
          display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px 24px;
          background: var(--surface-2); border: 1px solid var(--line); border-left: 3px solid var(--accent);
          border-radius: var(--radius-lg); padding: 18px 22px;
        }
        .lp-rewards-body { flex: 1 1 420px; min-width: 0; display: grid; gap: 6px; }
        .lp-rewards-eyebrow {
          justify-self: start; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
          color: var(--accent); background: var(--accent-soft); border-radius: 999px; padding: 3px 10px;
        }
        .lp-rewards h2 { font-family: var(--font-display); font-size: 20px; line-height: 1.25; margin: 2px 0 0; color: var(--text); }
        .lp-rewards p { margin: 0; font-size: 14px; line-height: 1.45; color: var(--text-muted); }
        .lp-rewards .lp-rewards-eligible { color: var(--text); font-variant-numeric: tabular-nums; }
        .lp-rewards-eligible strong { color: var(--accent); }
        .lp-rewards .lp-rewards-fine { font-size: 12px; color: var(--text-muted); }
        .lp-rewards-cta {
          flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center;
          border-radius: 14px; padding: 12px 18px; font-weight: 700; text-decoration: none;
          background: var(--accent); color: var(--on-accent); white-space: nowrap;
        }
        .lp-rewards-cta:hover { background: var(--accent-hover); }
        @media (max-width: 520px) {
          .lp-rewards { padding: 16px; }
          .lp-rewards h2 { font-size: 18px; }
          .lp-rewards-cta { width: 100%; box-sizing: border-box; white-space: normal; text-align: center; }
        }
        @media (max-width: 520px) {
          .lp-total { justify-items: start; text-align: left; width: 100%; box-sizing: border-box; }
        }
        .remove {
          justify-self: start; border: 1px solid var(--line); border-radius: 999px;
          background: var(--accent-soft); color: var(--accent); padding: 8px 14px; font-weight: 650;
        }
      `}</style>
    </div>
  )
}
