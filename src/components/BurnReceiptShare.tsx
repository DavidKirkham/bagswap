import { useState } from 'react'
import {
  formatYbac,
  pickReceiptOrigin,
  receiptFileName,
  receiptImagePath,
  receiptTweetUrl,
  receiptUrl,
  type BurnReceipt
} from '@/lib/burnReceipt'

function currentOrigin(): string {
  return pickReceiptOrigin(typeof window !== 'undefined' ? window.location : null)
}

/**
 * Share panel for a confirmed swap that burned YBAC: card preview, Post to X,
 * Download image, Copy link. Renders nothing for swaps without a burn.
 */
export function BurnReceiptShare({ tx, receipt, showPreview = true }: { tx: `0x${string}`; receipt: BurnReceipt; showPreview?: boolean }) {
  const [downloadState, setDownloadState] = useState<'idle' | 'working' | 'failed'>('idle')
  const [copyState, setCopyState] = useState<string | null>(null)
  const [imageFailed, setImageFailed] = useState(false)
  if (!receipt.burned) return null

  const origin = currentOrigin()
  const imageUrl = `${origin}${receiptImagePath(tx)}`
  const link = receiptUrl(tx, origin)
  const tweetUrl = receiptTweetUrl(tx, receipt, origin)
  const amount = formatYbac(receipt.ybacBurned)

  async function download() {
    setDownloadState('working')
    try {
      const res = await fetch(imageUrl)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = receiptFileName(tx)
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 1_000)
      setDownloadState('idle')
    } catch {
      setDownloadState('failed')
      window.open(imageUrl, '_blank', 'noopener,noreferrer')
      window.setTimeout(() => setDownloadState('idle'), 2_500)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopyState('Link copied')
    } catch {
      try {
        window.prompt('Copy this receipt link', link)
        setCopyState('Link ready')
      } catch {
        setCopyState('Could not copy')
      }
    }
    window.setTimeout(() => setCopyState(null), 2_000)
  }

  return (
    <div className="burn-share">
      <p className="burn-share-title">
        <span aria-hidden="true">🔥</span> {amount} YBAC burned with this swap
      </p>
      {showPreview && !imageFailed ? (
        <a href={link} target="_blank" rel="noopener noreferrer" className="burn-share-preview">
          <img
            src={imageUrl}
            alt={`${amount} YBAC burned swapping ${receipt.inSymbol} to ${receipt.outSymbol} on BagSwap`}
            width={1200}
            height={630}
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
        </a>
      ) : null}
      <div className="burn-share-actions">
        {tweetUrl ? (
          <a className="burn-share-btn primary" href={tweetUrl} target="_blank" rel="noopener noreferrer">
            Post to X
          </a>
        ) : null}
        <button type="button" className="burn-share-btn" onClick={() => void download()} disabled={downloadState === 'working'}>
          {downloadState === 'working' ? 'Preparing…' : downloadState === 'failed' ? 'Opened in new tab' : 'Download image'}
        </button>
        <button type="button" className="burn-share-btn" onClick={() => void copyLink()}>
          {copyState ?? 'Copy link'}
        </button>
      </div>
      <style>{`
        .burn-share {
          margin-top: 12px; padding: 14px; border-radius: 16px;
          background: var(--surface-2); border: 1px solid var(--line);
          display: grid; gap: 12px; min-width: 0;
        }
        .burn-share-title { margin: 0; font-weight: 650; color: var(--text); }
        .burn-share-preview { display: block; line-height: 0; }
        .burn-share-preview img { width: 100%; height: auto; border-radius: 12px; border: 1px solid var(--line); }
        .burn-share-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .burn-share-btn {
          display: inline-flex; align-items: center; justify-content: center;
          min-height: 40px; padding: 8px 14px; border-radius: 999px;
          border: 1px solid var(--line); background: var(--surface); color: var(--text);
          font-weight: 650; font-size: 14px; cursor: pointer; text-decoration: none;
        }
        .burn-share-btn.primary { background: var(--accent); color: var(--bg, #0B1220); border-color: transparent; }
        .burn-share-btn:disabled { opacity: 0.7; cursor: default; }
      `}</style>
    </div>
  )
}
