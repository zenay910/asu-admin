import type { PageDocument } from './types'
import { isPublicHttpUrl } from './text'

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200_000)
}

export async function readCatalogPage(pageUrl: string): Promise<PageDocument | null> {
  if (!isPublicHttpUrl(pageUrl)) return null

  try {
    const response = await fetch(pageUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'text/html,text/plain',
        'User-Agent': 'ASUPartsLookup/1.0',
      },
    })
    if (!response.ok) return null
    const finalUrl = response.url || pageUrl
    if (!isPublicHttpUrl(finalUrl)) return null
    const type = response.headers.get('content-type') ?? ''
    if (!type.includes('text/html') && !type.includes('text/plain') && type !== '') {
      return null
    }
    const html = (await response.text()).slice(0, 1_000_000)
    const titleMatch = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)
    return {
      url: finalUrl,
      title: htmlToText(titleMatch?.[1] ?? '') || finalUrl,
      text: htmlToText(html),
    }
  } catch {
    return null
  }
}
