import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { explorerTokenUrl } from '@/config/networks'
import { copyText } from '@/lib/clipboard'
import { copyableTokenAddress, shortAddress } from '@/lib/tokenAddress'

const COPIED_MS = 1500

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ExternalIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">
      <path d="M14 4h6v6M20 4l-9 9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

/**
 * Short contract address with a copy button and an explorer link.
 * Renders nothing for native coins. Clicks never bubble to the row.
 */
export function TokenAddress({
  chainId,
  token
}: {
  chainId: number
  token: { address: string; isNative?: boolean; symbol?: string }
}) {
  const address = copyableTokenAddress(token)
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timer.current != null) window.clearTimeout(timer.current)
    },
    []
  )

  if (!address) return null

  async function onCopy(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.stopPropagation()
    const ok = await copyText(address!)
    setState(ok ? 'copied' : 'failed')
    if (timer.current != null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), COPIED_MS)
  }

  const label = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : shortAddress(address)

  return (
    <span className="token-address" onClick={(event) => event.stopPropagation()}>
      <span className={`token-address-text ${state}`} title={address} role="status" aria-live="polite">
        {label}
      </span>
      <button
        type="button"
        className={`token-address-btn ${state === 'copied' ? 'is-copied' : ''}`}
        aria-label="Copy token address"
        title={state === 'copied' ? 'Copied' : `Copy ${address}`}
        onClick={(event) => void onCopy(event)}
      >
        {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
      </button>
      <a
        className="token-address-btn"
        href={explorerTokenUrl(chainId, address)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`View ${token.symbol ?? 'token'} on the block explorer`}
        title="View on explorer"
        onClick={(event) => event.stopPropagation()}
      >
        <ExternalIcon />
      </a>
    </span>
  )
}
