import { parseMinutes, parseRelease, slugify } from './normalize'

export const SF_ORIGIN = 'https://www.sfcinema.com'

const SECTIONS = { coming_soon: 'coming', now_showing: 'showing' }

/** Pair the Thai and English `ticket/data/content` payloads by content id and map them to collector entries. */
export const mapSfContent = (english, thai) => {
  const thaiById = new Map((thai?.data || []).map((movie) => [movie.id, movie]))
  const byBind = new Map()

  for (const movie of english?.data || []) {
    const section = SECTIONS[movie.type]
    const bind = slugify(movie.title)
    if (!section || !bind) continue

    const existing = byBind.get(bind)
    if (existing) {
      if (section === 'showing') existing.section = 'showing'
      continue
    }

    const local = thaiById.get(movie.id)
    byBind.set(bind, {
      bind,
      display: movie.title,
      genre: movie.genre || local?.genre || '',
      minutes: parseMinutes(movie.contentLength),
      nameEn: movie.title,
      nameTh: local?.title || movie.title,
      release: parseRelease(movie.releaseDate),
      section,
      theater: { sf: { cover: movie.media?.portrait || '', url: `${SF_ORIGIN}/showtime/${movie.id}` } },
    })
  }

  return [...byBind.values()]
}
