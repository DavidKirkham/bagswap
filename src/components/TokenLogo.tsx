import { useState } from 'react'
import type { ListedToken } from '@/config/tokens'

export function TokenLogo({ token, size = 28 }: { token?: ListedToken; size?: number }) {
  const [failed, setFailed] = useState(false)
  if (!token) {
    return <span className="token-logo fallback" style={{ width: size, height: size }} />
  }
  if (!token.logoURI || failed) {
    return (
      <span className="token-logo fallback" style={{ width: size, height: size }}>
        {(token.symbol ?? '?').slice(0, 2)}
      </span>
    )
  }
  return (
    <>
      <img
        className="token-logo"
        src={token.logoURI}
        alt=""
        width={size}
        height={size}
        onError={() => setFailed(true)}
      />
      <style>{`
        .token-logo {
          border-radius: 50%;
          object-fit: cover;
          background: var(--surface-3);
          flex: 0 0 auto;
        }
        .token-logo.fallback {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 10px;
          font-weight: 700;
          color: var(--accent);
        }
      `}</style>
    </>
  )
}
