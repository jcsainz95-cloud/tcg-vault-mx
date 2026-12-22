'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Search, Plus, Megaphone, MapPin, FileSpreadsheet } from 'lucide-react';
import { getAdminInventory, getInventoryByFolio, getLocations, exportAdminInventoryXlsx } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type { PieceByFolioDTO } from '@/lib/api/inventory-folio';
import { PieceByFolioDialog } from '@/components/domain/PieceByFolioDialog';
import type {
  Finish,
  GradedInventoryGroupDTO,
  InventoryItemDTO,
  MasterSetCardCellDTO,
  MasterSetSummaryDTO,
  MasterSetVariantDTO,
  ProductType,
  SealedCondition,
  SealedInventoryGroupDTO,
  SealedSubtype,
  VariantPricingDTO,
} from '@/types/contract';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Toaster, useToasts } from '@/components/ui/Toast';
import { useRole } from '@/lib/role';
// v1.20 (§4.20f): el binder Master Set es COMPARTIDO; M1 lo monta en modo `platform` y
// v1.28 (P-17) le pasa `onOpenVariant` para abrir el drill-down POR VARIANTE.
import { MasterSetPanel } from '@/components/master-set/MasterSetPanel';
import { AddItemModal } from './AddItemModal';
import { LocationsModal } from './LocationsModal';
import { InventoryValueCards } from './InventoryValueCards';
import { PendingPublishQueue } from './PendingPublishQueue';
import { PublishAllDialog } from './PublishAllDialog';
import { VariantDrawer } from './VariantDrawer';
import { SealedTab } from './SealedTab';
import { GradedTab } from './GradedTab';
import { MissingCostTab } from './MissingCostTab';
import { CostFloorTab } from './CostFloorTab';
import { useCostFloorCount, useCostFloorMode } from '@/hooks/useCostFloorCount';
import { useMissingCostCount } from '@/hooks/useMissingCostCount';
import { AddGradedModal } from './AddGradedModal';

/**
 * M1 reorganizado — P-17 (DESIGN_SYSTEM §16.1): pestañas Master Set (default) · Sellado ·
 * Gradeadas. La pestaña «Piezas» desaparece: sus capacidades (folio, estado, precio manual,
 * detalle, publicar, merma) viven ÍNTEGRAS en el drill-down por variante (VariantDrawer).
 * Buscador por folio PERSISTENTE (abre el drill-down de la variante dueña de la pieza).
 * Tarjetas de valor P-24 solo super_admin (omitidas por completo para vault_operator).
 */

type M1Tab = 'masterSet' | 'sealed' | 'graded' | 'missingCost' | 'costFloor';
const TABS: M1Tab[] = ['masterSet', 'sealed', 'graded'];
/** §PISO-COSTO F0b: «Piezas sin costo» solo la ve `super_admin` (se suma a TABS en el render). */
const COST_TAB: M1Tab = 'missingCost';
/** §PISO-COSTO F3: «Frenadas por costo», también solo `super_admin`. */
const FLOOR_TAB: M1Tab = 'costFloor';

function initialTab(): M1Tab {
  if (typeof window === 'undefined') return 'masterSet';
  const q = new URLSearchParams(window.location.search).get('tab');
  return q === 'sealed' || q === 'graded' || q === 'missingCost' || q === 'costFloor' ? q : 'masterSet';
}

/** Nombre de archivo de la exportación (P-31): `inventario-tcghunt-YYYYMMDD.xlsx`. */
function exportFilename(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `inventario-tcghunt-${y}${m}${d}.xlsx`;
}

/** Dispara la descarga de un Blob en el navegador (blob → objectURL → <a download> → revoke). */
function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Estado del drill-down abierto (desde teja, folio, grupo sellado o grupo gradeado). */
interface DrawerState {
  cardId: string;
  cardName: string;
  cardNumber: string;
  imageSmallUrl?: string;
  finish: Finish;
  productType: ProductType;
  /** A2 (I-6): acabados de la carta en el binder; el cajón suma las piezas de liga cuyo acabado no tiene casilla. */
  cardFinishes?: Finish[];
  pricing?: VariantPricingDTO;
  marketRefCents?: number | null;
  marketCapturedDate?: string | null;
  sealedSubtype?: SealedSubtype | null;
  sealedCondition?: SealedCondition;
  gradeInfo?: { gradingCompany: string; gradeValue: string };
  highlightFolio?: string;
}

export function M1View() {
  const t = useTranslations('admin.m1');
  const tModules = useTranslations('admin.modules'); // §37.2: h1 = rótulo del menú
  const tInv = useTranslations('admin.inventory');
  const queryClient = useQueryClient();
  const { isSuperAdmin } = useRole();
  const missingCost = useMissingCostCount();
  const costFloorBlocked = useCostFloorCount();
  // PC-37: solo en `on` la insignia alarma (acento); en `shadow` nada está oculto ⇒ neutra.
  const costFloorMode = useCostFloorMode();
  const { toasts, push: pushToast, dismiss: dismissToast } = useToasts();

  const [tab, setTabState] = useState<M1Tab>(initialTab);
  function setTab(next: M1Tab) {
    setTabState(next);
    // La pestaña activa se refleja en la URL (?tab=) para volver del drill-down sin perder
    // contexto (§16.1.3). Sin next/navigation: replaceState no re-monta la vista.
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (next === 'masterSet') url.searchParams.delete('tab');
      else url.searchParams.set('tab', next);
      window.history.replaceState(null, '', url.toString());
    }
  }

  const [addOpen, setAddOpen] = useState(false);
  // Enlace «Buscar en inventario» (detalle de pedido): `?addQ=<carta>` abre el alta con esa búsqueda ya hecha.
  const [addQuery, setAddQuery] = useState<string | undefined>(undefined);
  const [locationsOpen, setLocationsOpen] = useState(false);
  /**
   * §SU-UX.3 (b): `?locations=open` (enlace «Ir a Ubicaciones» de la ficha sin destino) abre «Ubicaciones» y se quita
   * de la URL, igual que `tab`. Con `useSearchParams` y no solo al montar: el enlace también se pulsa desde la propia
   * M1 (cola, drill-down), donde la vista no se re-monta.
   */
  const searchParams = useSearchParams();
  const wantsLocations = searchParams?.get('locations') === 'open';
  // Enlace «Frenadas por costo» del cajón del master set (§MS): `?tab=costFloor` cambia de pestaña sin re-montar la vista.
  const wantsCostFloor = searchParams?.get('tab') === 'costFloor';
  useEffect(() => {
    if (wantsCostFloor && isSuperAdmin) setTabState('costFloor');
  }, [wantsCostFloor, isSuperAdmin]);
  useEffect(() => {
    if (!wantsLocations) return;
    setLocationsOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.delete('locations');
    window.history.replaceState(null, '', url.toString());
  }, [wantsLocations]);
  const [publishAllOpen, setPublishAllOpen] = useState(false);
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [addGraded, setAddGraded] = useState<{ open: boolean; card?: { id: string; name: string } | null }>({
    open: false,
  });
  const [currentSet, setCurrentSet] = useState<MasterSetSummaryDTO | null>(null);

  // Buscador por folio persistente (§16.1.1): al enviar abre el drill-down de la variante
  // dueña de esa pieza, con la fila resaltada. Folio inexistente = mensaje inline (no toast).
  const [folioInput, setFolioInput] = useState('');
  const [folioNotFound, setFolioNotFound] = useState(false);
  // B-4 (qa): el folio se resuelve con `GET /admin/inventory/by-folio/:folio`. 404 ⇒ «No existe ese folio»; 400 ⇒ «Escribe un
  // folio como INV-000123». §FOLIO-FICHA §3: TODA búsqueda abre la ficha de solo lectura; si además es de la tienda y tiene
  // fila en la lista, debajo queda abierto el detalle editable de su variante, con la fila resaltada.
  const [folioPiece, setFolioPiece] = useState<PieceByFolioDTO | null>(null);
  const [folioError, setFolioError] = useState<'notFound' | 'invalid' | 'failed' | null>(null);
  const folioInputRef = useRef<HTMLInputElement>(null);
  // Al cerrar la ficha el foco vuelve al cajón (lo toma él al destaparse) o, sin cajón, al buscador. En un efecto y no en
  // `onClose`: hasta que la ficha se desmonta, el buscador sigue `inert` y no admite foco.
  const folioWasOpen = useRef(false);
  useEffect(() => {
    if (folioPiece) folioWasOpen.current = true;
    else if (folioWasOpen.current) {
      folioWasOpen.current = false;
      if (!drawer) folioInputRef.current?.focus();
    }
  }, [folioPiece, drawer]);
  const folioSearch = useMutation({
    mutationFn: async (folio: string) => {
      const piece = await getInventoryByFolio(folio);
      if (piece.owner.type === 'platform') {
        // La ficha es lo pedido: si la lista falla, se abre igual (sin cajón debajo).
        const list = await getAdminInventory({ q: piece.folio, pageSize: 5 }).catch(() => null);
        const item = list?.data.find((i) => i.folio.toLowerCase() === piece.folio.toLowerCase());
        if (item) return { piece, item };
      }
      return { piece, item: null };
    },
    onMutate: () => setFolioError(null),
    onSuccess: ({ piece, item }) => {
      setFolioNotFound(false);
      if (item) setDrawer(drawerFromItem(item));
      setFolioPiece(piece);
    },
    onError: (e) => {
      setFolioNotFound(false);
      setFolioError(e instanceof ApiClientError && e.status === 404 ? 'notFound' : e instanceof ApiClientError && e.status === 400 ? 'invalid' : 'failed');
    },
  });
  // P-31 «Exportar a Excel»: descarga el .xlsx con el filtro/set actual (set del binder + tipo por
  // pestaña) y dispara la descarga (blob → archivo). Estado de carga/error legible en el botón.
  const exportXlsx = useMutation({
    mutationFn: () =>
      exportAdminInventoryXlsx({
        setId: tab === 'masterSet' ? currentSet?.setId : undefined,
        productType: tab === 'sealed' ? 'sealed' : tab === 'graded' ? 'graded' : undefined,
      }),
    onSuccess: ({ blob, filename }) => {
      // Usa el nombre que sugiera el backend (Content-Disposition); si no vino, el nuestro.
      triggerBlobDownload(blob, filename ?? exportFilename());
      pushToast({ variant: 'success', title: t('title'), message: tInv('exportXlsx.success') });
    },
    onError: () => {
      pushToast({ variant: 'danger', title: t('title'), message: tInv('exportXlsx.error') });
    },
  });

  // Enlaces entrantes: `?folio=INV-…` abre directo el «Detalle de pieza» (o «No existe…») y `?addQ=` el alta con búsqueda.
  // Reacciona al CAMBIO de la URL (no solo al montar): el enlace «Abrir INV-… en Inventario» también se pulsa desde un
  // buscador de carta dentro de M1 (alta por lote, alta gradeada), y entonces esa alta se cierra para dejar ver el detalle.
  const urlFolio = searchParams?.get('folio')?.trim() || null;
  const urlAddQ = searchParams?.get('addQ')?.trim() || null;
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const key = `${urlFolio ?? ''}|${urlAddQ ?? ''}`;
    if (key === '|' || handled.current === key) return;
    handled.current = key;
    if (urlFolio) {
      setAddOpen(false);
      setAddQuery(undefined);
      setAddGraded({ open: false, card: null });
      setFolioInput(urlFolio);
      folioSearch.mutate(urlFolio);
    } else if (urlAddQ) {
      setAddQuery(urlAddQ.slice(0, 60));
      setAddOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlFolio, urlAddQ]);

  function submitFolio() {
    const folio = folioInput.trim();
    if (!folio) return;
    setFolioNotFound(false);
    folioSearch.mutate(folio);
  }

  const locations = useQuery({ queryKey: ['locations'], queryFn: getLocations });

  function invalidateAggregates() {
    void queryClient.invalidateQueries({ queryKey: ['master-sets'] });
    void queryClient.invalidateQueries({ queryKey: ['master-set-binder'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-inventory'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-value'] });
    void queryClient.invalidateQueries({ queryKey: ['sealed-sets'] });
    void queryClient.invalidateQueries({ queryKey: ['sealed-set-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['graded-inventory'] });
    // §SU-UX.6 (e): un alta (gradeada) puede dejar la pieza en «Listas para publicar»; prefijo ⇒ cubre M11 también.
    void queryClient.invalidateQueries({ queryKey: ['pending-publish'] });
  }

  function drawerFromItem(item: InventoryItemDTO): DrawerState {
    return {
      cardId: item.card.id,
      cardName: item.card.name,
      cardNumber: item.card.number,
      imageSmallUrl: item.card.imageSmallUrl,
      finish: (item.finish ?? 'normal') as Finish,
      productType: item.productType,
      ...(item.productType === 'raw' ? { cardFinishes: item.card.availableFinishes } : {}),
      marketRefCents: item.referenceValue?.referenceMxnCents ?? null,
      ...(item.productType === 'sealed'
        ? { sealedSubtype: item.sealedSubtype ?? null, sealedCondition: item.sealedCondition ?? 'mint' }
        : {}),
      ...(item.productType === 'graded' && item.gradingCompany
        ? { gradeInfo: { gradingCompany: item.gradingCompany, gradeValue: item.gradeValue ?? '' } }
        : {}),
      highlightFolio: item.folio,
    };
  }

  function openVariant(cell: MasterSetCardCellDTO, variant: MasterSetVariantDTO) {
    setDrawer({
      cardId: cell.cardId,
      cardName: cell.name,
      cardNumber: cell.number,
      imageSmallUrl: cell.imageSmallUrl,
      finish: variant.finish,
      productType: 'raw',
      // A2 (I-6): la casilla sabe los acabados de su carta; el cajón suma las piezas de liga sin casilla.
      cardFinishes: cell.availableFinishes,
      pricing: variant.pricing,
      marketRefCents:
        variant.marketReferenceMxnCents !== undefined
          ? variant.marketReferenceMxnCents
          : cell.marketReferenceMxnCents ?? null,
      marketCapturedDate: variant.capturedDate ?? null,
    });
  }

  function openSealedGroup(_setId: string, group: SealedInventoryGroupDTO) {
    setDrawer({
      cardId: group.cardId,
      cardName: group.productName,
      cardNumber: '',
      finish: 'normal',
      productType: 'sealed',
      sealedSubtype: group.sealedSubtype,
      sealedCondition: group.sealedCondition,
      marketRefCents: group.sealedMarketRef?.referenceMxnCents ?? null,
    });
  }

  function openGradedGroup(group: GradedInventoryGroupDTO) {
    setDrawer({
      cardId: group.cardId,
      cardName: group.card.name,
      cardNumber: group.card.number,
      imageSmallUrl: group.card.imageSmallUrl,
      finish: 'normal',
      productType: 'graded',
      gradeInfo: { gradingCompany: group.gradingCompany, gradeValue: group.gradeValue },
      marketRefCents: group.marketReferenceMxnCents,
      marketCapturedDate: group.capturedDate ?? null,
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Viewport de toasts (portal a <body>, z-[60]) — visible por encima de modales. */}
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {/* Header: título + buscador por folio SIEMPRE visible en las tres pestañas. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-h1 font-bold">{tModules('m1')}</h1>
        <div className="flex w-full flex-col md:w-auto">
          <div className="flex items-end gap-2">
            <Input
              ref={folioInputRef}
              label={tInv('folioSearch.label')}
              className="w-full font-mono md:w-[260px]"
              placeholder={tInv('folioSearch.placeholder')}
              value={folioInput}
              onChange={(e) => {
                setFolioInput(e.target.value);
                setFolioNotFound(false);
                setFolioError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitFolio();
                }
              }}
            />
            <Button
              variant="secondary"
              onClick={submitFolio}
              loading={folioSearch.isPending}
              aria-label={tInv('folioSearch.cta')}
            >
              <Search size={18} />
            </Button>
          </div>
          {(folioNotFound || folioError) && (
            <p className="mt-1 text-xs text-accent" role="status" data-testid="folio-search-error">
              {folioError === 'invalid' ? tInv('folioSearch.invalid') : folioError === 'failed' ? tInv('folioSearch.failed') : tInv('folioSearch.notFound')}
            </p>
          )}
        </div>
      </div>

      {/* Tarjetas de valor (P-24): SOLO super_admin — para vault_operator la fila se OMITE
          por completo (sin candados; el endpoint tampoco le sirve el dato). */}
      {isSuperAdmin && <InventoryValueCards />}

      {/* Fase 8 · la cola que CIERRA el ciclo de compra: piezas ya pagadas que todavía no están a
          la venta. Va arriba, antes del inventario general, porque es un pendiente NUESTRO con
          dinero ya gastado — y porque es la RED del disparo de auto-publicación: si un disparo se
          pierde, la pieza aparece aquí en vez de volverse invisible. */}
      <PendingPublishQueue />

      {/* Toolbar: pestañas a la izquierda; acciones a la derecha. */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border">
        <div className="flex gap-4" role="tablist" aria-label={t('title')}>
          {(isSuperAdmin ? [...TABS, COST_TAB, FLOOR_TAB] : TABS).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`-mb-px border-b-2 px-1 pb-2 text-sm transition-colors ${
                tab === key ? 'border-primary text-text' : 'border-transparent text-muted hover:text-text'
              }`}
            >
              {tInv(`tabs.${key}`)}
              {key === COST_TAB && missingCost ? (
                <span className="tabular ml-2 font-mono text-[11px] text-accent" data-testid="tab-badge-missingCost" aria-label={tInv('missingCost.badge', { count: missingCost })}>
                  {missingCost}
                </span>
              ) : null}
              {key === FLOOR_TAB && costFloorBlocked ? (
                <span className={`tabular ml-2 font-mono text-[11px] ${costFloorMode === 'on' ? 'text-accent' : 'text-ink-muted'}`} data-testid="tab-badge-costFloor" aria-label={tInv('costFloor.badge', { count: costFloorBlocked })}>
                  {costFloorBlocked}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pb-2">
          <Button variant="secondary" size="sm" onClick={() => setLocationsOpen(true)}>
            <MapPin size={16} /> {t('locations.button')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setPublishAllOpen(true)}>
            <Megaphone size={16} /> {tInv('publishAllCta')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => exportXlsx.mutate()}
            loading={exportXlsx.isPending}
            disabled={exportXlsx.isPending}
          >
            <FileSpreadsheet size={16} />{' '}
            {exportXlsx.isPending ? tInv('exportXlsx.loading') : tInv('exportXlsx.cta')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>
            <Plus size={16} /> {tInv('batchAddCta')}
          </Button>
        </div>
      </div>

      {tab === 'masterSet' && (
        <MasterSetPanel onOpenVariant={openVariant} onSetOpened={setCurrentSet} />
      )}
      {tab === 'sealed' && (
        <SealedTab
          onOpenGroup={openSealedGroup}
          onToast={(msg) => pushToast({ variant: 'success', title: tInv('tabs.sealed'), message: msg })}
        />
      )}
      {tab === 'missingCost' && <MissingCostTab />}
      {tab === 'costFloor' && <CostFloorTab />}
      {tab === 'graded' && (
        <GradedTab
          onOpenGroup={openGradedGroup}
          onAddGraded={() => setAddGraded({ open: true, card: null })}
          onToast={(msg) => pushToast({ variant: 'success', title: tInv('tabs.graded'), message: msg })}
        />
      )}

      {/* Drill-down por variante (P-17): folio, estado, precio por pieza, publicar, merma. */}
      {drawer && (
        <VariantDrawer
          {...drawer}
          covered={folioPiece != null}
          locations={locations.data ?? []}
          locationsReady={locations.isSuccess}
          onClose={() => setDrawer(null)}
          onChanged={invalidateAggregates}
          onToast={(msg) => pushToast({ variant: 'success', title: t('title'), message: msg })}
          onAddGraded={() =>
            setAddGraded({ open: true, card: { id: drawer.cardId, name: drawer.cardName } })
          }
        />
      )}

      {/* «Publicar todo…» (P-19) con alcance y resultado honesto. */}
      <PublishAllDialog
        open={publishAllOpen}
        onClose={() => setPublishAllOpen(false)}
        currentSet={currentSet ? { id: currentSet.setId, name: currentSet.name } : null}
        onDone={invalidateAggregates}
      />

      {/* Ficha por folio: DESPUÉS del cajón en el DOM (mismo `z-50`) para quedar encima de él. */}
      <PieceByFolioDialog piece={folioPiece} onClose={() => setFolioPiece(null)} />

      {/* «Alta por lote» — modal de alta masiva existente (P-5), sin cambios. */}
      {addOpen && <AddItemModal initialQuery={addQuery} onClose={() => { setAddOpen(false); setAddQuery(undefined); }} onToast={pushToast} />}

      {/* «Agregar gradeada» (P-20). */}
      {addGraded.open && (
        <AddGradedModal
          open
          card={addGraded.card}
          onClose={() => setAddGraded({ open: false })}
          onCreated={invalidateAggregates}
          onToast={pushToast}
        />
      )}

      {/* Gestor mínimo de ubicaciones de bóveda (crear/listar). */}
      <LocationsModal
        open={locationsOpen}
        onClose={() => setLocationsOpen(false)}
        locations={locations.data ?? []}
      />
    </div>
  );
}
