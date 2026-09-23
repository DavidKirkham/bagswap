import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BagIcon } from '@/components/BagMark'
import { SiteFooter } from '@/components/SiteFooter'
import { TokenLogo } from '@/components/TokenLogo'
import { getFeeConfig, feePercentLabel, feePolicyLabel, YBAC_BURN_ADDRESS } from '@/config/fees'
import { pulseAtomicFeeEnabled } from '@/config/feeRouter'
import { NETWORKS, SWAP_BACKEND_COUNTS } from '@/config/networks'
import { SITE, truncAddress } from '@/config/site'
import { NATIVE_LISTED, YBAC_PULSEX_V2_PAIR } from '@/config/tokens'
import { formatUsd, formatUsdPrice } from '@/lib/format'
import { SWAP_PLS_YBAC_PATH, curatedYbac } from '@/lib/swapLink'

type ReleaseAsset = { name: string; browser_download_url: string }
type ReleaseInfo = { tag: string; htmlUrl: string; setup?: string; portable?: string }

type DexPair = {
  chainId?: string
  pairAddress?: string
  baseToken?: { address?: string }
  quoteToken?: { address?: string }
  priceUsd?: string
  priceNative?: string
  liquidity?: { usd?: number }
}

function ybacUsdPrice(pair: DexPair, ybac: string): number | null {
  const base = pair.baseToken?.address?.toLowerCase()
  const quote = pair.quoteToken?.address?.toLowerCase()
  const usd = Number(pair.priceUsd)
  if (base === ybac && Number.isFinite(usd) && usd > 0) return usd
  const native = Number(pair.priceNative)
  if (quote === ybac && Number.isFinite(usd) && usd > 0 && Number.isFinite(native) && native > 0) return usd / native
  return null
}

const FALLBACK: ReleaseInfo = {
  tag: SITE.releaseTag,
  htmlUrl: SITE.releases,
  setup: SITE.setupExe,
  portable: SITE.portableExe
}

export function LandingPage() {
  const fee = getFeeConfig()
  const atomicFee = Boolean(fee.enabled && fee.recipient) && pulseAtomicFeeEnabled(369)
  const [release, setRelease] = useState<ReleaseInfo>(FALLBACK)
  const ybac = curatedYbac()
  const [ybacSpot, setYbacSpot] = useState<{ priceUsd: number | null; liquidityUsd: number | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('https://api.github.com/repos/DavidKirkham/bagswap/releases/latest')
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((json: { tag_name?: string; html_url?: string; assets?: ReleaseAsset[] }) => {
        if (cancelled) return
        const assets = json.assets ?? []
        const setup = assets.find((a) => /setup.*\.exe$/i.test(a.name))?.browser_download_url
        const portable = assets.find((a) => /portable.*\.exe$/i.test(a.name))?.browser_download_url
        setRelease({
          tag: json.tag_name || FALLBACK.tag,
          htmlUrl: json.html_url || FALLBACK.htmlUrl,
          setup: setup || FALLBACK.setup,
          portable: portable || FALLBACK.portable
        })
      })
      .catch(() => {
        if (!cancelled) setRelease(FALLBACK)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch(`https://api.dexscreener.com/latest/dex/tokens/${SITE.ybac}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((json: { pairs?: DexPair[] }) => {
        if (cancelled) return
        const wanted = SITE.ybac.toLowerCase()
        const featured = YBAC_PULSEX_V2_PAIR.toLowerCase()
        const pairs = (json.pairs ?? []).filter((pair) => {
          if (pair.chainId !== 'pulsechain') return false
          const base = pair.baseToken?.address?.toLowerCase()
          const quote = pair.quoteToken?.address?.toLowerCase()
          return base === wanted || quote === wanted
        })
        const best =
          pairs.find((pair) => pair.pairAddress?.toLowerCase() === featured) ??
          pairs.slice().sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0]
        const price = best ? ybacUsdPrice(best, wanted) : null
        setYbacSpot({
          priceUsd: price,
          liquidityUsd: best?.liquidity?.usd && best.liquidity.usd > 0 ? best.liquidity.usd : null
        })
      })
      .catch(() => {
        if (!cancelled) setYbacSpot({ priceUsd: null, liquidityUsd: null })
      })
    return () => {
      cancelled = true
    }
  }, [])

  const featured = useMemo(() => {
    const pulse = NETWORKS.find((net) => net.id === 369)
    const rest = NETWORKS.filter((net) => net.featured && net.id !== 369).sort((a, b) => a.name.localeCompare(b.name))
    return pulse ? [pulse, ...rest] : rest
  }, [])

  const feeLabel = fee.enabled && fee.recipient ? feePercentLabel(fee.bps) : feePercentLabel(SITE.feeBps)
  const feeAddr = fee.recipient ?? SITE.feeRecipient

  return (
    <div className="app-shell">
    <div className="landing">
      <header className="landing-nav">
        <a href="#top" className="brand">
          <BagIcon />
          <span>
            <strong>BagSwap</strong>
            <em>bagswap.me</em>
          </span>
        </a>
        <nav>
          <a href="#features">Features</a>
          <a href="#ybac">YBAC</a>
          <a href="#chains">Chains</a>
          <a href="#download">Download</a>
          <a href="#fees">Fees</a>
        </nav>
        <Link className="cta" to="/swap">
          Launch App
        </Link>
      </header>

      <section className="hero" id="top">
        <p className="eyebrow">Multi-chain DEX · PulseChain first-class</p>
        <h1>Swap in any browser. One hundred EVM networks. PulseChain at the core.</h1>
        <p className="lede">
          BagSwap is an independent multi-chain DEX: market swaps, PulseChain limit orders, WalletConnect
          plus injected wallets, and an honest security posture. It is not affiliated with PulseX.
        </p>
        <div className="hero-actions">
          <Link className="cta big" to={SWAP_PLS_YBAC_PATH}>
            Trade PLS → YBAC
          </Link>
          <Link className="ghost" to="/swap">
            Launch App
          </Link>
          <a className="ghost" href="#download">
            Windows desktop
          </a>
        </div>
        <ul className="stats">
          <li>
            <strong>{SWAP_BACKEND_COUNTS.total}</strong>
            <span>EVM chains in the registry</span>
          </li>
          <li>
            <strong>{SWAP_BACKEND_COUNTS.lifi + SWAP_BACKEND_COUNTS.pulsex}</strong>
            <span>with a live swap backend</span>
          </li>
          <li>
            <strong>30 bps</strong>
            <span>protocol fee on market swaps</span>
          </li>
        </ul>
      </section>

      <section className="spotlight" id="ybac">
        <div className="spotlight-card">
          <p className="eyebrow">Featured PulseChain pair</p>
          <div className="pair">
            <div className="logos" aria-hidden="true">
              <TokenLogo token={NATIVE_LISTED} size={48} />
              <TokenLogo token={ybac} size={48} />
            </div>
            <div>
              <h2>PLS / YBAC</h2>
              <p className="pair-meta">PulseChain · PulseX V2 PLS/YBAC · native PLS in, YBAC out</p>
            </div>
          </div>
          <p className="blurb">
            YBAC is BagSwap’s buy-and-burn token. Of the <strong>0.30%</strong> protocol fee on market swaps,{' '}
            <strong>50% buys YBAC and burns it</strong> (sent to {truncAddress(YBAC_BURN_ADDRESS)}), and{' '}
            <strong>50% goes to treasury</strong> ({truncAddress(feeAddr)}). Burns are on-chain — never a UI-only
            counter.
          </p>
          <dl className="spot-stats">
            <div>
              <dt>Price</dt>
              <dd>{ybacSpot ? formatUsdPrice(ybacSpot.priceUsd) : '…'}</dd>
            </div>
            <div>
              <dt>Liquidity</dt>
              <dd>
                {ybacSpot == null ? '…' : ybacSpot.liquidityUsd != null ? formatUsd(ybacSpot.liquidityUsd) : '—'}
              </dd>
            </div>
            <div>
              <dt>Contract</dt>
              <dd>
                <a href={`https://scan.pulsechain.com/token/${SITE.ybac}`} target="_blank" rel="noopener noreferrer">
                  {truncAddress(SITE.ybac)}
                </a>
              </dd>
            </div>
          </dl>
          {ybacSpot && ybacSpot.priceUsd == null ? (
            <p className="fine">No DexScreener price for this PLS/YBAC pool yet. The trade CTA still opens PLS → YBAC on PulseChain.</p>
          ) : null}
          <div className="hero-actions">
            <Link className="cta big" to={SWAP_PLS_YBAC_PATH}>
              Trade PLS → YBAC
            </Link>
            <a className="ghost" href="#fees">
              Fee policy
            </a>
          </div>
        </div>
      </section>

      <section className="features" id="features">
        <h2>What you can do</h2>
        <div className="grid">
          <article>
            <h3>Market swaps</h3>
            <p>
              PulseX V2, PulseX V1, 9inch V2, and SparkSwap V2 on PulseChain — best output wins (multi-hop within a venue). Same-chain aggregator quotes on {SWAP_BACKEND_COUNTS.lifi} other EVMs. No invented router addresses.
            </p>
          </article>
          <article>
            <h3>Limit orders</h3>
            <p>
              Real Switch limit orders on PulseChain — sign EIP-712, list open orders, cancel on-chain. Other networks
              show a clear unsupported state instead of a fake button.
            </p>
          </article>
          <article>
            <h3>Pools &amp; explore</h3>
            <p>
              Add PulseX V2 liquidity on PulseChain. Browse per-chain token lists, charts where DexScreener knows the
              network, and a simple portfolio of balances plus local activity.
            </p>
          </article>
          <article>
            <h3>Any modern browser</h3>
            <p>
              Injected EIP-1193 wallets and WalletConnect. Searchable chain switcher with favorites and add-to-wallet
              (RPC, explorer, native currency).
            </p>
          </article>
          <article>
            <h3>Hardened, not magical</h3>
            <p>
              Slippage and deadline always. Exact allowances by default. Simulate before send. High price impact needs a
              typed CONFIRM. Nothing is unhackable — read SECURITY.md.
            </p>
          </article>
          <article>
            <h3>Windows desktop</h3>
            <p>
              Optional Electron app with the same interface, sandboxed renderer, and <code>bagswap://</code> deep links.
              Installer and portable builds on GitHub Releases.
            </p>
          </article>
        </div>
      </section>

      <section className="chains" id="chains">
        <h2>PulseChain first. Multi-chain by design.</h2>
        <p>
          Chain {featured[0]?.id ?? 369} stays first-class: PulseX V2 routing and Switch limits. The rest of the registry
          is EVM-only (no Solana or Bitcoin). Unverified networks can be added to your wallet without a broken swap
          backend.
        </p>
        <ul className="pills">
          {featured.map((net) => (
            <li key={net.id} className={net.id === 369 ? 'pulse' : ''}>
              <strong>{net.name}</strong>
              <span>{net.id}</span>
            </li>
          ))}
        </ul>
        <p className="fine">
          {SWAP_BACKEND_COUNTS.none} networks are switch-only until a verified router or aggregator path exists. Full
          list in the app chain picker and <code>CHAINS.md</code>.
        </p>
      </section>

      <section className="download" id="download">
        <div className="panel">
          <h2>Download for Windows</h2>
          <p>
            Latest public build <strong>{release.tag}</strong> (or newer when a release is published). Prefer the site
            for everyday trading; the desktop app is the same interface in a window.
          </p>
          <div className="hero-actions">
            {release.setup ? (
              <a className="cta" href={release.setup}>
                Installer .exe
              </a>
            ) : null}
            {release.portable ? (
              <a className="ghost dark" href={release.portable}>
                Portable .exe
              </a>
            ) : null}
            <a className="ghost dark" href={release.htmlUrl} target="_blank" rel="noopener noreferrer">
              All releases
            </a>
          </div>
        </div>
      </section>

      <section className="fees" id="fees">
        <h2>Fees, in the open</h2>
        <p>
          Production market swaps take a <strong>{feeLabel}</strong> protocol fee from <em>input</em>, then swap the
          remainder. Split: <strong>50% buy &amp; burn YBAC</strong>, <strong>50% treasury</strong> (
          {truncAddress(feeAddr)}). If the fee token is already YBAC, half is transferred to the dead address
          ({truncAddress(YBAC_BURN_ADDRESS)}); if there is no YBAC route, that half goes to treasury so the swap is
          not bricked. Limit orders use Switch’s partner split instead of a second skim. Wrap/unwrap is not charged. Fee-on-transfer / tax tokens are not supported and are blocked before you sign.
        </p>
        <p className="fine">
          {feePolicyLabel(fee.enabled && fee.recipient ? fee.bps : SITE.feeBps)}.{' '}
          {atomicFee
            ? 'On PulseChain the fee is included in the swap transaction. Aggregator (LI.FI) networks waive the BagSwap fee so it cannot stick if the swap fails.'
            : 'BagSwap fee is only charged when the PulseChain fee router is configured for an atomic swap. Aggregator and legacy paths waive the separate fee-before-swap.'}
        </p>
      </section>

      <SiteFooter />
    </div>
    </div>
  )
}
