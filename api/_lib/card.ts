/**
 * 1200×630 BagSwap cards rendered with @vercel/og (satori). Used by
 * api/receipt-image.ts and scripts/generate-og.ts (homepage og.png).
 *
 * No relative imports so the Vercel function and the Node script can both load it.
 * Elements are plain { type, props } objects (what JSX compiles to), so no JSX build
 * step is needed. Colours match public/og.svg and the site's navy / teal theme.
 */

export const CARD_WIDTH = 1200
export const CARD_HEIGHT = 630

const NAVY = '#0B1220'
const SURFACE = '#151C2C'
const LINE = '#2A3548'
const INK = '#F8FAFC'
const MUTED = '#94A3B8'
const DIM = '#64748B'
const TEAL = '#22D3EE'
const FLAME = '#F97316'
const FLAME_CORE = '#FBBF24'

export type CardData =
  | { kind: 'burn'; amount: string; inSymbol: string; outSymbol: string; txShort: string; date?: string }
  | { kind: 'swap'; inSymbol: string; outSymbol: string; txShort: string; date?: string }
  | { kind: 'missing'; txShort?: string }
  | { kind: 'home' }

export type CardAssets = {
  /** data: URL of the YBAC logo (optional). */
  ybacLogo?: string
}

type Style = Record<string, string | number>
type Child = CardElement | string | null | undefined | false
export type CardElement = { type: string; key?: null; props: Record<string, unknown> }

function h(type: string, props: Record<string, unknown> | null, ...children: Child[]): CardElement {
  const kids = children.filter((c) => c !== null && c !== undefined && c !== false)
  return {
    type,
    key: null,
    props: { ...(props ?? {}), children: kids.length === 0 ? undefined : kids.length === 1 ? kids[0] : kids }
  }
}

function div(style: Style, ...children: Child[]): CardElement {
  return h('div', { style: { display: 'flex', ...style } }, ...children)
}

/** The BagSwap bag mark from public/og.svg, cropped to its own box. */
function bagMark(size: number): CardElement {
  return h(
    'svg',
    { width: size, height: Math.round(size * 1.18), viewBox: '896 166 168 206', xmlns: 'http://www.w3.org/2000/svg' },
    h('circle', { cx: 980, cy: 250, r: 78, fill: TEAL }),
    h('path', { d: 'M918 220h124l-10 132a16 16 0 0 1-16 14H944a16 16 0 0 1-16-14Z', fill: NAVY }),
    h('path', {
      d: 'M948 220c0-28 14-46 32-46s32 18 32 46',
      fill: 'none',
      stroke: NAVY,
      'stroke-width': 10,
      'stroke-linecap': 'round'
    }),
    h('path', { d: 'M962 268h36', stroke: TEAL, 'stroke-width': 10, 'stroke-linecap': 'round' })
  )
}

function flame(size: number): CardElement {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 24 24', xmlns: 'http://www.w3.org/2000/svg' },
    h('path', {
      d: 'M12 1.5c.6 3.4 4.4 5.6 5.6 9.3 1.3 4-1.2 9.7-5.6 9.7s-7-4-5.9-8c.5-1.9 1.7-3.1 2.6-4 .1 2 .9 3.3 2.1 3.6-.6-3.9-.1-7.3 1.2-10.6Z',
      fill: FLAME
    }),
    h('path', {
      d: 'M12.2 11.2c1.4 1.6 2.9 3 2.6 5.2-.3 1.9-1.5 3.1-2.9 3.1s-2.8-1.2-2.8-3c0-1.5.9-2.4 1.7-3.2.1 1 .5 1.6 1.1 1.8-.2-1.4-.1-2.6.3-3.9Z',
      fill: FLAME_CORE
    })
  )
}

function check(size: number): CardElement {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 24 24', xmlns: 'http://www.w3.org/2000/svg' },
    h('circle', { cx: 12, cy: 12, r: 11, fill: TEAL }),
    h('path', {
      d: 'M7 12.5l3.2 3.2L17 9',
      fill: 'none',
      stroke: NAVY,
      'stroke-width': 2.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  )
}

function arrow(size: number, color: string): CardElement {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 24 24', xmlns: 'http://www.w3.org/2000/svg' },
    h('path', {
      d: 'M4 12h15M13 6l6 6-6 6',
      fill: 'none',
      stroke: color,
      'stroke-width': 2.4,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  )
}

/** "HEX → USDC" with a drawn arrow (no reliance on font arrow glyphs). */
function pair(inSymbol: string, outSymbol: string, fontSize: number, color: string, weight = 600): CardElement {
  return div(
    { alignItems: 'center', gap: Math.round(fontSize * 0.3), fontSize, fontWeight: weight, color },
    inSymbol,
    arrow(Math.round(fontSize * 0.95), color),
    outSymbol
  )
}

function header(): CardElement {
  return div(
    { justifyContent: 'space-between', alignItems: 'center', width: '100%' },
    div({ alignItems: 'center', gap: 18 }, bagMark(58), div({ fontSize: 42, fontWeight: 600, color: INK }, 'BagSwap')),
    div(
      {
        fontSize: 24,
        fontWeight: 600,
        color: TEAL,
        border: `2px solid ${LINE}`,
        borderRadius: 999,
        padding: '8px 22px'
      },
      'PulseChain'
    )
  )
}

function footer(left: string | null): CardElement {
  return div(
    { justifyContent: 'space-between', alignItems: 'center', width: '100%' },
    div({ fontSize: 24, color: DIM }, left ?? ''),
    div({ fontSize: 32, fontWeight: 600, color: TEAL }, 'bagswap.me')
  )
}

function frame(...children: Child[]): CardElement {
  return div(
    {
      width: '100%',
      height: '100%',
      background: NAVY,
      padding: 48,
      fontFamily: 'Poppins'
    },
    div(
      {
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: '100%',
        height: '100%',
        background: SURFACE,
        border: `2px solid ${LINE}`,
        borderRadius: 36,
        padding: '48px 60px'
      },
      ...children
    )
  )
}

function txLine(txShort?: string, date?: string): string | null {
  const parts = [txShort ? `Tx ${txShort}` : null, date ?? null].filter(Boolean)
  return parts.length ? parts.join('  ·  ') : null
}

function amountSize(amount: string): number {
  if (amount.length <= 7) return 140
  if (amount.length <= 10) return 112
  if (amount.length <= 13) return 92
  return 76
}

export function buildCard(data: CardData, assets: CardAssets = {}): CardElement {
  if (data.kind === 'home') {
    return frame(
      div({ height: 1 }),
      div(
        { justifyContent: 'space-between', alignItems: 'center', width: '100%' },
        div(
          { flexDirection: 'column', gap: 10 },
          div({ fontSize: 118, fontWeight: 700, color: INK, lineHeight: 1.05 }, 'BagSwap'),
          div({ fontSize: 42, fontWeight: 400, color: MUTED }, 'Multi-chain DEX · PulseChain first')
        ),
        bagMark(190)
      ),
      footer('Swap on PulseChain and 100+ EVM networks')
    )
  }

  if (data.kind === 'missing') {
    return frame(
      header(),
      div(
        { flexDirection: 'column', gap: 14 },
        div({ fontSize: 72, fontWeight: 700, color: INK }, 'Receipt not found'),
        div({ fontSize: 34, color: MUTED }, 'Swap on PulseChain at bagswap.me')
      ),
      footer(txLine(data.txShort))
    )
  }

  if (data.kind === 'swap') {
    return frame(
      header(),
      div(
        { flexDirection: 'column', gap: 18 },
        div(
          { alignItems: 'center', gap: 16, fontSize: 30, fontWeight: 600, color: TEAL, letterSpacing: 4 },
          check(40),
          'SWAP CONFIRMED'
        ),
        pair(data.inSymbol, data.outSymbol, 104, INK, 700),
        div({ fontSize: 36, color: MUTED }, 'Swapped on BagSwap')
      ),
      footer(txLine(data.txShort, data.date))
    )
  }

  const size = amountSize(data.amount)
  return frame(
    header(),
    div(
      { flexDirection: 'column', gap: 6 },
      div(
        { alignItems: 'center', gap: 14, fontSize: 30, fontWeight: 600, color: FLAME, letterSpacing: 4 },
        flame(44),
        'YBAC BURNED'
      ),
      div(
        { alignItems: 'center', gap: 26 },
        div({ fontSize: size, fontWeight: 700, color: INK, lineHeight: 1.1 }, data.amount),
        div(
          { alignItems: 'center', gap: 16 },
          assets.ybacLogo
            ? h('img', { src: assets.ybacLogo, width: 76, height: 76, style: { borderRadius: 999 } })
            : null,
          div({ fontSize: 64, fontWeight: 600, color: INK }, 'YBAC')
        )
      ),
      div(
        { alignItems: 'center', gap: 14, fontSize: 36, color: MUTED },
        pair(data.inSymbol, data.outSymbol, 36, MUTED, 400),
        div({}, '·  swapped on BagSwap')
      )
    ),
    footer(txLine(data.txShort, data.date))
  )
}

/** UTC calendar date, e.g. "Sep 23, 2026". */
export function cardDate(unixSeconds: bigint | number): string {
  const ms = Number(unixSeconds) * 1000
  const d = new Date(ms)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}
