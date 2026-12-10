/** §CS-RECUPERA — unidades puras (sin infra): validación por tipo, orden del tipo, plantillas de correo, dial y versiones de aviso. */
import { KIND_RANK, parseTypedNotify, rankOf } from '../src/modules/card-show/eventos/card-show-signup.service';
import { renderSignupConfirm, renderSignupInternal } from '../src/modules/card-show/eventos/card-show-signup.templates';
import { mergeOrigins } from '../src/modules/card-show/eventos/card-show-contacts-sync.service';
import { noticePrivacyVersions, hasNoticeConsent } from '../src/modules/card-show/eventos/notice-consent.util';
import { SETTING_DEFAULTS, SETTING_DTO_MAP, SettingKey } from '../src/modules/settings/settings.constants';

const field = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return (e as { details?: { field?: string }; response?: { error?: { details?: { field?: string } } } }).details?.field ?? (e as { response?: { error?: { details?: { field?: string } } } }).response?.error?.details?.field ?? 'thrown';
  }
  return undefined;
};

describe('parseTypedNotify (CSR-3/4)', () => {
  const vendor = { kind: 'vendor', firstName: ' Ana ', lastName: 'Lopez', phone: '+52 1 55 1234 5678', brand: 'Cartas  Ana', vendorGame: 'magic', adult: true };
  it('sin kind ⇒ attendee; vendor/sponsor normalizan celular y espacios', () => {
    expect(parseTypedNotify({})).toEqual({ kind: 'attendee' });
    expect(parseTypedNotify(vendor)).toEqual({ kind: 'vendor', firstName: 'Ana', lastName: 'Lopez', phone: '5512345678', brand: 'Cartas Ana', vendorGame: 'magic' });
    expect(parseTypedNotify({ ...vendor, kind: 'sponsor', vendorGame: undefined })).not.toHaveProperty('vendorGame');
    expect(parseTypedNotify({ ...vendor, vendorGame: undefined })).not.toHaveProperty('vendorGame'); // juego opcional
  });
  it('falta un campo de su tipo o sobra uno de otro ⇒ 400', () => {
    for (const f of ['firstName', 'lastName', 'phone', 'brand']) expect(field(() => parseTypedNotify({ ...vendor, [f]: undefined }))).toBeDefined();
    expect(field(() => parseTypedNotify({ ...vendor, phone: '12' }))).toBeDefined();
    expect(field(() => parseTypedNotify({ ...vendor, kind: 'sponsor' }))).toBeDefined(); // vendorGame sobra en sponsor
    expect(field(() => parseTypedNotify({ kind: 'attendee', phone: '5512345678' }))).toBeDefined();
    expect(field(() => parseTypedNotify({ kind: 'x' }))).toBeDefined();
    expect(field(() => parseTypedNotify({ ...vendor, adult: undefined }))).toBe('adult');
    expect(field(() => parseTypedNotify({ ...vendor, adult: false }))).toBe('adult');
    expect(parseTypedNotify({ adult: false })).toEqual({ kind: 'attendee' });
    expect(field(() => parseTypedNotify({ ...vendor, vendorGame: 'yugioh' }))).toBeDefined();
  });
});

describe('orden del tipo (CSR-6)', () => {
  it('attendee < vendor < sponsor y null el más bajo', () => {
    expect(rankOf(null)).toBeLessThan(KIND_RANK.attendee);
    expect(KIND_RANK.attendee).toBeLessThan(KIND_RANK.vendor);
    expect(KIND_RANK.vendor).toBeLessThan(KIND_RANK.sponsor);
  });
  it('mergeOrigins conserva `kind` y distingue orígenes por tipo', () => {
    const base = { source: 'notify_next' as const, consentAt: '2026-12-09T00:00:00.000Z', privacyVersion: 'v' };
    const m = mergeOrigins([], [{ ...base, kind: 'attendee' }, { ...base, kind: 'vendor' }]);
    expect(m.map((o) => o.kind).sort()).toEqual(['attendee', 'vendor']);
  });
});

describe('plantillas (CSR-9)', () => {
  it('interno: asunto con el tipo y los datos; confirmación: genérica, sin precios ni Jakomi ni promesa de mesa, con baja', () => {
    const i = renderSignupInternal({ kind: 'sponsor', firstName: 'Beto', lastName: 'Ruiz', phone: '5587654321', email: 'b@x.mx', brand: 'Marca B', vendorGame: null, upgraded: true, adminLink: 'https://x/y' });
    expect(i.subject).toContain('PATROCINADOR');
    for (const v of ['Beto Ruiz', '5587654321', 'b@x.mx', 'Marca B']) expect(i.text).toContain(v);
    const c = renderSignupConfirm({ to: 'b@x.mx', unsubscribeUrl: 'https://f/baja?t=1', listUnsubscribeUrl: 'https://a/u?t=1' });
    expect(`${c.subject}${c.html}${c.text}`).not.toMatch(/jakomi|\$|mesa|precio|gratis/i);
    expect(c.text).toContain('https://f/baja?t=1');
    expect(c.headers['List-Unsubscribe']).toBe('<https://a/u?t=1>');
    expect(c.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });
});

describe('privacidad 0.8 y dial (CSR-15/21)', () => {
  it('avisos elegibles incluyen 0.7 y 0.8; un consentimiento 0.7 sigue valiendo', () => {
    const v = noticePrivacyVersions({ get: () => undefined });
    expect(v).toEqual(expect.arrayContaining(['0.7-provisional-2026-12-08', '0.8-provisional-2026-12-09']));
    expect(hasNoticeConsent([{ privacyVersion: '0.7-provisional-2026-12-08' }], v)).toBe(true);
  });
  it('cardShowJakomiCollab: default ON y mapeado al DTO', () => {
    expect(SETTING_DEFAULTS[SettingKey.CARD_SHOW_JAKOMI_COLLAB]).toBe(true);
    expect(SETTING_DTO_MAP.cardShowJakomiCollab).toBe(SettingKey.CARD_SHOW_JAKOMI_COLLAB);
  });
});
