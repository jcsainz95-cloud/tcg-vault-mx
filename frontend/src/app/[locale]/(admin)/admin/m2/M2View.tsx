'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useCatalogSync } from './sections/useCatalogSync';
import { PriceIngestSection } from './sections/PriceIngestSection';
import { PricingTraySection } from './sections/PricingTraySection';
import { PendingQueueSection } from './sections/PendingQueueSection';
import { FxSection } from './sections/FxSection';
import { PricingCurveSection } from './curve/PricingCurveSection';
import { RarityHealthSection } from './sections/RarityHealthSection';
import { GradedEstimatesSection } from './sections/GradedEstimatesSection';
import { GradedEstimateCaptureSection } from './sections/GradedEstimateCaptureSection';
import { GradedEstimateReviewSection } from './sections/GradedEstimateReviewSection';
import { CatalogSyncSection } from './sections/CatalogSyncSection';
import { TcgcsvPromosSection } from './sections/TcgcsvPromosSection';

/**
 * M2 · Catálogo y precios (panel admin). TD-1: este orquestador solo compone las secciones y
 * comparte —vía `useCatalogSync`— el estado acoplado entre el disparo de precios (Sección 1) y los
 * grupos de sync de catálogo (serialización `catalogBusy`/`batchBusy`, keep-alive e invalidaciones).
 * Cada sección es dueña de su propio estado/queries; las invalidaciones cross-sección viajan por el
 * QueryClient compartido (p. ej. el override de precios refresca la cola pendiente, el ingest/refresh
 * de catálogo invalida `pending-prices`, y «Unificar rarezas» recompone los editores de compra/venta).
 * El orden de render se conserva EXACTO respecto del monolito previo (mismo DOM, misma UX).
 */
export function M2View() {
  const t = useTranslations('admin.m2');
  const tModules = useTranslations('admin.modules'); // §37.2: h1 = rótulo del menú
  const catalog = useCatalogSync();

  return (
    <div className="flex flex-col gap-10">
      <h1 className="text-h1 font-bold">{tModules('m2')}</h1>

      {/* §PRECIOS-AUTO PA-1 · la bandeja única de precios (solo super_admin, solo lectura) va arriba de todo */}
      <PricingTraySection />

      {/* Sección 1 · «Actualizar precios» (PRIMARIA · G3) */}
      <PriceIngestSection catalog={catalog} />

      {/* Sección 2 · cola de precio pendiente en DOS BUCKETS (P-6, v1.26) + modal de override */}
      <PendingQueueSection />

      {/* Sección 3 · FX */}
      <FxSection />

      {/* P-33: la Sección 3b («proveedor de respaldo») se RETIRÓ del panel por decisión del
          humano — TCGCSV sigue primario y PPT queda fijo como respaldo en el backend, sin
          control en UI. La ingesta a mano vive en la Sección 1 (PriceIngestSection). */}

      {/* Sección 4 · LA CURVA de precio por valor de mercado (v2.0, P-48, §21.1–§21.6). Ocupa el
          mismo lugar que los cuatro editores retirados (reglas de buylist, reglas de venta, precios
          por tier y mapa rareza→tier): el precio ya no depende de la rareza ni del acabado. */}
      <PricingCurveSection />

      {/* Sección 5 · salud del catálogo de rarezas (§21.7b) — solo lectura; respalda el guardarraíl
          y hospeda «Unificar rarezas» (§19.5), que dejó de colgar de un editor de precios. */}
      <RarityHealthSection />

      {/* §diseño §4.3 · el editor de spreads de VENTA del SELLADO se MUDÓ a M11 (superficie única de
          edición de los diales de sellado, decisión del dueño D-2). No se deja un mando muerto: solo
          una línea con deep-link, para que quien busque los spreads aquí sepa a dónde ir. */}
      <p className="text-sm text-muted">
        <Link
          href="/admin/m11"
          className="border-b border-accent pb-0.5 hover:border-text hover:text-text"
        >
          {t('sealedSpreads.movedToM11')}
        </Link>
      </p>

      {/* Sección 5c · config del «gancho de grading»: escalones de costo de gradeo + margen mínimo
          + frescura (v1.44-graded-estimate, criterio 110(e)). El interruptor maestro vive en M10. */}
      <GradedEstimatesSection />

      {/* Sección 5d · CAPTURA MANUAL de estimados (§O.6). Va justo debajo de su config porque son
          la misma feature: arriba se decide QUÉ se promociona, aquí se escribe la cifra. Es la
          única superficie que manda `intent:"graded_estimate"` — el precio de mercado de un slab
          real se fija en M1 › Gradeadas (`intent:"market"`), y el copy lo dice en ambas. */}
      <GradedEstimateCaptureSection />

      {/* Sección 5e · LISTA DE REVISIÓN (v1.50.3, criterio 111(e)). Es la CONTRAPARTIDA de no
          ocultar en la ficha una cifra incoherente: si la seguimos mostrando, alguien tiene que
          enterarse. Va después de la captura porque la acción que produce —recapturar o borrar el
          dato— se ejecuta justo arriba. */}
      <GradedEstimateReviewSection />

      {/* §19 · los TRES grupos de sync de catálogo (Datos/Catálogo/Avanzado) + tabla de sets + modales */}
      <CatalogSyncSection catalog={catalog} />

      {/* P-PROMOS opción C: grupos de promos de TCGCSV sin set en pokemontcg.io. */}
      <TcgcsvPromosSection promos={catalog.syncStatus.data?.summary?.promos} />
    </div>
  );
}
