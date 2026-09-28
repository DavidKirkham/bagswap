/**
 * Per-receipt link-preview tags for /receipt/:tx. X's crawler does not run JavaScript,
 * so the tags must be in the HTML the server returns.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export type PageMeta = {
  title: string
  description: string
  url: string
  image: string
}

function setTag(html: string, pattern: RegExp, tag: string): string {
  if (pattern.test(html)) return html.replace(pattern, tag)
  return html.replace(/<\/head>/i, `    ${tag}\n  </head>`)
}

function metaPattern(attr: 'name' | 'property', key: string): RegExp {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`<meta\\s[^>]*${attr}="${k}"[^>]*>`, 'i')
}

/** Replace (or add) title, description, canonical, Open Graph and Twitter tags. */
export function injectMeta(html: string, meta: PageMeta): string {
  const t = escapeHtml(meta.title)
  const d = escapeHtml(meta.description)
  const u = escapeHtml(meta.url)
  const i = escapeHtml(meta.image)
  let out = html
  out = setTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${t}</title>`)
  out = setTag(out, metaPattern('name', 'description'), `<meta name="description" content="${d}" />`)
  out = setTag(out, /<link\s[^>]*rel="canonical"[^>]*>/i, `<link rel="canonical" href="${u}" />`)
  out = setTag(out, metaPattern('property', 'og:title'), `<meta property="og:title" content="${t}" />`)
  out = setTag(out, metaPattern('property', 'og:description'), `<meta property="og:description" content="${d}" />`)
  out = setTag(out, metaPattern('property', 'og:url'), `<meta property="og:url" content="${u}" />`)
  out = setTag(out, metaPattern('property', 'og:image'), `<meta property="og:image" content="${i}" />`)
  out = setTag(out, metaPattern('property', 'og:image:width'), `<meta property="og:image:width" content="1200" />`)
  out = setTag(out, metaPattern('property', 'og:image:height'), `<meta property="og:image:height" content="630" />`)
  out = setTag(out, metaPattern('name', 'twitter:card'), `<meta name="twitter:card" content="summary_large_image" />`)
  out = setTag(out, metaPattern('name', 'twitter:title'), `<meta name="twitter:title" content="${t}" />`)
  out = setTag(out, metaPattern('name', 'twitter:description'), `<meta name="twitter:description" content="${d}" />`)
  out = setTag(out, metaPattern('name', 'twitter:image'), `<meta name="twitter:image" content="${i}" />`)
  return out
}

/** Self-contained page used only if the built index.html is unavailable to the function. */
export function standalonePage(meta: PageMeta, links: { tx: string | null; explorer: string | null }): string {
  const base = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0B1220" />
    <title>BagSwap</title>
    <meta property="og:site_name" content="BagSwap" />
    <meta property="og:type" content="website" />
  </head>
  <body style="margin:0;background:#0B1220;color:#F8FAFC;font-family:system-ui,sans-serif;">
    <main style="max-width:760px;margin:0 auto;padding:32px 16px;display:grid;gap:16px;">
      <img src="${escapeHtml(meta.image)}" alt="${escapeHtml(meta.title)}" width="1200" height="630" style="width:100%;height:auto;border-radius:18px;" />
      <p style="margin:0;color:#94A3B8;">${escapeHtml(meta.description)}</p>
      <p style="margin:0;display:flex;gap:16px;flex-wrap:wrap;">
        ${links.explorer ? `<a style="color:#22D3EE" href="${escapeHtml(links.explorer)}" rel="noopener noreferrer">View on PulseScan</a>` : ''}
        <a style="color:#22D3EE" href="/swap">Swap on BagSwap</a>
      </p>
    </main>
  </body>
</html>
`
  return injectMeta(base, meta)
}
