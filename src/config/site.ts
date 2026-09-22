export const SITE = {
  name: 'BagSwap',
  origin: 'https://bagswap.me',
  github: 'https://github.com/DavidKirkham/bagswap',
  releases: 'https://github.com/DavidKirkham/bagswap/releases/latest',
  setupExe: 'https://github.com/DavidKirkham/bagswap/releases/download/v1.0.1/BagSwap-Setup-1.0.1.exe',
  portableExe: 'https://github.com/DavidKirkham/bagswap/releases/download/v1.0.1/BagSwap-Portable-1.0.1.exe',
  releaseTag: 'v1.0.1',
  feeRecipient: '0x572496d19cF7F770Dd8B03e2a41A84B4601AaFF5' as const,
  feeBurn: '0x000000000000000000000000000000000000dEaD' as const,
  ybac: '0xE1e76f1f70b7D95c024a9B2239608c36BdE35356' as const,
  feeBps: 30
}

export function truncAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
