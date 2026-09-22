import { PULSEX_V1, PULSEX_V2 } from './chain'

export type PulseVenueId = 'pulsex-v2' | 'pulsex-v1' | '9inch-v2' | 'sparkswap-v2'

export type PulseVenue = {
  id: PulseVenueId
  name: string
  router: `0x${string}`
  factory: `0x${string}`
  initCodeHash: `0x${string}`
  dexScreenerId?: string
  note?: string
}

/**
 * PulseChain constant-product venues verified 2026-09-22 against public RPC:
 * - router.factory() matches factory
 * - factory.INIT_CODE_PAIR_HASH() when present
 * - factory.allPairsLength() > 0
 * - factory.getPair(WPLS, PLSX) and/or getPair(WPLS, HEX) live
 *
 * Cross-factory hops cannot share one UniswapV2-style router call, so each
 * venue is quoted independently and the best single-venue path is executed.
 */
export const PULSE_VENUES: PulseVenue[] = [
  {
    id: 'pulsex-v2',
    name: 'PulseX V2',
    router: PULSEX_V2.router,
    factory: PULSEX_V2.factory,
    initCodeHash: PULSEX_V2.initCodeHash,
    dexScreenerId: 'pulsex'
  },
  {
    id: 'pulsex-v1',
    name: 'PulseX V1',
    router: PULSEX_V1.router,
    factory: PULSEX_V1.factory,
    initCodeHash: PULSEX_V1.initCodeHash,
    dexScreenerId: 'pulsex',
    note: 'Unique V1 pools; LP fee accounting is buggy. Simulated before send.'
  },
  {
    id: '9inch-v2',
    name: '9inch V2',
    router: '0xeB45a3c4aedd0F47F345fB4c8A1802BB5740d725',
    factory: '0x5b9F077A77db37F3Be0A5b5d31BAeff4bc5C0bD7',
    initCodeHash: '0xd2cf61d4acad30e9fe5ec59d0f94de554d88701f1bd8fc635546866716718511',
    dexScreenerId: '9inch'
  },
  {
    id: 'sparkswap-v2',
    name: 'SparkSwap V2',
    router: '0x76C08825b4A675FD6a17A244660BabeB4ADA79d5',
    factory: '0x955219A87eB0C6754fd247266af970F7d16906CD',
    initCodeHash: '0xd98d5db929ea0eea7a1e5d6b95fe5a6bca2f96da961c8c025a31487e3354fd80',
    dexScreenerId: 'sparkswap'
  }
]

export function getPulseVenue(id?: PulseVenueId | null): PulseVenue {
  return PULSE_VENUES.find((venue) => venue.id === id) ?? PULSE_VENUES[0]
}
