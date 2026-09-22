import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BagIcon } from '@/components/BagMark'
import { SiteFooter } from '@/components/SiteFooter'
import { NETWORKS, SWAP_BACKEND_COUNTS } from '@/config/networks'
import { SITE, truncAddress } from '@/config/site'
import { getFeeConfig, feePercentLabel } from '@/config/fees'

type ReleaseAsset = { name: string; browser_download_url: string }
type ReleaseInfo = { tag: string; htmlUrl: string; setup?: string; portable?: string }

const FALLBACK: ReleaseInfo = {
  tag: SITE.releaseTag,
  htmlUrl: SITE.releases,
  setup: SITE.setupExe,
  portable: SITE.portableExe
}

export function LandingPage() {
  const fee = getFeeConfig()
  const [release, setRelease] = useState<ReleaseInfo>(FALLBACK)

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
          <Link className="cta big" to="/swap">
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
          remainder. Recipient is baked at build time ({truncAddress(feeAddr)}) and cannot be changed in the UI. Limit
          orders use Switch’s partner split instead of a second skim. Wrap/unwrap is not charged.
        </p>
        <p className="fine">The fee transfer and the swap are sequential, not an atomic custom router.</p>
      </section>

      <SiteFooter />
    </div>
    </div>
  )
}
