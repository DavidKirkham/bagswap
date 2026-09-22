import { explorerTxUrl } from '@/lib/currency'

export function TxStatus({
  hash,
  message,
  error
}: {
  hash?: `0x${string}` | null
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
          <a href={explorerTxUrl(hash)} target="_blank" rel="noreferrer">
            View on PulseScan
          </a>
        </>
      ) : null}
      <style>{`
        .tx-status { color: var(--kraft-ink); font-size: 13px; word-break: break-word; }
        .tx-status.err { color: var(--danger); }
      `}</style>
    </p>
  )
}
