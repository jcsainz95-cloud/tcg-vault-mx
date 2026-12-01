import type { MetadataRoute } from 'next';

/**
 * Serializa el sitemap al mismo XML que producía `app/sitemap.ts` vía Next 15 (`resolveSitemap`): mismo orden, mismos
 * campos (`loc`, `lastmod`, `changefreq`, `priority`) y sin escapado. Hoy ninguna entrada lleva alternates/imágenes/vídeos
 * (por eso no se emiten); `sitemap-robots.test.ts` lo compara contra la función de Next para detectar cualquier deriva.
 */
export function serializeSitemap(data: MetadataRoute.Sitemap): string {
  let content = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const item of data) {
    content += `<url>\n<loc>${item.url}</loc>\n`;
    if (item.lastModified) {
      content += `<lastmod>${item.lastModified instanceof Date ? item.lastModified.toISOString() : item.lastModified}</lastmod>\n`;
    }
    if (item.changeFrequency) content += `<changefreq>${item.changeFrequency}</changefreq>\n`;
    if (typeof item.priority === 'number') content += `<priority>${item.priority}</priority>\n`;
    content += '</url>\n';
  }
  return `${content}</urlset>\n`;
}
