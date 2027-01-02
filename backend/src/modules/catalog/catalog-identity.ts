/**
 * §MOTOR-CARTAS lote 1 · B4 — IDENTIDAD: ¿un grupo de TCGCSV ya está en el catálogo? Nunca duplicar, sin red a pokemontcg.io.
 *
 * Señales contra los `CardSet` locales del MISMO juego: I1 el `groupId` ya está en un set; I2 fracción de productos numerados ya
 * ligados; I3 nombre sin prefijo de era igual al de un set; I4 fracción de (nombre+número) igual a las cartas de un set cercano en fecha.
 * «covered» ⇒ no se crea; «quarantine» ⇒ no se escribe nada, se audita una vez por (grupo, motivos) y se reevalúa cada corrida.
 */
import { Game } from '@prisma/client';
import { normalizeMatchText } from '../../common/card-version';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { normalizeCardNumber } from './card-product-resolver.service';
import { isRenewedPublishedOn } from './tcgcsv-group-discovery';

/** Prefijo de era del nombre de un grupo: «ME05: », «SV: », «SWSH12pt5: ». */
export const ERA_PREFIX_PATTERN = /^[A-Z]{2,5}\d{0,2}(pt5|\.5)?:\s+/;
export const stripEraPrefix = (name: string): string => name.replace(ERA_PREFIX_PATTERN, '').trim();
export const setNameKey = (name: string): string => normalizeMatchText(stripEraPrefix(name));

/** Quita TODOS los paréntesis/corchetes finales («Legendary Summit (Left)» → «Legendary Summit»). Lineal, sin regex con retroceso. */
export function stripTrailingMarks(name: string): string {
  let s = name.trim();
  for (;;) {
    const close = s.charAt(s.length - 1);
    if (close !== ')' && close !== ']') return s;
    const open = s.lastIndexOf(close === ')' ? '(' : '[');
    if (open <= 0) return s;
    s = s.slice(0, open).trim();
  }
}

/** Nombre de carta desde el nombre de producto: sin « - NNN/TTT » ni paréntesis/corchetes finales. */
export function cardNameFromProduct(name: string, number: string | null | undefined): string {
  let s = stripTrailingMarks(name);
  const dash = s.lastIndexOf(' - ');
  if (dash > 0) {
    const tail = s.slice(dash + 3).trim();
    const sameNumber = number != null && normalizeCardNumber(tail) === normalizeCardNumber(number);
    if (sameNumber || /^[A-Z]{0,5}\d+[a-z]?(\/[A-Z]{0,5}\d+)?$/.test(tail)) s = s.slice(0, dash);
  }
  return stripTrailingMarks(s);
}

export const identityKey = (name: string, number: string): string => `${normalizeMatchText(name)}|${normalizeCardNumber(number)}`;

export const IDENTITY_COVERED_FRACTION = 0.3;
export const IDENTITY_DOUBT_FRACTION = 0.1;
export const IDENTITY_DATE_WINDOW_DAYS = 90;

export interface IdentityGroup {
  groupId: number;
  name: string;
  publishedOn?: string | null;
}
export interface IdentityResult {
  verdict: 'new' | 'covered' | 'quarantine';
  reasons: string[];
}

/** `yyyy/MM/dd` o ISO → epoch ms (NaN si no es fecha). */
export const catalogDateMs = (raw: string | null | undefined): number => Date.parse((raw ?? '').slice(0, 10).replace(/\//g, '-'));

export const withinDateWindow = (a: string | null | undefined, b: string | null | undefined, days = IDENTITY_DATE_WINDOW_DAYS): boolean =>
  Math.abs(catalogDateMs(a) - catalogDateMs(b)) <= days * 86_400_000;

/** Mayor fracción de `keys` presente en las cartas de UNO de los sets dados. */
export async function bestContentOverlap(prisma: PrismaService, setIds: string[], keys: string[]): Promise<number> {
  if (setIds.length === 0 || keys.length === 0) return 0;
  const cards = await prisma.card.findMany({ where: { setId: { in: setIds } }, select: { setId: true, name: true, number: true } });
  const bySet = new Map<string, Set<string>>();
  for (const c of cards) {
    const s = bySet.get(c.setId) ?? new Set<string>();
    s.add(identityKey(c.name, c.number));
    bySet.set(c.setId, s);
  }
  let best = 0;
  for (const s of bySet.values()) best = Math.max(best, keys.filter((k) => s.has(k)).length / keys.length);
  return best;
}

export async function evaluateGroupIdentity(
  prisma: PrismaService,
  group: IdentityGroup,
  products: { productId: number; name: string; number: string | null }[],
  game: Game = 'pokemon',
): Promise<IdentityResult> {
  const sets = await prisma.cardSet.findMany({
    where: { game },
    select: { id: true, name: true, releaseDate: true, cardGroupId: true, tcgcsvGroupId: true, pptSetId: true },
  });
  // I1 — el grupo ya es de un set.
  const id = group.groupId;
  if (sets.some((s) => s.cardGroupId === id || s.tcgcsvGroupId === id || s.pptSetId === String(id))) {
    return { verdict: 'covered', reasons: ['group_id_linked'] };
  }
  const sealed = await prisma.sealedSetGroup.findFirst({ where: { tcgplayerGroupId: id, kind: 'set_main', set: { game } }, select: { id: true } });
  if (sealed) return { verdict: 'covered', reasons: ['group_id_linked'] };

  const numbered = products.filter((p) => (p.number ?? '').trim() !== '');
  // I2 — productos ya ligados.
  let linked = 0;
  if (numbered.length > 0) {
    const ids = numbered.map((p) => p.productId);
    const owners = await prisma.cardProduct.findMany({ where: { tcgplayerProductId: { in: ids } }, select: { tcgplayerProductId: true } });
    const anchored = await prisma.card.findMany({ where: { tcgplayerId: { in: ids.map(String) } }, select: { tcgplayerId: true } });
    const taken = new Set<string>([...owners.map((o) => String(o.tcgplayerProductId)), ...anchored.map((a) => a.tcgplayerId!)]);
    linked = ids.filter((p) => taken.has(String(p))).length / numbered.length;
  }
  if (linked >= IDENTITY_COVERED_FRACTION) return { verdict: 'covered', reasons: ['products_linked'] };
  // I3 — mismo nombre Y fecha a ±90 días («ME08: Evolutions» de 2027 no es Evolutions de 2016). Set sin fecha, o `publishedOn`
  // renovado ⇒ duda. Con fecha fuera de la ventana, el nombre no cuenta.
  const key = setNameKey(group.name);
  const sameName = key !== '' ? sets.filter((s) => setNameKey(s.name) === key) : [];
  const renewed = isRenewedPublishedOn(group.publishedOn);
  if (!renewed && sameName.some((s) => withinDateWindow(s.releaseDate, group.publishedOn))) return { verdict: 'covered', reasons: ['name_equivalent'] };
  const nameDoubt = sameName.length > 0 && (renewed || sameName.some((s) => !s.releaseDate));
  // I4 — mismas cartas en un set cercano en fecha.
  const near = sets.filter((s) => withinDateWindow(s.releaseDate, group.publishedOn)).map((s) => s.id);
  const keys = numbered.map((p) => identityKey(cardNameFromProduct(p.name, p.number), p.number!));
  const overlap = await bestContentOverlap(prisma, near, keys);
  if (overlap >= IDENTITY_COVERED_FRACTION) return { verdict: 'covered', reasons: ['content_equivalent'] };
  const reasons: string[] = [];
  if (nameDoubt) reasons.push('name_match_undated');
  if (overlap >= IDENTITY_DOUBT_FRACTION) reasons.push('content_match_gray');
  // I2 en 1-29 % solo es duda si además algo del contenido coincide.
  if (linked > 0 && overlap > 0) reasons.push('products_linked_gray');
  return reasons.length > 0 ? { verdict: 'quarantine', reasons } : { verdict: 'new', reasons: [] };
}

/** `AuditLog catalog.tcgcsv_group_quarantined`: UNA vez por (grupo, motivos) nuevo, no por corrida. */
export async function auditGroupQuarantine(
  prisma: PrismaService,
  audit: AuditService | undefined,
  group: { groupId: number; name: string },
  reasons: string[],
  action: 'catalog.tcgcsv_group_quarantined' | 'catalog.tcgcsv_group_covered' = 'catalog.tcgcsv_group_quarantined',
): Promise<void> {
  if (!audit) return;
  const key = `${group.groupId}:${[...reasons].sort().join(',')}`;
  const seen = await prisma.auditLog.findFirst({ where: { action, entityId: key }, select: { id: true } });
  if (seen) return;
  await audit.log({
    action,
    entityType: 'TcgcsvGroup',
    entityId: key,
    after: { metadata: { groupId: group.groupId, name: group.name, reasons } },
  });
}
