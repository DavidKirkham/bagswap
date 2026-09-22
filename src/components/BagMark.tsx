export function BagIcon({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#F5A524" />
      <path d="M18 24h28l-2.4 26.2A4 4 0 0 1 39.64 54H24.36a4 4 0 0 1-3.96-3.8L18 24Z" fill="#0F0B08" />
      <path d="M24 24c0-6 3.6-10 8-10s8 4 8 10" fill="none" stroke="#0F0B08" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M27 34h10" stroke="#F5A524" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}

export function BagWordmark() {
  return (
    <div className="wordmark">
      <BagIcon />
      <div>
        <strong>BagSwap</strong>
        <span>Multi-chain DEX</span>
      </div>
      <style>{`
        .wordmark {
          display: flex;
          align-items: center;
          gap: 12px;
          color: var(--text-cream);
          text-decoration: none;
        }
        .wordmark strong {
          display: block;
          font-family: var(--font-display);
          font-size: 26px;
          font-weight: 600;
          letter-spacing: -0.03em;
          line-height: 1;
        }
        .wordmark span {
          display: block;
          margin-top: 4px;
          color: var(--text-muted);
          font-size: 12px;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
      `}</style>
    </div>
  )
}
