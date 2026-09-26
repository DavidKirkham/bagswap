/**
 * PulseChain → Ethereum mode of the Bridge tab (official PulseChain OmniBridge):
 * send the bridged token on PulseChain, wait for validator signatures, claim on Ethereum.
 */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatUnits } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { TokenLogo } from '@/components/TokenLogo'
import { TxStatus } from '@/components/TxStatus'
import {
  BRIDGE_ASSETS,
  BRIDGE_DEST_CHAIN_ID,
  BRIDGE_SOURCE_CHAIN_ID,
  HOME_REQUIRED_CONFIRMATIONS_FALLBACK,
  OFFICIAL_BRIDGE_URL,
  PULSECHAIN_BRIDGE,
  REQUIRED_SIGNATURES_FALLBACK,
  REVERSE_SIGNATURE_ETA_MINUTES,
  bridgeAsset,
  type BridgeAsset
} from '@/config/bridge'
import { explorerAddressUrl, explorerTxUrl } from '@/config/networks'
import { listedToToken, nativeListed } from '@/config/tokens'
import { useClaimGasCost, useHomeAmbParams, usePlsGasBuffer, useReverseFee, useReverseLimits } from '@/hooks/useBridgeData'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import { useReverseRecovery, type ClaimUiState } from '@/hooks/useReverseBridge'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { useUsdPrices } from '@/hooks/useUsdPrices'
import { elapsedMinutes, formatTokenAmount, resolveRecipient } from '@/lib/bridge'
import { buildReverseSendCall, parsePulseTxInput, validateReverseAmount } from '@/lib/bridgeReverse'
import { patchBridge, removeBridge, replaceBridgeHash, saveBridge, type ReverseBridge } from '@/lib/bridgeStore'
import { shortenAddress } from '@/lib/currency'
import { formatUsd } from '@/lib/format'
import { pricingAddress } from '@/lib/prices'
import { revertReason, simulateWrite } from '@/lib/simulate'
import { ETH_NETWORK, PULSE_NETWORK, ethListed, ethWethListed, isUserRejection, limitText, pulseListed } from './bridgeShared'

/** Symbol the user ends up with on Ethereum. */
function receiveSymbol(asset: BridgeAsset, unwrapEth: boolean): string {
  if (asset.key === 'ETH') return unwrapEth ? 'ETH' : 'WETH'
  return asset.symbol
}

function feePercent(fee: bigint, probe: bigint): string {
  if (probe <= 0n) return ''
  const bps = Number((fee * 1_000_000n) / probe) / 10_000
  return `${bps.toLocaleString(undefined, { maximumFractionDigits: 3 })}%`
}

// ======================================================================= form

export function ReverseForm() {
  const [searchParams] = useSearchParams()
  const [asset, setAsset] = useState<BridgeAsset>(() => bridgeAsset(searchParams.get('asset')) ?? BRIDGE_ASSETS[0])
  const [typed, setTyped] = useState('')
  const [unwrapEth, setUnwrapEth] = useState(true)
  const [customOn, setCustomOn] = useState(false)
  const [customRecipient, setCustomRecipient] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null)
  const [busy, setBusy] = useState(false)

  const { address, isConnected } = useAccount()
  const { ensureChain, switching, walletChainId, error: switchError } = useEnsureNetwork()
  const plsClient = usePublicClient({ chainId: BRIDGE_DEST_CHAIN_ID })
  const { writeContractAsync } = useWriteContract()

  const listed = useMemo(() => pulseListed(asset), [asset])
  const currency = useMemo(() => listedToToken(listed), [listed])
  const plsCurrency = useMemo(() => listedToToken(nativeListed(PULSE_NETWORK)), [])
  const balance = useCurrencyBalance(currency, BRIDGE_DEST_CHAIN_ID)
  const plsBalance = useCurrencyBalance(plsCurrency, BRIDGE_DEST_CHAIN_ID)
  // Price the Ethereum original (1:1 backed) so USD values match the other direction.
  const ethToken = useMemo(() => ethListed(asset), [asset])
  const prices = useUsdPrices(BRIDGE_SOURCE_CHAIN_ID, [ethToken], true)
  const priceKey = pricingAddress(ethToken, ETH_NETWORK.wrappedNative)
  const usdPrice = priceKey ? (prices.data?.quotes.get(priceKey)?.usd ?? null) : null

  const limits = useReverseLimits(asset)
  const plsBuffer = usePlsGasBuffer()
  const claimGas = useClaimGasCost()
  const amb = useHomeAmbParams()

  const onPulse = isConnected && walletChainId === BRIDGE_DEST_CHAIN_ID
  const balanceKnown = isConnected && !balance.isLoading && !balance.isError
  const plsKnown = isConnected && !plsBalance.isLoading && !plsBalance.isError
  const buffer = plsBuffer.data ?? 1_000n * 10n ** 18n
  const wantsUnwrap = asset.key === 'ETH' && unwrapEth
  const outSymbol = receiveSymbol(asset, wantsUnwrap)

  const check = validateReverseAmount({
    asset,
    typed,
    balance: balanceKnown ? balance.value : null,
    plsBalance: plsKnown ? plsBalance.value : null,
    plsBuffer: buffer,
    limits: limits.data ?? null
  })
  const fee = useReverseFee(asset, check.raw)
  const feeAmount = check.raw != null && check.raw > 0n ? (fee.data ?? null) : null
  const received = check.raw != null && feeAmount != null ? check.raw - feeAmount : null
  const feeProbe = check.raw != null && check.raw > 0n ? check.raw : 10n ** BigInt(asset.decimals)

  const recipient = customOn ? resolveRecipient(customRecipient, address) : resolveRecipient('', address)

  const usdOf = (raw: bigint | null) => {
    if (raw == null || raw <= 0n) return null
    if (usdPrice == null) return prices.isLoading ? '…' : '—'
    return `~${formatUsd(Number(formatUnits(raw, asset.decimals)) * usdPrice)}`
  }

  let actionLabel = `Send ${asset.pulseSymbol} to Ethereum`
  let disabled = busy
  if (!isConnected) {
    actionLabel = 'Connect wallet (top right)'
    disabled = true
  } else if (!onPulse) {
    actionLabel = switching ? 'Switching…' : 'Switch wallet to PulseChain'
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
    if (!onPulse) {
      await ensureChain(BRIDGE_DEST_CHAIN_ID)
      return
    }
    if (!plsClient || check.raw == null || check.error || !recipient.ok || received == null) return
    const amount = check.raw
    const to = recipient.address
    setBusy(true)
    try {
      const call = buildReverseSendCall(asset, amount, to, { unwrapEth: wantsUnwrap })
      setStatus('Simulating the bridge transaction on PulseChain…')
      const sim = await simulateWrite(plsClient, {
        account: address,
        address: call.address,
        abi: call.abi,
        functionName: call.functionName,
        args: call.args
      })
      if (!sim.ok) throw new Error(`Bridge transaction would revert: ${sim.reason}`)
      setStatus('Confirm the bridge transaction in your wallet…')
      const hash = await writeContractAsync({
        address: call.address,
        abi: call.abi,
        functionName: call.functionName,
        args: call.args,
        chainId: BRIDGE_DEST_CHAIN_ID
      })
      const entry: ReverseBridge = {
        direction: 'pls-to-eth',
        pulseTxHash: hash,
        asset: asset.key,
        amount: amount.toString(),
        expected: received.toString(),
        sender: address,
        recipient: to,
        unwrapEth: wantsUnwrap,
        submittedAt: Date.now(),
        status: 'sent'
      }
      saveBridge(entry)
      setTxHash(hash)
      setTyped('')
      setStatus('Sent on PulseChain. Come back to “Your bridges” to claim on Ethereum once validators sign.')
      void plsClient
        .waitForTransactionReceipt({
          hash,
          onReplaced: (replacement) => {
            if (replacement.reason === 'cancelled') {
              patchBridge(hash, { status: 'failed', error: 'Cancelled in your wallet. Nothing was bridged.' })
            } else {
              replaceBridgeHash(hash, replacement.transaction.hash)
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

  const receiveListed = asset.key === 'ETH' ? (wantsUnwrap ? ethListed(asset) : ethWethListed(asset)) : ethListed(asset)
  const confirmations = amb.data?.confirmations ?? HOME_REQUIRED_CONFIRMATIONS_FALLBACK
  const signatures = amb.data?.signatures ?? REQUIRED_SIGNATURES_FALLBACK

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
            {item.pulseSymbol}
          </button>
        ))}
      </div>

      <div className="bridge-field">
        <div className="bridge-field-top">
          <span>From PulseChain</span>
          <span>
            {isConnected ? (
              balance.isLoading ? (
                'Balance …'
              ) : balance.isError ? (
                'Balance unavailable'
              ) : (
                <>
                  Balance {formatTokenAmount(balance.value, asset.decimals)} {asset.pulseSymbol}
                  {usdOf(balance.value) ? <span className="bridge-dim"> · {usdOf(balance.value)}</span> : null}
                  {balance.value > 0n ? (
                    <button type="button" onClick={() => setTyped(formatUnits(balance.value, asset.decimals))}>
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
            {asset.pulseSymbol}
          </span>
          <input
            inputMode="decimal"
            placeholder="0.0"
            aria-label={`Amount of ${asset.pulseSymbol} to send to Ethereum`}
            value={typed}
            onChange={(event) => setTyped(event.target.value.replace(/[^0-9.]/g, ''))}
          />
        </div>
        {check.raw != null && check.raw > 0n ? <p className="bridge-fiat">{usdOf(check.raw)}</p> : null}
      </div>
      {check.error ? <p className="bridge-error">{check.error}</p> : null}
      <p className="bridge-hint">
        Only the bridged {asset.pulseName} (
        <a href={explorerAddressUrl(BRIDGE_DEST_CHAIN_ID, asset.pulseAddress)} target="_blank" rel="noreferrer">
          {shortenAddress(asset.pulseAddress)}
        </a>
        ) can go back — not the PulseChain fork copy that shares the Ethereum address.
      </p>

      {asset.key === 'ETH' ? (
        <label className="bridge-toggle">
          <input type="checkbox" checked={unwrapEth} onChange={(event) => setUnwrapEth(event.target.checked)} />
          Receive native ETH (the bridge’s WETH helper unwraps it)
        </label>
      ) : null}

      <div className="bridge-receive">
        <div>
          <span className="bridge-dim">You receive on Ethereum (after you claim)</span>
          <strong>
            <TokenLogo token={receiveListed} size={22} />
            {received != null ? formatTokenAmount(received, asset.decimals) : '0'} {outSymbol}
          </strong>
        </div>
        <p>
          {asset.key === 'ETH'
            ? wantsUnwrap
              ? 'WETH is released on Ethereum to the bridge’s WETH helper, which unwraps it and sends ETH to the recipient in the same claim.'
              : 'Arrives as WETH on Ethereum.'
            : `The original Ethereum ${asset.symbol}, released from the bridge.`}{' '}
          Arrival needs a claim transaction on Ethereum once validators have signed.
        </p>
      </div>

      <div className="bridge-recipient">
        <label className="bridge-toggle">
          <input type="checkbox" checked={customOn} onChange={(event) => setCustomOn(event.target.checked)} />
          Send to a different Ethereum address
        </label>
        {customOn ? (
          <>
            <input
              className="bridge-address"
              placeholder="0x… recipient on Ethereum"
              spellCheck={false}
              autoComplete="off"
              value={customRecipient}
              onChange={(event) => setCustomRecipient(event.target.value.trim())}
              aria-invalid={!recipient.ok}
            />
            {!recipient.ok && customRecipient ? <p className="bridge-error">{recipient.reason}</p> : null}
            {recipient.ok && recipient.custom ? (
              <p className="bridge-hint">
                Only use an address you control on Ethereum. Whoever claims pays the Ethereum gas; the tokens always go
                to this recipient.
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
          <dt>Bridge fee (taken by the bridge on PulseChain)</dt>
          <dd>
            {fee.isLoading
              ? '…'
              : fee.isError
                ? 'Unavailable'
                : fee.data === 0n
                  ? 'None right now'
                  : check.raw
                    ? `${formatTokenAmount(fee.data ?? 0n, asset.decimals)} ${asset.pulseSymbol} (${feePercent(fee.data ?? 0n, feeProbe)})`
                    : feePercent(fee.data ?? 0n, feeProbe)}
          </dd>
        </div>
        <div>
          <dt>BagSwap fee</dt>
          <dd>None</dd>
        </div>
        <div>
          <dt>Minimum per transfer</dt>
          <dd>
            {limits.data
              ? `${formatTokenAmount(limits.data.minPerTx, asset.decimals)} ${asset.pulseSymbol}`
              : limits.isError
                ? 'Unavailable'
                : '…'}
          </dd>
        </div>
        <div>
          <dt>Maximum per transfer</dt>
          <dd>{limits.data ? limitText(limits.data.maxPerTx, asset, asset.pulseSymbol) : limits.isError ? 'Unavailable' : '…'}</dd>
        </div>
        <div>
          <dt>Left in today’s bridge limit</dt>
          <dd>
            {limits.data ? limitText(limits.data.remainingToday, asset, asset.pulseSymbol) : limits.isError ? 'Unavailable' : '…'}
          </dd>
        </div>
        <div>
          <dt>Until you can claim</dt>
          <dd>
            ~{REVERSE_SIGNATURE_ETA_MINUTES.low}–{REVERSE_SIGNATURE_ETA_MINUTES.high} min ({confirmations} PulseChain
            confirmations, then {signatures} validator signatures)
          </dd>
        </div>
        <div>
          <dt>Gas</dt>
          <dd>
            PulseChain send (PLS) + Ethereum claim
            {claimGas.data ? ` (~${formatTokenAmount(claimGas.data, 18, 5)} ETH now)` : ''}
          </dd>
        </div>
      </dl>

      <p className="bridge-warn" role="note">
        <strong>Step 2 costs Ethereum gas.</strong> After the validators sign you must submit a claim on Ethereum from a
        wallet holding ETH. There is no deadline — this page keeps the transfer so you can claim later.
      </p>

      <button type="button" className="bridge-go" disabled={disabled} onClick={() => void onSubmit()}>
        {actionLabel}
      </button>
      {switchError ? <p className="bridge-error">{switchError}</p> : null}
      <TxStatus hash={txHash} chainId={BRIDGE_DEST_CHAIN_ID} message={status} error={error} />
      <p className="bridge-fine">
        Fee and limits are read live from the bridge contracts (fee manager on PulseChain, limits on both mediators).
        Contracts:{' '}
        <a href={explorerAddressUrl(BRIDGE_DEST_CHAIN_ID, PULSECHAIN_BRIDGE.homeMediator)} target="_blank" rel="noreferrer">
          PulseChain mediator
        </a>
        {' · '}
        <a href={explorerAddressUrl(BRIDGE_DEST_CHAIN_ID, PULSECHAIN_BRIDGE.homeAmb)} target="_blank" rel="noreferrer">
          PulseChain message bridge
        </a>
        {' · '}
        <a href={explorerAddressUrl(BRIDGE_SOURCE_CHAIN_ID, PULSECHAIN_BRIDGE.foreignAmb)} target="_blank" rel="noreferrer">
          Ethereum message bridge (claims)
        </a>
        {wantsUnwrap ? (
          <>
            {' · '}
            <a href={explorerAddressUrl(BRIDGE_SOURCE_CHAIN_ID, PULSECHAIN_BRIDGE.wethRouter)} target="_blank" rel="noreferrer">
              WETH helper
            </a>
          </>
        ) : null}
      </p>
    </>
  )
}

// =================================================================== tracker

export function ReverseBridgeItem({
  item,
  pulseBlock,
  now,
  claimState,
  onClaim
}: {
  item: ReverseBridge
  pulseBlock: bigint | null
  now: number
  claimState?: ClaimUiState
  onClaim: () => void
}) {
  const amb = useHomeAmbParams()
  const claimGas = useClaimGasCost()
  const asset = bridgeAsset(item.asset)
  if (!asset) return null
  const amount = BigInt(item.amount)
  const expected = BigInt(item.expected)
  const outSymbol = receiveSymbol(asset, item.unwrapEth)
  const order = { sent: 0, signing: 1, ready: 2, claiming: 2, claimed: 3, failed: -1 } as const
  const step = order[item.status]
  const needConfs = amb.data?.confirmations ?? HOME_REQUIRED_CONFIRMATIONS_FALLBACK
  const required = item.requiredSignatures ?? amb.data?.signatures ?? REQUIRED_SIGNATURES_FALLBACK
  const confs = pulseBlock != null && item.pulseBlock ? Number(pulseBlock - BigInt(item.pulseBlock) + 1n) : null
  const minutes = elapsedMinutes(item.submittedAt, item.claimedAt ?? item.readyAt ?? now)
  const busy = claimState?.busy ?? false

  return (
    <li className={`bridge-item reverse ${item.status}`}>
      <div className="bridge-item-head">
        <strong>
          {formatTokenAmount(amount, asset.decimals)} {asset.pulseSymbol} → {outSymbol}
        </strong>
        <span className="bridge-dim">
          PulseChain → Ethereum · to {shortenAddress(item.recipient)}
          {item.recovered ? ' · recovered' : ''}
        </span>
      </div>
      <ol className="bridge-steps">
        <li className={step >= 0 ? 'done' : ''}>
          <span className="dot" aria-hidden="true" />
          <div>
            Sent on PulseChain{' '}
            <a href={explorerTxUrl(BRIDGE_DEST_CHAIN_ID, item.pulseTxHash)} target="_blank" rel="noreferrer">
              PulseScan
            </a>
            {item.status === 'sent' ? <p className="bridge-dim">Waiting for the transaction to be mined…</p> : null}
            {item.status === 'sent' && elapsedMinutes(item.submittedAt, now) >= 120 ? (
              <p className="bridge-dim">Still unmined after 2 hours? If your wallet shows it dropped, dismiss this entry.</p>
            ) : null}
          </div>
        </li>
        <li className={step >= 1 ? (step > 1 ? 'done' : 'active') : ''}>
          <span className="dot" aria-hidden="true" />
          <div>
            Waiting for validator signatures
            {item.status === 'signing' ? (
              <p className="bridge-dim">
                {confs != null && confs < needConfs
                  ? `${Math.max(confs, 0)}/${needConfs} PulseChain confirmations · `
                  : `${item.signatures ?? 0}/${required} validator signatures · `}
                {minutes} min elapsed · usually {REVERSE_SIGNATURE_ETA_MINUTES.low}–{REVERSE_SIGNATURE_ETA_MINUTES.high} min.
              </p>
            ) : null}
            {item.status === 'signing' && minutes >= 60 ? (
              <p className="bridge-dim">
                Taking longer than usual — the validators sometimes lag. Nothing is lost; this page keeps checking and
                the claim stays available.
              </p>
            ) : null}
          </div>
        </li>
        <li className={step >= 2 ? (step > 2 ? 'done' : 'active') : ''}>
          <span className="dot" aria-hidden="true" />
          <div>
            Ready to claim on Ethereum
            {item.status === 'ready' ? (
              <p className="bridge-dim">
                {required}/{required} signatures collected. Claim to receive {formatTokenAmount(expected, asset.decimals)}{' '}
                {outSymbol}. No deadline.
              </p>
            ) : null}
            {item.status === 'claiming' ? (
              <p className="bridge-dim">
                Claim submitted{' '}
                {item.claimTxHash ? (
                  <a href={explorerTxUrl(BRIDGE_SOURCE_CHAIN_ID, item.claimTxHash)} target="_blank" rel="noreferrer">
                    Etherscan
                  </a>
                ) : null}{' '}
                — waiting for Ethereum to confirm…
              </p>
            ) : null}
          </div>
        </li>
        <li className={step >= 3 ? 'done' : ''}>
          <span className="dot" aria-hidden="true" />
          <div>
            Claimed on Ethereum{' '}
            {item.status === 'claimed' ? (
              <a
                href={
                  item.claimTxHash
                    ? explorerTxUrl(BRIDGE_SOURCE_CHAIN_ID, item.claimTxHash)
                    : explorerAddressUrl(BRIDGE_SOURCE_CHAIN_ID, item.recipient)
                }
                target="_blank"
                rel="noreferrer"
              >
                Etherscan
              </a>
            ) : null}
            {item.status === 'claimed' ? (
              <p className="bridge-dim">
                {formatTokenAmount(expected, asset.decimals)} {outSymbol} delivered to {shortenAddress(item.recipient)}.
              </p>
            ) : null}
          </div>
        </li>
      </ol>
      {item.status === 'ready' ? (
        <p className="bridge-warn">
          Claiming is an Ethereum transaction — you pay gas in ETH
          {claimGas.data ? ` (about ${formatTokenAmount(claimGas.data, 18, 5)} ETH at current gas)` : ''}. Anyone can
          claim; the tokens always go to {shortenAddress(item.recipient)}.
        </p>
      ) : null}
      {item.error && item.status !== 'claimed' ? (
        <p className="bridge-error">
          {item.error}{' '}
          {item.status === 'failed' ? (
            <a href={OFFICIAL_BRIDGE_URL} target="_blank" rel="noreferrer">
              Official bridge
            </a>
          ) : null}
        </p>
      ) : null}
      {claimState?.message || claimState?.error || claimState?.hash ? (
        <TxStatus hash={claimState.hash} chainId={BRIDGE_SOURCE_CHAIN_ID} message={claimState.message} error={claimState.error} />
      ) : null}
      <div className="bridge-item-actions">
        {item.status === 'ready' ? (
          <button type="button" className="primary claim" disabled={busy} onClick={onClaim}>
            {busy ? 'Check wallet…' : 'Claim on Ethereum'}
          </button>
        ) : null}
        {item.status === 'claimed' ||
        item.status === 'failed' ||
        (item.status === 'sent' && elapsedMinutes(item.submittedAt, now) >= 120) ? (
          <button type="button" onClick={() => removeBridge(item.pulseTxHash)}>
            Dismiss
          </button>
        ) : null}
      </div>
    </li>
  )
}

// ================================================================== recovery

export function RecoverReversePanel({ defaultOpen }: { defaultOpen: boolean }) {
  const [input, setInput] = useState('')
  const { recover, busy, error, message } = useReverseRecovery()
  const hash = parsePulseTxInput(input)
  return (
    <details className="bridge-recover" open={defaultOpen || undefined}>
      <summary>Resume a PulseChain → Ethereum claim</summary>
      <p className="bridge-dim">
        Lost this browser’s history or bridged on another device? Paste the PulseChain transaction hash (or PulseScan
        link) of the send and BagSwap rebuilds the claim from the chain.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (hash) void recover(hash)
        }}
      >
        <input
          className="bridge-address"
          placeholder="0x… PulseChain tx hash"
          spellCheck={false}
          autoComplete="off"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          aria-invalid={Boolean(input.trim()) && !hash}
        />
        <button type="submit" disabled={!hash || busy}>
          {busy ? 'Looking…' : 'Find transfer'}
        </button>
      </form>
      {input.trim() && !hash ? <p className="bridge-error">That does not look like a 0x… transaction hash.</p> : null}
      {error ? <p className="bridge-error">{error}</p> : null}
      {message && !error ? <p className="bridge-hint">{message}</p> : null}
    </details>
  )
}
