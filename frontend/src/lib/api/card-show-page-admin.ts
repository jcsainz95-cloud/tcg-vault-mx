/**
 * Cliente del constructor «Página pública» del panel (super_admin) — API_CONTRACT_CARDSHOW_EVENTOS.md §3.3, entrega 2:
 * GET|PUT `…/events/:id/page` (borrador, guardado automático) · POST `…/page/publish` · GET `…/page/preview?as=` (misma forma
 * que la pública, desde el borrador) · POST `…/events/:id/hero-image` y `…/sponsorships/:sid/logo` (PNG/JPG/WebP ≤ 2 MB).
 *
 * Formas: `docs/API_CONTRACT_CARDSHOW_E2_FORMAS.md` §6 (`{sections, recap, publishedAt, hasUnpublishedChanges, heroImageUrl}`).
 */
import { apiRequest, apiRequestMultipart, requestBlob } from '../api-client';
import { assetUrl, CS_PAGE_SECTION_IDS, parseCardShowPage, parseSections, type CsPageSectionId, type CsPubSection, type CsPublicPage, type CsPageStage } from './card-show-page';

const BASE = '/admin/card-show/events';

/** Topes de longitud del servidor (`event-page.util.ts` `TEXT_LIMITS`): el campo se corta al escribir, no al guardar. */
export const PAGE_TEXT_LIMITS = { eyebrow: 60, title: 120, titleAccent: 120, lede: 600, howToArrive: 300 } as const;
export const MAX_HOW_TO_ARRIVE = 10;
/** 2 MB y solo PNG/JPG/WebP; nunca SVG (el servidor la recodifica; aquí se rechaza antes de subir). */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export interface CsPageDraft {
  sections: CsPubSection[];
  heroImageUrl: string | null;
  publishedAt: string | null;
  /** Hay cambios en el borrador que la página pública aún no muestra (si el servidor lo informa). */
  unpublished: boolean | null;
}

/** Completa el borrador con las 7 secciones (visibles, en el orden del contrato) que falten: el panel nunca pierde una. */
export function withAllSections(sections: readonly CsPubSection[]): CsPubSection[] {
  const have = new Set(sections.map((s) => s.id));
  const missing = CS_PAGE_SECTION_IDS.filter((id) => !have.has(id)).map((id): CsPubSection => ({ id, visible: true, texts: {} }));
  return [...sections, ...missing];
}

function parseDraft(raw: unknown): CsPageDraft {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
  return {
    sections: withAllSections(parseSections(r.sections)),
    heroImageUrl: assetUrl(s(r.heroImageUrl)),
    publishedAt: s(r.publishedAt),
    unpublished: typeof r.hasUnpublishedChanges === 'boolean' ? r.hasUnpublishedChanges : null,
  };
}

/** Cuerpo estricto de `PUT`: `texts` solo en `hero` y `when`; nada más (`unknown property` ⇒ 400). */
export function toPageBody(sections: readonly CsPubSection[]): { sections: { id: CsPageSectionId; visible: boolean; texts: Record<string, unknown> }[] } {
  return {
    sections: sections.map((s) => ({
      id: s.id,
      visible: s.visible,
      texts: s.id === 'hero' ? { eyebrow: s.texts.eyebrow ?? '', title: s.texts.title ?? '', titleAccent: s.texts.titleAccent ?? '', lede: s.texts.lede ?? '' } : s.id === 'when' ? { howToArrive: s.texts.howToArrive ?? [] } : {},
    })),
  };
}

export const getCsPageDraft = async (id: string): Promise<CsPageDraft> => parseDraft(await apiRequest<unknown>(`${BASE}/${id}/page`));
export const putCsPageDraft = async (id: string, sections: readonly CsPubSection[]): Promise<CsPageDraft> =>
  parseDraft(await apiRequest<unknown>(`${BASE}/${id}/page`, { method: 'PUT', body: toPageBody(sections) }));
export const publishCsPage = (id: string) => apiRequest<unknown>(`${BASE}/${id}/page/publish`, { method: 'POST', body: {} });
export const previewCsPage = async (id: string, as: CsPageStage): Promise<CsPublicPage> =>
  parseCardShowPage(await apiRequest<unknown>(`${BASE}/${id}/page/preview?as=${as}`));

function imageForm(file: File): FormData {
  const f = new FormData();
  f.append('file', file);
  return f;
}
export const uploadCsHeroImage = (id: string, file: File) => apiRequestMultipart<unknown>(`${BASE}/${id}/hero-image`, imageForm(file));
export const uploadCsSponsorLogo = (id: string, sid: string, file: File) => apiRequestMultipart<unknown>(`${BASE}/${id}/sponsorships/${sid}/logo`, imageForm(file));

/** Valida el archivo ANTES de subirlo. Devuelve la clave del mensaje de error, o `null` si pasa. */
export function imageProblem(file: Pick<File, 'type' | 'size'>): 'type' | 'size' | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'type';
  if (file.size > MAX_IMAGE_BYTES) return 'size';
  return null;
}

/**
 * Miniaturas del panel (I-1): la ruta pública `/card-show/images/:key` da 404 con el evento sin anunciar; el panel pide
 * `GET /admin/card-show/images/:key` con su token y pinta el resultado como blob. La clave sale del último tramo de la URL.
 */
export function csAdminImagePath(url: string): string | null {
  const key = url.split(/[?#]/)[0].split('/').filter(Boolean).pop();
  return key ? `/admin/card-show/images/${encodeURIComponent(key)}` : null;
}
export async function fetchCsAdminImage(url: string): Promise<Blob> {
  const path = csAdminImagePath(url);
  if (!path) throw new Error('bad image url');
  return (await requestBlob(path)).blob;
}
