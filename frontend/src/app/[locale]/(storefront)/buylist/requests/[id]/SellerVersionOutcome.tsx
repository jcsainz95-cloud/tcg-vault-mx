'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import type { SellItemDTO, SellItemStatus } from '@/types/contract';
import { BuylistBreakdown } from '@/components/domain/BuylistBreakdown';
import { usePatternLabel } from '@/components/domain/PatternText';
import { declaredVersion, hasVersionMismatch, receivedVersion, versionNames } from '@/lib/buylist-version';
import { formatMoneyCents } from '@/lib/format';

const DECIDED: SellItemStatus[] = ['aprobada', 'convertida_inventario', 'pagada'];

/**
 * §BUYLIST-ES §4.2/§4.4 · lo que ve el vendedor cuando la carta llegó en una versión distinta a la declarada (idioma,
 * liga o patrón, §PATRON-COMPRA). Tres desenlaces, TODOS con montos que manda el servidor (el front no calcula ni compara dinero):
 *  - baja pendiente/resuelta (`revision.proposedCents`): «llegó como … nueva oferta X (antes Y)»; los botones aceptar/rechazar
 *    son los de F2c (`SellerFlujoLines`), no se duplican aquí;
 *  - alza (sin propuesta, con `receivedBreakdown`): «Te pagamos X por tu carta (versión)» con `receivedBreakdown.finalOfferCents`;
 *  - sin precio: «No pudimos valorar esta versión; te recogemos la carta».
 * Siempre «Llegó como …; declaraste …»; la frase y el desglose de `receivedBreakdown` (BES-4: nunca un monto de tope)
 * solo mientras no contradigan el desenlace (§NETO-VENDEDOR §2 «Frase de versión»).
 */
export function SellerVersionOutcome({
  line,
  showBreakdown = true,
  creditView = false,
}: {
  line: SellItemDTO;
  /** §NETO-VENDEDOR (L4-Q2): `false` cuando el depósito de la línea ya no es lo ofrecido. */
  showBreakdown?: boolean;
  /** §CREDITO-TIENDA CT-4: con crédito no se dice «te pagamos {efectivo}». */
  creditView?: boolean;
}) {
  const t = useTranslations('sellerFlujo.version');
  const locale = useLocale() as AppLocale;
  const patternName = usePatternLabel();
  const td = useTranslations('versionDetail');
  if (!hasVersionMismatch(line)) return null;
  const declared = declaredVersion(line);
  const received = receivedVersion(line);
  const { declared: dName, received: rName } = versionNames(declared, received, {
    t: (k) => t(`name.${k}`),
    patternName,
    stampLong: (type) => (td.has(`long.${type}`) ? td(`long.${type}`) : ''),
  });
  const money = (c: number) => formatMoneyCents(c, locale);
  const rev = line.revision && line.revision.proposedCents != null && line.revision.previousCents != null ? line.revision : null;
  const rb = line.receivedBreakdown ?? null;
  // Alza: el servidor NO escribe `approvedPriceCents` hasta aprobar; el monto es `receivedBreakdown.finalOfferCents`.
  const paid = rb?.finalOfferCents ?? line.approvedPriceCents ?? null;
  // §NETO-VENDEDOR: sin frase (ni desglose) sobre una carta ya resuelta o cuya cifra ya no es la del depósito.
  const figure = rev ? rev.proposedCents : paid;
  const resolved = !!line.revision && line.revision.state !== 'pending';
  // `unavailable` + `rechazada` sigue pintando «te recogemos la carta» (lo fija una prueba anterior; por ratificar).
  const rejected = line.itemStatus === 'rechazada' && figure != null;
  const outOfDeposit =
    DECIDED.includes(line.itemStatus) && figure != null && typeof line.depositCents === 'number' && line.depositCents !== figure;
  const silent = resolved || rejected || outOfDeposit || (creditView && !rev && paid != null);
  let outcome: string;
  let kind: 'lower' | 'higher' | 'unavailable';
  if (rev) {
    kind = 'lower';
    outcome = t('lower', {
      card: line.card.name,
      received: rName,
      declared: dName,
      amount: money(rev.proposedCents!),
      before: money(rev.previousCents!),
    });
  } else if (paid != null) {
    kind = 'higher';
    outcome = t('higher', { amount: money(paid), card: line.card.name, version: rName });
  } else {
    kind = 'unavailable';
    outcome = t('unavailable');
  }
  return (
    <div className="mt-2 flex flex-col gap-1 border-l border-border-strong pl-3 text-[13px]" data-testid={`seller-version-${line.id}`} data-kind={kind}>
      <p className="text-muted" data-testid={`seller-version-arrived-${line.id}`}>
        {t('arrivedAs', { received: rName, declared: dName })}
      </p>
      {!silent && (
        <p className="text-text" data-testid={`seller-version-outcome-${line.id}`}>
          {outcome}
        </p>
      )}
      {!silent && showBreakdown && kind !== 'unavailable' && <BuylistBreakdown breakdown={rb} audience="client" className="text-[12px]" />}
    </div>
  );
}
