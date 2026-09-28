import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { formatUnits } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { TokenLogo } from '@/components/TokenLogo'
import { TxStatus } from '@/components/TxStatus'
import {
  BRIDGE_ASSETS,
  BRIDGE_DEST_CHAIN_ID,
  BRIDGE_ERC20_ABI,
  BRIDGE_ETA_MINUTES,
  BRIDGE_SOURCE_CHAIN_ID,
  OFFICIAL_BRIDGE_URL,
  PULSECHAIN_BRIDGE,
  REVERSE_SIGNATURE_ETA_MINUTES,
  bridgeAsset,
  type BridgeAsset,
  type BridgeDirection
} from '@/config/bridge'
import { explorerAddressUrl, explorerTxUrl } from '@/config/networks'
import { listedToToken, nativeListed } from '@/config/tokens'
import { useBridgeFee, useBridgeLimits, useEthGasBuffer, useForeignConfirmations } from '@/hooks/useBridgeData'
import { useBridgeTracker } from '@/hooks/useBridgeTracker'
import { useReverseBridgeTracker, useReverseClaim } from '@/hooks/useReverseBridge'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import { gasDropAvailableHere, registerGasDrop, useGasDropClaims, useGasDropStatus } from '@/hooks/useGasDrop'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { useUsdPrices } from '@/hooks/useUsdPrices'
import {
  buildBridgeCall,
  elapsedMinutes,
  formatTokenAmount,
  maxBridgeable,
  planApprovals,
  resolveRecipient,
  validateBridgeAmount
} from '@/lib/bridge'
import { bridgeDirectionFromSearch, bridgeSourceChainId, BRIDGE_DIRECTION_PARAM } from '@/lib/bridgeRoute'
import {
  bridgeKey,
  isReverse,
  patchBridge,
  removeBridge,
  replaceBridgeHash,
  saveBridge,
  type PendingBridge,
  type StoredBridge
} from '@/lib/bridgeStore'
import { shortenAddress } from '@/lib/currency'
import { formatUsd } from '@/lib/format'
import { GAS_DROP_COPY, GAS_DROP_MARKER, gasDropFormPlan, type GasDropStatusResponse } from '@/lib/gasDrop'
import { pricingAddress } from '@/lib/prices'
import { revertReason, simulateWrite } from '@/lib/simulate'
import { buildSwapShareUrl, curatedYbac } from '@/lib/swapLink'
import { RecoverReversePanel, ReverseBridgeItem, ReverseForm } from './BridgeReverse'
import { ETH_NETWORK, PULSE_NETWORK, ethListed, isUserRejection, limitText, pulseListed } from './bridgeShared'

type Direction = BridgeDirection

export function BridgePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const direction: Direction = bridgeDirectionFromSearch(searchParams)
  const { isConnected } = useAccount()
  const { ensureChain, walletChainId } = useEnsureNetwork()
  const confirmations = useForeignConfirmations()
  const { bridges, ethBlock, now } = useBridgeTracker()
  const { pulseBlock, now: reverseNow } = useReverseBridgeTracker()
  useGasDropClaims(bridges)

  const setDirection = (next: Direction) => {
    if (next === direction) return
    const params = new URLSearchParams(searchParams)
    if (next === 'pls-to-eth') params.set(BRIDGE_DIRECTION_PARAM, 'pulsechain')
    else params.delete(BRIDGE_DIRECTION_PARAM)
    setSearchParams(params, { replace: true })
    // Prompt the wallet onto the new source chain right away.
    const chain = bridgeSourceChainId(next)
    if (isConnected && walletChainId !== chain) void ensureChain(chain)
  }

  return (
    <div className="two-panel bridge-page">
      <section className="card-kraft bridge-card">
        <header>
          <h1>Bridge</h1>
          <p>
            {direction === 'eth-to-pls' ? 'Ethereum → PulseChain' : 'PulseChain → Ethereum'} · official PulseChain bridge
          </p>
        </header>

        <div className="bridge-dir" role="radiogroup" aria-label="Bridge direction">
          {(
            [
              ['eth-to-pls', 'Ethereum → PulseChain'],
              ['pls-to-eth', 'PulseChain → Ethereum']
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={direction === value}
              className={direction === value ? 'on' : ''}
              onClick={() => setDirection(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="bridge-notice" role="note">
          <strong>Run by PulseChain, not BagSwap.</strong> Your wallet sends straight to the official PulseChain bridge
          contracts. BagSwap adds no fee and never holds your funds.{' '}
          {direction === 'eth-to-pls' ? (
            <>
              Transfers are not instant (usually {BRIDGE_ETA_MINUTES.low}–{BRIDGE_ETA_MINUTES.high} min). You pay gas in
              ETH on Ethereum.
            </>
          ) : (
            <>
              PulseChain → Ethereum takes two steps: send on PulseChain (gas in PLS), then — once the bridge validators
              have signed, usually {REVERSE_SIGNATURE_ETA_MINUTES.low}–{REVERSE_SIGNATURE_ETA_MINUTES.high} min — you
              claim on Ethereum (gas in ETH).
            </>
          )}
        </div>

        {direction === 'eth-to-pls' ? <ForwardForm /> : <ReverseForm />}
      </section>

      <BridgeTracker
        bridges={bridges}
        ethBlock={ethBlock}
        pulseBlock={pulseBlock}
        now={now}
        reverseNow={reverseNow}
        confirmations={confirmations.data ?? 65}
        direction={direction}
      />

      <style>{BRIDGE_CSS}</style>
    </div>
  )
}

function ForwardForm() {
  const [searchParams] = useSearchParams()
  const [asset, setAsset] = useState<BridgeAsset>(() => bridgeAsset(searchParams.get('asset')) ?? BRIDGE_ASSETS[0])
  const [typed, setTyped] = useState('')
  const [customOn, setCustomOn] = useState(false)
  const [customRecipient, setCustomRecipient] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null)
  const [busy, setBusy] = useState(false)

  const { address, isConnected } = useAccount()
  const { ensureChain, switching, walletChainId, error: switchError } = useEnsureNetwork()
  const ethClient = usePublicClient({ chainId: BRIDGE_SOURCE_CHAIN_ID })
  const { writeContractAsync } = useWriteContract()

  const listed = useMemo(() => ethListed(asset), [asset])
  const currency = useMemo(() => listedToToken(listed), [listed])
  const nativeCurrency = useMemo(() => listedToToken(nativeListed(ETH_NETWORK)), [])
  const balance = useCurrencyBalance(currency, BRIDGE_SOURCE_CHAIN_ID)
  const ethBalance = useCurrencyBalance(nativeCurrency, BRIDGE_SOURCE_CHAIN_ID)
  const prices = useUsdPrices(BRIDGE_SOURCE_CHAIN_ID, [listed], true)
  const priceKey = pricingAddress(listed, ETH_NETWORK.wrappedNative)
  const usdPrice = priceKey ? (prices.data?.quotes.get(priceKey)?.usd ?? null) : null

  const limits = useBridgeLimits(asset)
  const gasBuffer = useEthGasBuffer()
  const confirmations = useForeignConfirmations()

  const onEthereum = isConnected && walletChainId === BRIDGE_SOURCE_CHAIN_ID
  const balanceKnown = isConnected && !balance.isLoading && !balance.isError
  const ethKnown = isConnected && !ethBalance.isLoading && !ethBalance.isError
  const buffer = gasBuffer.data ?? 5n * 10n ** 15n

  const check = validateBridgeAmount({
    asset,
    typed,
    balance: balanceKnown ? balance.value : null,
    ethBalance: ethKnown ? ethBalance.value : null,
    gasBuffer: buffer,
    limits: limits.data ?? null
  })
  const fee = useBridgeFee(asset, check.raw)
  const feeAmount = check.raw != null && check.raw > 0n ? (fee.data ?? null) : null
  const received = check.raw != null && feeAmount != null ? check.raw - feeAmount : null

  const recipient = customOn ? resolveRecipient(customRecipient, address) : resolveRecipient('', address)
  const gasDrop = useGasDropStatus(recipient.ok ? recipient.address : null)
  const receivedUsdValue =
    received != null && received > 0n && usdPrice != null ? Number(formatUnits(received, asset.decimals)) * usdPrice : null
  const gasDropPlan = gasDropFormPlan(gasDrop.data ?? null, receivedUsdValue)

  const usdOf = (raw: bigint | null) => {
    if (raw == null || raw <= 0n) return null
    if (usdPrice == null) return prices.isLoading ? '…' : '—'
    return `~${formatUsd(Number(formatUnits(raw, asset.decimals)) * usdPrice)}`
  }
  const balanceUsd = balanceKnown ? usdOf(balance.value) : null

  let actionLabel = `Bridge ${asset.symbol} to PulseChain`
  let disabled = busy
  if (!isConnected) {
    actionLabel = 'Connect wallet (top right)'
    disabled = true
  } else if (!onEthereum) {
    actionLabel = switching ? 'Switching…' : 'Switch wallet to Ethereum'
  } else if (check.raw == null) {
    actionLabel = check.error ?? 'Enter an amount'
    disabled = true
  } else if (check.error) {
    actionLabel = 'Check amount'
    disabled = true
  } else if (!recipient.ok) {
    actionLabel = 'Check recipient'
    disabled = true
  } else if (limits.isLoading || fee.isLoading) {
    actionLabel = 'Reading bridge limits…'
    disabled = true
  } else if (limits.isError || fee.isError) {
    actionLabel = 'Bridge limits unavailable — retry shortly'
    disabled = true
  }
  if (busy) actionLabel = 'Check wallet…'

  async function onSubmit() {
    setError(null)
    setTxHash(null)
    if (!isConnected || !address) return
    if (!onEthereum) {
      await ensureChain(BRIDGE_SOURCE_CHAIN_ID)
      return
    }
    if (!ethClient || check.raw == null || check.error || !recipient.ok || received == null) return
    const amount = check.raw
    const to = recipient.address
    setBusy(true)
    try {
      if (asset.ethAddress !== null) {
        setStatus('Checking allowance…')
        const allowance = await ethClient.readContract({
          address: asset.ethAddress,
          abi: BRIDGE_ERC20_ABI,
          functionName: 'allowance',
          args: [address, PULSECHAIN_BRIDGE.foreignMediator]
        })
        for (const step of planApprovals(asset, allowance, amount)) {
          setStatus(
            step.kind === 'reset'
              ? `${asset.symbol} needs its old allowance reset to 0 first — confirm in your wallet…`
              : `Approve exactly ${formatTokenAmount(amount, asset.decimals)} ${asset.symbol} for the PulseChain bridge…`
          )
          const args = [PULSECHAIN_BRIDGE.foreignMediator, step.amount] as const
          const sim = await simulateWrite(ethClient, {
            account: address,
            address: asset.ethAddress,
            abi: BRIDGE_ERC20_ABI,
            functionName: 'approve',
            args
          })
          if (!sim.ok) throw new Error(`Approve would revert: ${sim.reason}`)
          const hash = await writeContractAsync({
            address: asset.ethAddress,
            abi: BRIDGE_ERC20_ABI,
            functionName: 'approve',
            args,
            chainId: BRIDGE_SOURCE_CHAIN_ID
          })
          setTxHash(hash)
          setStatus('Waiting for approval to confirm on Ethereum…')
          const receipt = await ethClient.waitForTransactionReceipt({ hash })
          if (receipt.status !== 'success') throw new Error('Approval transaction reverted.')
        }
      }

      const call = buildBridgeCall(asset, amount, to)
      setStatus('Simulating the bridge transaction…')
      const sim = await simulateWrite(ethClient, {
        account: address,
        address: call.address,
        abi: call.abi,
        functionName: call.functionName,
        args: call.args,
        value: call.value
      })
      if (!sim.ok) throw new Error(`Bridge transaction would revert: ${sim.reason}`)
      setStatus('Confirm the bridge transaction in your wallet…')
      const hash =
        call.kind === 'native'
          ? await writeContractAsync({
              address: call.address,
              abi: call.abi,
              functionName: call.functionName,
              args: call.args,
              value: call.value,
              chainId: BRIDGE_SOURCE_CHAIN_ID,
              dataSuffix: GAS_DROP_MARKER
            })
          : await writeContractAsync({
              address: call.address,
              abi: call.abi,
              functionName: call.functionName,
              args: call.args,
              chainId: BRIDGE_SOURCE_CHAIN_ID,
              dataSuffix: GAS_DROP_MARKER
            })
      const withGasDrop = gasDropPlan.register && gasDropAvailableHere()
      saveBridge({
        ethTxHash: hash,
        asset: asset.key,
        amount: amount.toString(),
        expected: received.toString(),
        sender: address,
        recipient: to,
        submittedAt: Date.now(),
        status: 'submitted',
        ...(withGasDrop ? { gasDrop: { status: 'registered' as const } } : {})
      })
      if (withGasDrop) registerGasDrop(hash)
      setTxHash(hash)
      setTyped('')
      setStatus('Submitted on Ethereum. Track it under “Your bridges”.')
      // Follow wallet speed-ups / cancels so the tracker keeps the right hash.
      void ethClient
        .waitForTransactionReceipt({
          hash,
          onReplaced: (replacement) => {
            if (replacement.reason === 'cancelled') {
              patchBridge(hash, { status: 'failed', error: 'Cancelled in your wallet. Nothing was bridged.' })
            } else {
              replaceBridgeHash(hash, replacement.transaction.hash)
              if (withGasDrop) registerGasDrop(replacement.transaction.hash)
            }
          }
        })
        .catch(() => undefined)
    } catch (err) {
      setStatus(null)
      setError(isUserRejection(err) ? 'Cancelled in wallet.' : revertReason(err))
    } finally {
      setBusy(false)
    }
  }

  const maxRaw = balanceKnown ? maxBridgeable(asset, balance.value, buffer) : null
  const receiveListed = pulseListed(asset)

  return (
    <>
        <div className="bridge-assets" role="radiogroup" aria-label="Asset">
          {BRIDGE_ASSETS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="radio"
              aria-checked={item.key === asset.key}
              className={item.key === asset.key ? 'on' : ''}
              onClick={() => {
                setAsset(item)
                setTyped('')
                setError(null)
              }}
            >
              <TokenLogo token={ethListed(item)} size={22} />
              {item.symbol}
            </button>
          ))}
        </div>

        <div className="bridge-field">
          <div className="bridge-field-top">
            <span>From Ethereum</span>
            <span>
              {isConnected ? (
                balance.isLoading ? (
                  'Balance …'
                ) : balance.isError ? (
                  'Balance unavailable'
                ) : (
                  <>
                    Balance {formatTokenAmount(balance.value, asset.decimals)} {asset.symbol}
                    {balanceUsd ? <span className="bridge-dim"> · {balanceUsd}</span> : null}
                    {maxRaw != null && maxRaw > 0n ? (
                      <button type="button" onClick={() => setTyped(formatUnits(maxRaw, asset.decimals))}>
                        MAX
                      </button>
                    ) : null}
                  </>
                )
              ) : (
                'Connect to see balance'
              )}
            </span>
          </div>
          <div className="bridge-field-row">
            <span className="bridge-token">
              <TokenLogo token={listed} />
              {asset.symbol}
            </span>
            <input
              inputMode="decimal"
              placeholder="0.0"
              aria-label={`Amount of ${asset.symbol} to bridge`}
              value={typed}
              onChange={(event) => setTyped(event.target.value.replace(/[^0-9.]/g, ''))}
            />
          </div>
          {check.raw != null && check.raw > 0n ? <p className="bridge-fiat">{usdOf(check.raw)}</p> : null}
        </div>
        {check.error ? <p className="bridge-error">{check.error}</p> : null}
        {asset.ethAddress === null && balanceKnown ? (
          <p className="bridge-hint">
            MAX keeps about {formatTokenAmount(buffer, 18)} ETH back for Ethereum gas.
          </p>
        ) : null}
        {gasDropPlan.show && gasDrop.data ? <GasDropOffer status={gasDrop.data} line={gasDropPlan.line} tone={gasDropPlan.tone} /> : null}

        <div className="bridge-receive">
          <div>
            <span className="bridge-dim">You receive on PulseChain</span>
            <strong>
              <TokenLogo token={receiveListed} size={22} />
              {received != null ? formatTokenAmount(received, asset.decimals) : '0'} {asset.pulseSymbol}
            </strong>
          </div>
          <p>
            {asset.pulseName} ·{' '}
            <a href={explorerAddressUrl(BRIDGE_DEST_CHAIN_ID, asset.pulseAddress)} target="_blank" rel="noreferrer">
              {shortenAddress(asset.pulseAddress)}
            </a>
            {asset.key === 'ETH'
              ? '. ETH arrives as WETH on PulseChain — swap it to PLS or YBAC after it lands.'
              : ` — the bridged Ethereum ${asset.symbol}, not the PulseChain fork copy that shares its Ethereum address.`}
          </p>
        </div>

        <div className="bridge-recipient">
          <label className="bridge-toggle">
            <input type="checkbox" checked={customOn} onChange={(event) => setCustomOn(event.target.checked)} />
            Send to a different PulseChain address
          </label>
          {customOn ? (
            <>
              <input
                className="bridge-address"
                placeholder="0x… recipient on PulseChain"
                spellCheck={false}
                autoComplete="off"
                value={customRecipient}
                onChange={(event) => setCustomRecipient(event.target.value.trim())}
                aria-invalid={!recipient.ok}
              />
              {!recipient.ok && customRecipient ? <p className="bridge-error">{recipient.reason}</p> : null}
              {recipient.ok && recipient.custom ? (
                <p className="bridge-hint">
                  Only use an address you control on PulseChain. Exchange deposit addresses may not credit bridged
                  tokens.
                </p>
              ) : null}
            </>
          ) : (
            <p className="bridge-hint">
              Recipient: {address ? `${shortenAddress(address)} (your connected wallet)` : 'your connected wallet'}
            </p>
          )}
        </div>

        <dl className="bridge-details">
          <div>
            <dt>Bridge fee</dt>
            <dd>
              {fee.isLoading
                ? '…'
                : fee.isError
                  ? 'Unavailable'
                  : fee.data === 0n
                    ? 'None right now'
                    : check.raw
                      ? `${formatTokenAmount(fee.data ?? 0n, asset.decimals)} ${asset.symbol}`
                      : `${formatTokenAmount(fee.data ?? 0n, asset.decimals)} ${asset.symbol} per 1 ${asset.symbol}`}
            </dd>
          </div>
          <div>
            <dt>BagSwap fee</dt>
            <dd>None</dd>
          </div>
          <div>
            <dt>Minimum per transfer</dt>
            <dd>{limits.data ? `${formatTokenAmount(limits.data.minPerTx, asset.decimals)} ${asset.symbol}` : limits.isError ? 'Unavailable' : '…'}</dd>
          </div>
          <div>
            <dt>Maximum per transfer</dt>
            <dd>{limits.data ? limitText(limits.data.maxPerTx, asset) : limits.isError ? 'Unavailable' : '…'}</dd>
          </div>
          <div>
            <dt>Left in today’s bridge limit</dt>
            <dd>{limits.data ? limitText(limits.data.remainingToday, asset) : limits.isError ? 'Unavailable' : '…'}</dd>
          </div>
          <div>
            <dt>Estimated time</dt>
            <dd>
              ~{BRIDGE_ETA_MINUTES.low}–{BRIDGE_ETA_MINUTES.high} min ({confirmations.data ?? 65} Ethereum confirmations)
            </dd>
          </div>
          <div>
            <dt>Gas</dt>
            <dd>{asset.ethAddress === null ? 'One Ethereum tx' : 'Ethereum approve (exact amount) + bridge tx'}</dd>
          </div>
        </dl>

        <button type="button" className="bridge-go" disabled={disabled} onClick={() => void onSubmit()}>
          {actionLabel}
        </button>
        {switchError ? <p className="bridge-error">{switchError}</p> : null}
        <TxStatus hash={txHash} chainId={BRIDGE_SOURCE_CHAIN_ID} message={status} error={error} />
        <p className="bridge-fine">
          Fee and limits are read live from the bridge contracts (fee manager on PulseChain, limits on both mediators).
          Contracts:{' '}
          <a href={explorerAddressUrl(BRIDGE_SOURCE_CHAIN_ID, PULSECHAIN_BRIDGE.foreignMediator)} target="_blank" rel="noreferrer">
            Ethereum mediator
          </a>
          {asset.ethAddress === null ? (
            <>
              {' · '}
              <a href={explorerAddressUrl(BRIDGE_SOURCE_CHAIN_ID, PULSECHAIN_BRIDGE.wethRouter)} target="_blank" rel="noreferrer">
                ETH wrap-and-relay helper
              </a>
            </>
          ) : null}
          {' · '}
          <a href={explorerAddressUrl(BRIDGE_DEST_CHAIN_ID, PULSECHAIN_BRIDGE.homeMediator)} target="_blank" rel="noreferrer">
            PulseChain mediator
          </a>
        </p>
    </>
  )
}

function BridgeTracker({
  bridges,
  ethBlock,
  pulseBlock,
  now,
  reverseNow,
  confirmations,
  direction
}: {
  bridges: StoredBridge[]
  ethBlock: bigint | null
  pulseBlock: bigint | null
  now: number
  reverseNow: number
  confirmations: number
  direction: Direction
}) {
  const { claim, states } = useReverseClaim()
  return (
    <section className="card-kraft bridge-track">
      <h2>Your bridges</h2>
      {bridges.length === 0 ? (
        <p className="bridge-dim">
          Bridges you start here are tracked in this browser until they arrive (Ethereum → PulseChain) or until you
          claim them on Ethereum (PulseChain → Ethereum).
        </p>
      ) : (
        <ul>
          {bridges.map((item) =>
            isReverse(item) ? (
              <ReverseBridgeItem
                key={bridgeKey(item)}
                item={item}
                pulseBlock={pulseBlock}
                now={reverseNow}
                claimState={states[bridgeKey(item)]}
                onClaim={() => void claim(bridgeKey(item))}
              />
            ) : (
              <BridgeItem key={bridgeKey(item)} item={item} ethBlock={ethBlock} now={now} confirmations={confirmations} />
            )
          )}
        </ul>
      )}
      <RecoverReversePanel defaultOpen={direction === 'pls-to-eth' && bridges.every((item) => !isReverse(item))} />
      <p className="bridge-fine">
        Full bridge history (and recovery for anything stuck) is on the{' '}
        <a href={OFFICIAL_BRIDGE_URL} target="_blank" rel="noreferrer">
          official PulseChain bridge
        </a>
        .
      </p>
    </section>
  )
}

function BridgeItem({
  item,
  ethBlock,
  now,
  confirmations
}: {
  item: PendingBridge
  ethBlock: bigint | null
  now: number
  confirmations: number
}) {
  const navigate = useNavigate()
  const asset = bridgeAsset(item.asset)
  if (!asset) return null
  const amount = BigInt(item.amount)
  const expected = BigInt(item.expected)
  const step = item.status === 'submitted' ? 0 : item.status === 'waiting' ? 1 : item.status === 'arrived' ? 2 : -1
  const confs =
    ethBlock != null && item.ethBlock ? Number(ethBlock - BigInt(item.ethBlock) + 1n) : null
  const minutes = elapsedMinutes(item.submittedAt, item.arrivedAt ?? now)
  const input = pulseListed(asset)

  const swapTo = (target: 'PLS' | 'YBAC') => {
    const output = target === 'PLS' ? nativeListed(PULSE_NETWORK) : curatedYbac()
    const path = buildSwapShareUrl({
      chainId: BRIDGE_DEST_CHAIN_ID,
      input,
      output,
      network: PULSE_NETWORK,
      amount: formatUnits(expected, asset.decimals),
      origin: ''
    })
    navigate(path)
  }

  return (
    <li className={`bridge-item ${item.status}`}>
      <div className="bridge-item-head">
        <strong>
          {formatTokenAmount(amount, asset.decimals)} {asset.symbol} → {asset.pulseSymbol}
        </strong>
        <span className="bridge-dim">to {shortenAddress(item.recipient)}</span>
      </div>
      <ol className="bridge-steps">
        <li className={step >= 0 ? 'done' : ''}>
          <span className="dot" aria-hidden="true" />
          <div>
            Submitted on Ethereum{' '}
            <a href={explorerTxUrl(BRIDGE_SOURCE_CHAIN_ID, item.ethTxHash)} target="_blank" rel="noreferrer">
              Etherscan
            </a>
            {item.status === 'submitted' ? <p className="bridge-dim">Waiting for the transaction to be mined…</p> : null}
            {item.status === 'submitted' && minutes >= 120 ? (
              <p className="bridge-dim">Still unmined after 2 hours? If your wallet shows it dropped, dismiss this entry.</p>
            ) : null}
          </div>
        </li>
        <li className={step >= 1 ? (step > 1 ? 'done' : 'active') : ''}>
          <span className="dot" aria-hidden="true" />
          <div>
            Waiting for the bridge
            {item.status === 'waiting' ? (
              <p className="bridge-dim">
                {confs != null
                  ? `${Math.min(confs, confirmations)}/${confirmations} Ethereum confirmations · `
                  : ''}
                {minutes} min elapsed · usually {BRIDGE_ETA_MINUTES.low}–{BRIDGE_ETA_MINUTES.high} min. Validators sign
                and execute it on PulseChain automatically.
              </p>
            ) : null}
          </div>
        </li>
        <li className={step >= 2 ? 'done' : ''}>
          <span className="dot" aria-hidden="true" />
          <div>
            Arrived on PulseChain{' '}
            {item.status === 'arrived' ? (
              <a
                href={
                  item.pulseTxHash
                    ? explorerTxUrl(BRIDGE_DEST_CHAIN_ID, item.pulseTxHash)
                    : explorerAddressUrl(BRIDGE_DEST_CHAIN_ID, item.recipient)
                }
                target="_blank"
                rel="noreferrer"
              >
                PulseScan
              </a>
            ) : null}
            {item.status === 'arrived' ? (
              <p className="bridge-dim">
                {formatTokenAmount(expected, asset.decimals)} {asset.pulseSymbol} delivered in about {minutes} min.
              </p>
            ) : null}
          </div>
        </li>
        {item.gasDrop ? <GasDropStep item={item} /> : null}
      </ol>
      {item.status === 'failed' ? (
        <p className="bridge-error">
          {item.error ?? 'Something went wrong.'}{' '}
          <a href={OFFICIAL_BRIDGE_URL} target="_blank" rel="noreferrer">
            Official bridge
          </a>
        </p>
      ) : null}
      <div className="bridge-item-actions">
        {item.status === 'arrived' ? (
          <>
            <button type="button" className="primary" onClick={() => swapTo('PLS')}>
              Swap {asset.pulseSymbol} → PLS
            </button>
            <button type="button" className="primary" onClick={() => swapTo('YBAC')}>
              Swap {asset.pulseSymbol} → YBAC
            </button>
          </>
        ) : null}
        {item.status === 'arrived' || item.status === 'failed' || (item.status === 'submitted' && minutes >= 120) ? (
          <button type="button" onClick={() => removeBridge(item.ethTxHash)}>
            Dismiss
          </button>
        ) : null}
      </div>
    </li>
  )
}

function GasDropOffer({ status, line, tone }: { status: GasDropStatusResponse; line: string; tone: 'ok' | 'muted' }) {
  return (
    <div className="gas-drop-offer" role="note">
      <p>
        <span aria-hidden="true">⛽ </span>
        {GAS_DROP_COPY.offer(status.dropPls, status.minUsd)}
      </p>
      <p className={tone === 'ok' ? 'gas-drop-ok' : 'bridge-dim'}>{line}</p>
      <p className="bridge-hint">{GAS_DROP_COPY.rules}</p>
    </div>
  )
}

function GasDropStep({ item }: { item: PendingBridge }) {
  const drop = item.gasDrop
  if (!drop) return null
  const arrived = item.status === 'arrived'
  const done = drop.status === 'sent'
  return (
    <li className={done ? 'done' : arrived && drop.status !== 'ineligible' ? 'active' : ''}>
      <span className="dot" aria-hidden="true" />
      <div>
        Free gas for swaps{' '}
        {done && drop.dropTxHash ? (
          <a href={explorerTxUrl(BRIDGE_DEST_CHAIN_ID, drop.dropTxHash)} target="_blank" rel="noreferrer">
            PulseScan
          </a>
        ) : null}
        {done ? (
          <p className="gas-drop-ok">✓ {GAS_DROP_COPY.sent(drop.amountPls ?? '')}. You’re ready to swap.</p>
        ) : drop.status === 'ineligible' ? (
          <p className="bridge-dim">Not sent: {drop.message ?? 'this bridge does not qualify.'}</p>
        ) : !arrived ? (
          item.status === 'failed' ? null : <p className="bridge-dim">Checked after the transfer arrives. Subject to daily supply.</p>
        ) : (
          <p className="bridge-dim">{drop.status === 'waiting' && drop.message ? drop.message : GAS_DROP_COPY.sending}</p>
        )}
      </div>
    </li>
  )
}

const BRIDGE_CSS = `
  .bridge-card, .bridge-track { padding: 22px 24px 24px; min-width: 0; overflow: hidden; }
  .bridge-card header { margin-bottom: 12px; }
  .bridge-card h1 { margin: 0; font-family: var(--font-display); font-size: 40px; line-height: 1.05; }
  .bridge-card header p { margin: 6px 0 0; color: var(--text-muted); opacity: 0.75; }
  .bridge-track h2 { margin: 0 0 12px; font-size: 20px; }
  .bridge-dim { color: var(--text-muted); font-size: 13px; }
  .bridge-notice {
    background: var(--accent-soft); border-radius: 14px; padding: 12px 14px; margin-bottom: 14px;
    font-size: 13px; line-height: 1.5; overflow-wrap: anywhere;
  }
  .bridge-dir {
    display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; margin-bottom: 12px;
    background: var(--surface-2); border: 1px solid var(--line); border-radius: 999px;
  }
  .bridge-dir button {
    border: 0; border-radius: 999px; min-height: 44px; padding: 8px 10px; background: transparent;
    color: var(--text-muted); font-weight: 700; font-size: 14px; line-height: 1.2;
  }
  .bridge-dir button.on { background: var(--accent); color: var(--on-accent); }
  .bridge-warn {
    margin: 12px 0 0; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line);
    background: var(--surface-3); color: var(--text-muted); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere;
  }
  .bridge-warn strong { color: var(--text); }
  .bridge-recover { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 12px; }
  .bridge-recover summary { cursor: pointer; font-weight: 650; font-size: 14px; min-height: 32px; }
  .bridge-recover p { margin: 6px 0 8px; line-height: 1.45; }
  .bridge-recover form { display: flex; gap: 8px; flex-wrap: wrap; }
  .bridge-recover form input { flex: 1 1 220px; width: auto; }
  .bridge-recover form button {
    border: 1px solid var(--accent); border-radius: 12px; padding: 10px 16px; min-height: 48px;
    background: var(--accent); color: var(--on-accent); font-weight: 700;
  }
  .bridge-recover form button:disabled { opacity: 0.55; cursor: not-allowed; }
  .bridge-assets { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
  .bridge-assets button {
    display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 999px;
    padding: 8px 14px 8px 8px; min-height: 44px; background: var(--surface-2); color: var(--text-muted); font-weight: 650;
  }
  .bridge-assets button.on { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  .bridge-field {
    background: var(--surface-2); border: 1px solid var(--line); border-radius: 18px; padding: 14px 16px 16px; min-width: 0;
  }
  .bridge-field-top {
    display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;
    color: var(--text-muted); font-size: 13px; margin-bottom: 8px;
  }
  .bridge-field-top button {
    margin-left: 8px; border: 0; background: transparent; color: var(--accent-strong); font-weight: 700;
    min-height: 32px; padding: 4px 6px;
  }
  .bridge-field-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .bridge-token {
    display: inline-flex; align-items: center; gap: 8px; background: var(--surface-3); border-radius: 999px;
    padding: 8px 12px 8px 8px; min-height: 44px; font-weight: 700; flex: none;
  }
  .bridge-field input {
    flex: 1; border: 0; background: transparent; text-align: right; font-size: 28px; min-width: 0; color: var(--text);
    min-height: 44px; outline-offset: 4px;
  }
  .bridge-fiat { margin: 6px 0 0; text-align: right; color: var(--text-muted); font-size: 13px; font-variant-numeric: tabular-nums; }
  .bridge-error { color: var(--danger); font-size: 13px; line-height: 1.45; margin: 8px 0 0; overflow-wrap: anywhere; }
  .bridge-hint { color: var(--text-dim); font-size: 12px; line-height: 1.45; margin: 6px 0 0; overflow-wrap: anywhere; }
  .bridge-receive {
    margin-top: 12px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 18px; padding: 12px 16px;
  }
  .bridge-receive > div { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .bridge-receive strong { display: inline-flex; align-items: center; gap: 8px; font-size: 20px; overflow-wrap: anywhere; }
  .bridge-receive p { margin: 6px 0 0; color: var(--text-dim); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
  .bridge-recipient { margin-top: 12px; }
  .bridge-toggle { display: flex; align-items: center; gap: 8px; font-size: 14px; min-height: 44px; cursor: pointer; }
  .bridge-toggle input { width: 18px; height: 18px; accent-color: var(--accent); }
  .bridge-address {
    width: 100%; border: 1px solid var(--line); border-radius: 12px; background: var(--surface-2); color: var(--text);
    padding: 12px; min-height: 48px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 14px;
  }
  .bridge-address[aria-invalid="true"] { border-color: var(--danger); }
  .bridge-details { margin: 14px 0 0; display: grid; gap: 6px; }
  .bridge-details > div { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; }
  .bridge-details dt { color: var(--text-muted); }
  .bridge-details dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
  .bridge-go {
    width: 100%; margin-top: 16px; border: 0; border-radius: 16px; padding: 16px; min-height: 52px;
    background: var(--accent); color: var(--on-accent); font-size: 18px; font-weight: 700;
  }
  .bridge-go:disabled { opacity: 0.55; cursor: not-allowed; }
  .bridge-fine { color: var(--text-dim); font-size: 12px; line-height: 1.5; margin: 12px 0 0; overflow-wrap: anywhere; }
  .bridge-track ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  .bridge-item { background: var(--surface-2); border: 1px solid var(--line); border-radius: 18px; padding: 14px; }
  .bridge-item.failed { border-color: var(--danger); }
  .bridge-item.arrived, .bridge-item.claimed { border-color: var(--success); }
  .bridge-item.ready { border-color: var(--accent); }
  .bridge-item-head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; align-items: baseline; }
  .bridge-steps { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 10px; }
  .bridge-steps > li { display: flex; gap: 10px; font-size: 14px; color: var(--text-muted); }
  .bridge-steps > li.done, .bridge-steps > li.active { color: var(--text); }
  .bridge-steps p { margin: 4px 0 0; line-height: 1.45; }
  .bridge-steps .dot {
    width: 12px; height: 12px; margin-top: 4px; border-radius: 50%; flex: none;
    border: 2px solid var(--line); background: transparent;
  }
  .bridge-steps > li.done .dot { background: var(--success); border-color: var(--success); }
  .bridge-steps > li.active .dot { border-color: var(--accent); animation: bridge-pulse 1.2s ease-in-out infinite; }
  @keyframes bridge-pulse { 0%, 100% { box-shadow: 0 0 0 0 var(--accent-soft); } 50% { box-shadow: 0 0 0 6px var(--accent-soft); } }
  .bridge-item-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
  .bridge-item-actions:empty { display: none; }
  .bridge-item-actions button {
    border: 1px solid var(--line); border-radius: 999px; padding: 10px 14px; min-height: 44px;
    background: var(--surface-3); color: var(--text); font-weight: 650; font-size: 13px;
  }
  .bridge-item-actions button.primary { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  .bridge-item-actions button.claim { flex: 1 1 100%; min-height: 48px; font-size: 15px; }
  .bridge-item-actions button:disabled { opacity: 0.55; cursor: not-allowed; }
  .bridge-item .tx-status { margin: 8px 0 0; }
  .gas-drop-offer {
    margin-top: 12px; padding: 10px 14px; border-radius: 14px; border: 1px dashed var(--accent);
    background: var(--accent-soft); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere;
  }
  .gas-drop-offer p { margin: 0; }
  .gas-drop-offer p + p { margin-top: 4px; }
  .gas-drop-offer .bridge-hint { margin-top: 4px; }
  .gas-drop-ok { color: var(--success); font-weight: 650; font-size: 13px; }
  @media (max-width: 720px) {
    .bridge-card, .bridge-track { padding: 16px; }
    .bridge-card h1 { font-size: 28px; }
    .bridge-item-actions button { flex: 1 1 140px; }
  }
  @media (max-width: 480px) {
    .bridge-card, .bridge-track { padding: 14px; }
    .bridge-card h1 { font-size: 24px; }
    .bridge-field { padding: 12px; }
    .bridge-field input { font-size: 22px; }
    .bridge-assets button { flex: 1 1 30%; justify-content: center; padding: 8px 10px 8px 6px; }
    .bridge-dir button { font-size: 13px; padding: 6px; }
    .bridge-details > div { flex-wrap: wrap; }
  }
`
