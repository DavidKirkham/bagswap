import { explorerTxUrl } from '@/config/networks'

export function TxStatus({
  hash,
  chainId = 369,
  message,
  error
}: {
  hash?: `0x${string}` | null
  chainId?: number
  message?: string | null
  error?: string | null
}) {
  if (!hash && !message && !error) return null
  return (
    <p className={`tx-status ${error ? 'err' : ''}`}>
      {error ? error : message}
      {hash ? (
        <>
          {' '}
          <a href={explorerTxUrl(chainId, hash)} target="_blank" rel="noreferrer">
            View on explorer
          </a>
        </>
      ) : null}
      <style>{`
        .tx-status { color: var(--text-muted); font-size: 13px; word-break: break-word; }
        .tx-status.err { color: var(--danger); }
      `}</style>
    </p>
  )
}
