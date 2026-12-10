/** §CARDSHOW-EVENTOS entrega 2 — funciones puras: etapa de la página, `left`, validación del constructor, consentimiento de avisos, token de baja e imágenes. */
import sharp from 'sharp';
import { computePageStage, formatLeft, validatePage, validateRecap, defaultSections, PageEventLite } from '../src/modules/card-show/eventos/event-page.util';
import { hasNoticeConsent, noticeBaseWhere, noticePrivacyVersions } from '../src/modules/card-show/eventos/notice-consent.util';
import { CardShowNoticeTokenService } from '../src/modules/card-show/eventos/card-show-notice-token.service';
import { processCardShowImage, CS_IMAGE_MAX_BYTES } from '../src/modules/card-show/eventos/card-show-image.util';
import { DEFAULT_PRIVACY_VERSION, LEGACY_NOTICE_PRIVACY_VERSIONS } from '../src/modules/card-show/privacy-version';
import { renderAnnounceNotice } from '../src/modules/card-show/eventos/card-show-notice.templates';

const TZ = 'America/Mexico_City';
const d = (s: string) => new Date(s);
const days = [{ date: d('2031-03-10T00:00:00Z'), opensAt: '10:00', closesAt: '20:00' }];
const start = Date.parse('2031-03-10T16:00:00Z');
const end = Date.parse('2031-03-11T02:00:00Z');
const E = (o: Partial<PageEventLite> = {}): PageEventLite => ({ id: 'e1', cancelledAt: null, announceAt: d('2031-01-01T00:00:00Z'), salesOpenAt: null, salesCloseAt: null, timezone: TZ, isLegacy: false, days, ...o });
const DAY = 24 * 3_600_000;

describe('computePageStage — cada borde (CSE-2.1)', () => {
  const st = (now: number, evs: PageEventLite[]) => computePageStage(evs, now).stage;
  it('before → on_sale → live → after → before, con los bordes exactos', () => {
    const evs = [E()];
    expect(st(Date.parse('2030-12-31T23:59:59.999Z'), evs)).toBe('before'); // sin anunciar: nada vigente
    expect(st(Date.parse('2031-01-01T00:00:00Z'), evs)).toBe('on_sale');
    expect(st(start - 1, evs)).toBe('on_sale');
    expect(st(start, evs)).toBe('live');
    expect(st(end, evs)).toBe('live');
    expect(st(end + 1, evs)).toBe('after');
    expect(st(end + 30 * DAY, evs)).toBe('after');
    expect(st(end + 30 * DAY + 1, evs)).toBe('before');
  });
  it('cancelado, legado o sin anunciar nunca es vigente ni «último»', () => {
    for (const o of [{ cancelledAt: d('2031-01-02T00:00:00Z') }, { isLegacy: true }, { announceAt: null }]) {
      expect(computePageStage([E(o)], start).stage).toBe('before');
      expect(computePageStage([E(o)], end + DAY).stage).toBe('before');
    }
  });
  it('«after» usa el último que terminó, no uno más viejo', () => {
    const old = E({ id: 'old', announceAt: d('2030-01-01T00:00:00Z'), days: [{ date: d('2030-03-10T00:00:00Z'), opensAt: '10:00', closesAt: '20:00' }] });
    expect(computePageStage([old, E()], end + DAY).last?.id).toBe('e1');
  });
});

describe('formatLeft', () => {
  it('null sin cupo; exacto solo si ≤ 10; si no «available»; nunca negativo', () => {
    expect(formatLeft(null, 5)).toBeNull();
    expect(formatLeft(20, 10)).toBe(10);
    expect(formatLeft(21, 10)).toBe('available');
    expect(formatLeft(20, 15)).toBe(5);
    expect(formatLeft(20, 20)).toBe(0);
    expect(formatLeft(20, 25)).toBe(0);
  });
});

describe('validatePage (CSE-2.2)', () => {
  const fail = (f: string, m?: string) => new Error(`${f}: ${m}`);
  it('acepta lo válido y normaliza', () => {
    const doc = validatePage({ sections: [{ id: 'when', visible: true, texts: { howToArrive: [' Metro ', ''] } }, { id: 'hero', visible: false, texts: { title: ' Hola ' } }, { id: 'faq', visible: true }] }, fail);
    expect(doc.sections.map((s) => s.id)).toEqual(['when', 'hero', 'faq']);
    expect(doc.sections[0].texts.howToArrive).toEqual(['Metro']);
    expect(doc.sections[1].texts.title).toBe('Hola');
  });
  it.each([
    [{ sections: [{ id: 'nope', visible: true }] }],
    [{ sections: [{ id: 'hero', visible: true }, { id: 'hero', visible: true }] }],
    [{ sections: [{ id: 'faq', visible: true, texts: { title: 'x' } }] }],
    [{ sections: [{ id: 'hero', visible: true, texts: { howToArrive: ['x'] } }] }],
    [{ sections: [{ id: 'hero', visible: 'yes' }] }],
    [{ sections: [{ id: 'hero', visible: true, extra: 1 }] }],
    [{ sections: [{ id: 'hero', visible: true, texts: { title: 'a'.repeat(121) } }] }],
    [{ sections: [{ id: 'hero', visible: true, texts: { title: 'a\u0000b' } }] }],
    [{ sections: [{ id: 'when', visible: true, texts: { howToArrive: Array(11).fill('x') } }] }],
    [{ sections: 'x' }],
  ])('rechaza %j', (body) => {
    expect(() => validatePage(body, fail)).toThrow();
  });
  it('valores por omisión: 7 secciones visibles, hero con el nombre del evento', () => {
    const doc = defaultSections('Mi evento');
    expect(doc.sections).toHaveLength(7);
    expect(doc.sections[0].texts.title).toBe('Mi evento');
  });
  it('recap: torneo ajeno, lugar fuera de 1..8 o nombre vacío ⇒ error', () => {
    const ids = new Set(['t1']);
    expect(validateRecap({ winners: [{ tournamentId: 't1', place: 1, name: 'Ana' }] }, ids, fail).winners).toHaveLength(1);
    for (const w of [{ tournamentId: 't2', place: 1, name: 'A' }, { tournamentId: 't1', place: 9, name: 'A' }, { tournamentId: 't1', place: 1, name: ' ' }]) expect(() => validateRecap({ winners: [w] }, ids, fail)).toThrow();
  });
});

describe('consentimiento de avisos (CSE-S1 / CSE-2.5b)', () => {
  it('lista vacía ⇒ nadie; un origen válido basta; otra versión ⇒ fuera', () => {
    const origins = [{ source: 'lead', consentAt: 'x', privacyVersion: 'v1' }, { source: 'order', consentAt: 'y', privacyVersion: 'v2' }];
    expect(hasNoticeConsent(origins, [])).toBe(false);
    expect(hasNoticeConsent(origins, ['v3'])).toBe(false);
    expect(hasNoticeConsent(origins, ['v3', 'v2'])).toBe(true);
    expect(hasNoticeConsent([], ['v1'])).toBe(false);
    expect(hasNoticeConsent('basura', ['v1'])).toBe(false);
    expect(noticeBaseWhere([])).toEqual({ id: { in: [] } });
  });
  it('la variable se lee EN CADA llamada, sin espacios ni vacíos', () => {
    const env: Record<string, string> = {};
    const cfg = { get: (k: string) => env[k] };
    expect(noticePrivacyVersions(cfg)).toEqual([...LEGACY_NOTICE_PRIVACY_VERSIONS, DEFAULT_PRIVACY_VERSION]); // lista vacía ⇒ 0.7 (CSR-21) + la vigente
    env.CS_NOTICE_PRIVACY_VERSIONS = ' a, b ,,a';
    expect(noticePrivacyVersions(cfg)).toEqual(['a', 'b', ...LEGACY_NOTICE_PRIVACY_VERSIONS, DEFAULT_PRIVACY_VERSION]);
    env.PRIVACY_POLICY_VERSION = ' v-env ';
    expect(noticePrivacyVersions(cfg)).toEqual(['a', 'b', ...LEGACY_NOTICE_PRIVACY_VERSIONS, 'v-env']);
  });
});

describe('token de baja (CSE-2.6)', () => {
  const mk = (secret: string) => new CardShowNoticeTokenService({ get: () => secret } as never);
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('ida y vuelta; alterado, de otra clave, forma mala o ajeno a un UUID ⇒ null', () => {
    const t = mk('s3cret').issue(id);
    expect(mk('s3cret').verify(t)).toBe(id);
    expect(mk('otro').verify(t)).toBeNull();
    expect(mk('s3cret').verify(t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'))).toBeNull();
    expect(mk('s3cret').verify(t.replace(id, '123e4567-e89b-42d3-a456-426614174001'))).toBeNull();
    for (const bad of [undefined, null, 42, '', 'v1.x.y', `v2.${id}.zzz`, `${t}.extra`, 'a'.repeat(300)]) expect(mk('s3cret').verify(bad)).toBeNull();
  });
  it('sin secreto no firma ni verifica', () => {
    expect(() => mk('').issue(id)).toThrow();
    expect(mk('').verify('v1.x.y')).toBeNull();
  });
});

describe('correo de anuncio', () => {
  it('lleva List-Unsubscribe + enlace de baja, y ni precios ni «gratis»/«IVA»', () => {
    const r = renderAnnounceNotice({ to: 'a@b.mx', eventName: 'Card Show X', dates: ['sábado 1 de enero de 2033'], venue: 'Sede', salesOpen: false, eventUrl: 'https://tcghunt.mx/card-show', unsubscribeUrl: 'https://tcghunt.mx/card-show/avisos/baja?t=abc', listUnsubscribeUrl: 'https://tcghunt.mx/api/v1/card-show/notices/unsubscribe?t=abc' });
    expect(r.headers['List-Unsubscribe']).toBe('<https://tcghunt.mx/api/v1/card-show/notices/unsubscribe?t=abc>');
    expect(r.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(r.html).toContain('/card-show/avisos/baja?t=abc'); // el cuerpo apunta a la página del front, nunca a la API
    expect(r.html + r.text).not.toContain('notices/unsubscribe');
    expect(r.text).toContain('La venta abre pronto');
    expect(`${r.html}${r.text}${r.subject}`).not.toMatch(/gratis|iva\b|\$\s?\d|MX\$/i);
  });
});

describe('imágenes (CSE-2.3)', () => {
  const png = () => sharp({ create: { width: 64, height: 32, channels: 3, background: '#336699' } }).png().toBuffer();
  it('PNG válido ⇒ WebP con nombre generado; JPEG con EXIF pierde los metadatos', async () => {
    const jpeg = await sharp({ create: { width: 64, height: 32, channels: 3, background: '#aa0000' } }).jpeg().withMetadata({ exif: { IFD0: { Copyright: 'SECRETO-GPS' } } }).toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined(); // el origen SÍ traía metadatos
    const out = await processCardShowImage(jpeg, 'hero');
    expect(out.key).toMatch(/^[0-9a-f]{32}$/);
    const meta = await sharp(out.webp).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(out.webp.toString('latin1')).not.toContain('SECRETO-GPS');
    expect((await processCardShowImage(await png(), 'logo')).width).toBe(64);
  });
  it('SVG, > 2 MB, texto, GIF y firma de un tipo con contenido de otro ⇒ 400', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
    const big = Buffer.concat([await png(), Buffer.alloc(CS_IMAGE_MAX_BYTES)]);
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('no soy una imagen')]);
    for (const b of [svg, big, Buffer.from('hola'), Buffer.from('GIF89a......'), fakePng, Buffer.alloc(0)]) {
      await expect(processCardShowImage(b, 'hero')).rejects.toMatchObject({ status: 400 });
    }
  });
});

describe('CSE-S1 — la versión vigente solo cuenta para consentimientos grabados con ella', () => {
  const cfg = { get: (k: string) => ({ CS_NOTICE_PRIVACY_VERSIONS: 'v-lista' } as Record<string, string>)[k] };
  const origin = (privacyVersion: string) => ({ source: 'lead', consentAt: '2026-12-01T00:00:00.000Z', privacyVersion });
  it('un origen con la vigente es elegible aunque la lista no la nombre', () => {
    expect(hasNoticeConsent([origin(DEFAULT_PRIVACY_VERSION)], noticePrivacyVersions({ get: () => undefined }))).toBe(true);
    expect(hasNoticeConsent([origin(DEFAULT_PRIVACY_VERSION)], noticePrivacyVersions(cfg))).toBe(true);
  });
  it('contactos de dic-2026 con otra versión (p. ej. «provisional») siguen dependiendo de la lista', () => {
    expect(hasNoticeConsent([origin('provisional')], noticePrivacyVersions({ get: () => undefined }))).toBe(false); // lista vacía ⇒ fuera
    expect(hasNoticeConsent([origin('provisional')], noticePrivacyVersions(cfg))).toBe(false);
    expect(hasNoticeConsent([origin('v-lista')], noticePrivacyVersions(cfg))).toBe(true); // la lista sí los admite
    const cfg2 = { get: (k: string) => (k === 'CS_NOTICE_PRIVACY_VERSIONS' ? 'provisional' : undefined) };
    expect(hasNoticeConsent([origin('provisional')], noticePrivacyVersions(cfg2))).toBe(true);
  });
});
