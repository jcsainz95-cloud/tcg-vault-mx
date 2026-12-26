/**
 * price-evidence-writer.ts — §PRECIO-EVIDENCIA PE-8: EL ÚNICO PUNTO que decide «qué referencia se escribe hoy para (producto, acabado)».
 *
 * 💰 Invariante de TODO escritor de `PriceReference` de fuente `tcgcsv_singles` por producto: con `price_evidence_mode=on` y veredicto vigente
 * `sin_respaldo`/`sin_verificar`, lo que se escribe es lo que la regla emite (el mid), nunca el market descartado. Los escritores (`persistMarketReference`,
 * el resolver de catálogo: auto-enlace, reparación y confirmación de enlace) llaman a `evidenceEmittedUsd`; ninguno copia la regla.
 *
 * Lista CLASIFICADA de los sitios que escriben `PriceReference` (la fija `test/pricing.evidence-writers.spec.ts`; uno nuevo sin clasificar falla):
 *  - PASAN por este punto: `PricingService.persistMarketReference`, `CardProductResolverService.upsertVariantPrice`.
 *  - EXENTOS: `syncCardPrice` (fuentes pokemontcg/PPT, sin producto TCGplayer), `persistArbiterReferenceIn` (tcgdex/cardmarket, sin producto),
 *    `promoteRobustReference` (precio que el dueño ACEPTÓ en la cola de revisión), `persistGradedEstimateReference` (graduadas), `persistSealedMarketReference`
 *    (sellado), `applyManualOverride` (precio a mano gana) y `PromoSetProductsService` (solo re-cuelga `cardId`, no escribe precio).
 */
import { Finish } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { EvidenceVerdict, emittedReference, isCutVerdict } from './price-evidence';
import { signalEvidenceUnreadable } from './price-evidence-signal';

/**
 * USD centavos que se escribe hoy: el mid si el veredicto vigente es de corte y el modo es `on`; `0` ⇒ veredicto de corte SIN mid (no se escribe nada);
 * `null` ⇒ la regla no corta esta fila (se escribe lo que trae). Una lectura por la unique `(cardProductId, finish)`; el dial solo se lee si hay veredicto de corte.
 * Se lee por el cliente `prisma` que se le pasa (el `tx` del llamador): con un cliente raíz aparte, N escrituras concurrentes dentro de transacción agotan el pool (medido: `auto-link-card-confirm` CARRERA §9.8).
 */
export async function evidenceEmittedUsd(
  deps: { prisma: Pick<PrismaService, 'priceEvidence' | 'configSetting'>; settings: Pick<SettingsService, 'getRaw'>; warn?: (msg: string) => void },
  cardProductId: string,
  finish: Finish,
  incomingUsdCents: number,
): Promise<number | null> {
  try {
    const ev = await deps.prisma.priceEvidence.findUnique({
      where: { cardProductId_finish: { cardProductId, finish } },
      select: { verdict: true, midUsdCents: true },
    });
    if (!ev || (!isCutVerdict(ev.verdict) && ev.verdict !== 'sospechosa')) return null;
    if ((await deps.settings.getRaw(SettingKey.PRICE_EVIDENCE_MODE, deps.prisma)) !== 'on') return null;
    if (ev.verdict === 'sospechosa') return 0; // C1: congelada (sospechosa sin veredicto vigente): no se escribe nada, queda la referencia previa
    const emitted = emittedReference(ev.verdict as EvidenceVerdict, incomingUsdCents, ev.midUsdCents);
    return emitted == null ? 0 : emitted;
  } catch (e) {
    // §EVIDENCIA-FALLA PE-18: se relee el modo por el MISMO cliente. `on` ⇒ 0 (queda la referencia previa); otro ⇒ como hoy. Si la relectura también
    // lanza (transacción abortada, 25P02) se relanza el error ORIGINAL: nada se escribe en ningún modo.
    let mode: unknown;
    try {
      mode = await deps.settings.getRaw(SettingKey.PRICE_EVIDENCE_MODE, deps.prisma);
    } catch {
      throw e;
    }
    if (mode === 'on') {
      await signalEvidenceUnreadable('escritor', e, { warn: deps.warn });
      return 0;
    }
    deps.warn?.(`pricing: no se pudo leer la evidencia de ${cardProductId}/${finish} (${(e as Error).message}); se escribe lo que trae.`);
    return null;
  }
}
