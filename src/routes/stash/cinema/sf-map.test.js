import { describe, expect, test } from 'bun:test'

import { mapSfContent } from './sf-map'

const movie = (overrides) => ({
  contentLength: 175,
  genre: 'Adventure',
  id: 'a1',
  media: { portrait: 'https://media.sfcinema.com/p.jpg' },
  releaseDate: '2026-12-10',
  title: 'Dune: Part Two Re-release',
  type: 'now_showing',
  ...overrides,
})

describe('mapSfContent', () => {
  test('pairs the Thai title by content id and maps section, minutes, release and links', () => {
    const [entry] = mapSfContent({ data: [movie()] }, { data: [movie({ title: 'ดูน ภาคสอง Re-release' })] })

    expect(entry).toMatchObject({
      bind: 'dune-part-two-re-release',
      genre: 'Adventure',
      minutes: 175,
      nameEn: 'Dune: Part Two Re-release',
      nameTh: 'ดูน ภาคสอง Re-release',
      section: 'showing',
      theater: { sf: { cover: 'https://media.sfcinema.com/p.jpg', url: 'https://www.sfcinema.com/showtime/a1' } },
    })
    expect(entry.release.toISOString()).toBe('2026-12-09T17:00:00.000Z')
  })

  test('maps coming_soon, skips unknown types and untitled rows, and prefers showing for duplicates', () => {
    const entries = mapSfContent(
      {
        data: [
          movie({ id: 'b', title: 'Soon', type: 'coming_soon' }),
          movie({ id: 'c', title: 'Other', type: 'event' }),
          movie({ id: 'd', title: '' }),
          movie({ id: 'e', title: 'Twice', type: 'coming_soon' }),
          movie({ id: 'f', title: 'Twice' }),
        ],
      },
      { data: [] },
    )

    expect(entries.map((entry) => [entry.bind, entry.section, entry.nameTh])).toEqual([
      ['soon', 'coming', 'Soon'],
      ['twice', 'showing', 'Twice'],
    ])
  })

  test('tolerates missing payloads', () => {
    expect(mapSfContent(null, null)).toEqual([])
  })
})
