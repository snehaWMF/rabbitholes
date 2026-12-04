import { wikimediaApiFetchHeaders } from '@/config'

/**
 * A "less traveled path" for an article with no popular path: of the articles
 * it links to, the one read least over the last 30 days (by pageviews).
 */
const MAX_TITLES = 50
const cache = new Map<string, Promise<string | null>>()

/** Years and dates ("1865", "4 July") aren't much of a path. */
function isDateLike(title: string) {
  return /^\d/.test(title) || /^(January|February|March|April|May|June|July|August|September|October|November|December)\b/.test(title)
}

export function lessTraveledPath(article: string, links: string[]): Promise<string | null> {
  const cached = cache.get(article)
  if (cached) return cached
  const result = find(article, links)
  cache.set(article, result)
  return result
}

async function find(article: string, links: string[]): Promise<string | null> {
  const titles = [...new Set(links)].filter((t) => t !== article && !isDateLike(t)).slice(0, MAX_TITLES)
  if (!titles.length) return null
  const params = new URLSearchParams({
    action: 'query',
    prop: 'pageviews',
    pvipdays: '30',
    redirects: '1',
    titles: titles.join('|'),
    format: 'json',
    formatversion: '2',
    origin: '*',
  })
  try {
    const response = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, {
      headers: wikimediaApiFetchHeaders('rabbit-hole-path less traveled'),
    })
    if (!response.ok) return null
    const data = (await response.json()) as {
      query?: { pages?: { title: string; missing?: boolean; pageviews?: Record<string, number | null> }[] }
    }
    let best: { title: string; views: number } | null = null
    for (const page of data.query?.pages ?? []) {
      if (page.missing || !page.pageviews) continue
      const views = Object.values(page.pageviews).reduce<number>((sum, n) => sum + (n ?? 0), 0)
      if (views > 0 && (!best || views < best.views)) best = { title: page.title, views }
    }
    return best?.title ?? null
  } catch {
    cache.delete(article)
    return null
  }
}
