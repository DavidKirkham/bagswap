import { SITE } from '@/config/site'

export function SiteFooter({ compact = false }: { compact?: boolean }) {
  return (
    <footer className={`site-foot ${compact ? 'compact' : ''}`}>
      <p>
        BagSwap is unaudited independent software — not affiliated with Uniswap Labs, PulseX, PulseChain, LI.FI, or
        Switch. Nothing is unhackable. Review every wallet prompt. Use at your own risk.
      </p>
      <p>
        <a href={SITE.github} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        {' · '}
        <a href={`${SITE.github}/blob/main/SECURITY.md`} target="_blank" rel="noopener noreferrer">
          Security
        </a>
        {' · '}
        <a href={SITE.origin}>{SITE.origin.replace('https://', '')}</a>
      </p>
      <style>{`
        .site-foot {
          width: min(1180px, calc(100% - 40px));
          margin: 0 auto 36px;
          color: var(--text-dim);
          font-size: 13px;
          line-height: 1.55;
        }
        .site-foot.compact { margin-bottom: 28px; }
        .site-foot p { margin: 0 0 8px; }
      `}</style>
    </footer>
  )
}
