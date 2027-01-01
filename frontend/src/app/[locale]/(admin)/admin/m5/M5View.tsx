'use client';

import { ReceivedVersionSelector, completePick, isReappearedLine, pickDiffers, receivedPayload, type PartialPick, type ReceivedPick } from './ReceivedVersion';
import { IncreasePayoutLine, PriceRiseNotice, priceRiseFrom, readCheckId, riseBlocksApprove, usePressMemory, type PriceRise } from './price-increase';
import { versionErrorCode, versionErrorText } from './version-errors';
import { LanguageChip } from '@/components/domain/VersionChip';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  getAdminBuylist,
  getAdminRejectedBuylistItems,
  receiveBuylistRequest,
  verifyBuylistRequest,
  rejectBuylistRequest,
  declineBuylistRequest,
  cancelBuylistOffer,
  decideBuylistItem,
  rejectBuylistItems,
  convertBuylistItemToInventory,
  revealBuylistClabe,
} from '@/lib/api';
import { useRole } from '@/lib/role';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import type { AppLocale } from '@/i18n/routing';
import type { AdminBuylistDTO, BuylistRejectReasonCode, SellItemDTO, SellRequestStatus } from '@/types/contract';
import { formatMoneyCents, formatDate } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { CreditPayModal, PayoutMethodTag, paysInCredit, revealLocksCash } from './StoreCreditPay';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PipelineStepper } from '@/components/ui/PipelineStepper';
import { BuylistDecisionDesk } from './BuylistDecisionDesk';
import { AcceptedRequestPanel } from './AcceptedRequestPanel';
import { InboundCarrierStatus } from './InboundCarrierStatus';
import { ShipDeadlineNotice, isShipDeadlinePassed } from './BuylistShipmentActions';
import { GuideDueTag } from './GuideDueMark';
import { InPersonControl, InPersonDue, InPersonReceive, InPersonTag, usePersonaError } from './BuylistInPerson';
import { SellerContact } from './SellerContact';
import { SellerGuideBlock, hasSellerGuide, sellerGuideOf } from './SellerGuideBlock';
import { liveSkydropxGuide } from './DeclineAcceptedDialog';
import { BuylistCycleQueues } from './BuylistCycleQueues';
import { CardPhotoLightbox } from './CardPhotoLightbox';
import { readLiveRequests, type LiveRequests } from './live-requests';
import { ITEM_GRID, ItemListHeader, NotBoughtGroup } from './BuylistItemList';
import {
  PayoutBar,
  PaymentReceipt,
  RequestRibbon,
  ReviewLineFacts,
  OfferedOriginal,
  ReviewPhoto,
  ShipmentReceipt,
  SpeiPayModal,
  isReturnedRow,
} from './BuylistFlowParts';
import {
  ConvertAllButton,
  PickupLine,
  RejectPanel,
  RevisePricePanel,
  ReviewItemActions,
  type ReviewPanelState,
} from './BuylistReviewActions';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { CardImage } from '@/components/ui/CardImage';
import { QueryState } from '@/components/ui/QueryState';
import { useStoreCreditError } from '@/components/domain/store-credit/useStoreCreditError';
import { Textarea } from '@/components/ui/Textarea';
import { asApiError } from '@/lib/api-client';
import { EmptyState } from '@/components/ui/EmptyState';
import { FinishBadge } from '@/components/domain/FinishBadge';
import { useBuylistSteps } from '@/lib/pipelines';
// TL-ENV-F2: el conversor único; inválido/vacío ⇒ `null`.
import { pesosToCentsOrNull as pesosToCents } from '@/lib/money-input';

/**
 * Pestañas por ETAPA de la solicitud (G3): en vez de una pila plana con las 7 acciones
 * siempre visibles, se agrupa por `status` para que el operador vea solo la cola de su
 * etapa. Cada solicitud aparece en la pestaña de su `status`. La pestaña «Piezas rechazadas»
 * (v1.18) es TRANSVERSAL: no filtra solicitudes, consume su propio endpoint paginado.
 */
// Pestañas OPERATIVAS (etapas vivas): siguen su fetch client-side sobre la página actual. Las
// pestañas TRANSVERSALES «Cerradas» (v1.25) y «Piezas rechazadas» (v1.18) son server-side paginadas.
/**
 * ⚠️ **EL EJE DE LOS RÓTULOS (DESIGN_SYSTEM §23.8a): la pestaña dice DE QUIÉN ES EL PENDIENTE.**
 *
 * M5 es una **cola de trabajo**, así que sus pestañas contestan **«¿qué me toca?»**, no «¿en qué
 * estado está el registro?». De ahí salen las dos formas, y **no hay una tercera**:
 *
 *  · **El pendiente es NUESTRO** ⇒ **«Por + verbo»**, que nombra la acción (`por_ofertar`,
 *    `por_pagar`). Normalmente hay además **un reloj corriendo en contra nuestra**.
 *  · **El pendiente NO es nuestro** ⇒ se nombra **de quién depende**, nunca la acción
 *    (`con_vendedor`). Ahí solo se **mira**.
 *
 * Los identificadores de abajo son **los mismos** que las claves i18n a propósito: un
 * discriminante que diga `por_recibir` mientras el rótulo dice «Por ofertar» reintroduce **en el
 * código** el desfase que se acaba de quitar del texto, y este mapa es justo lo que alguien lee
 * para decidir dónde vive el próximo estado nuevo.
 *
 * ⚠️ `verificando` es un gerundio y no un «Por X»: **se queda así** (§23.8ad). Describe bien el
 * trabajo real —*«está en casa y hay que revisarlo»*— y §23.6 ya usa «EN NUESTRAS MANOS» para ese
 * mismo tramo. Un barrido que cambia de más hace daño nuevo.
 */
type M5OpTab = 'por_ofertar' | 'con_vendedor' | 'verificando' | 'por_pagar';
/**
 * `piezas_rechazadas` (no `rechazadas`): esa pestaña **no contiene solicitudes**, contiene
 * **ítems** que no llegaron en NM (`GET /admin/buylist/rejected-items`). Pero `rechazada` es
 * **también** un estado de solicitud —el del vendedor que no respondió la oferta— y ése vive en
 * «Cerradas». Con el nombre a secas, quien buscaba *«las solicitudes que rechacé»* pulsaba aquí y
 * encontraba cartas: misnavegación garantizada, no hipotética (§23.8ac). **«Piezas»** y no
 * «cartas» porque cubre raw, **sellado y gradeadas**.
 */
type M5TabAll = M5OpTab | 'cerradas' | 'piezas_rechazadas';

/**
 * ⚠️ **ASIGNACIÓN TOTAL estado → pestaña. Es el candado de esta pantalla, no una tabla de
 * conveniencia.**
 *
 * El filtro de las pestañas operativas es `filtered.filter(r => m5TabOf(r) === activeTab)`:
 * **un status que no esté en ninguna pestaña no sale en ninguna vista y nadie lo ve nunca.** No
 * falla, no avisa, no rompe un test — simplemente desaparece del back-office. Eso ya pasó: al
 * crecer el enum en cuatro valores (M-46), `ofertada`, `aceptada`, `en_transito` y `expirada`
 * quedaron sin casa mientras las listas de abajo seguían siendo las de tres pestañas.
 *
 * `Record<SellRequestStatus, M5TabAll>` convierte esa desaparición silenciosa en un **error de
 * compilación**: añadir un valor al enum del contrato deja de compilar esta pantalla hasta que
 * alguien decida en qué pestaña vive.
 *
 * ⚠️ Esto NO es una copia del set terminal: es dónde se PINTA cada estado (decisión de UI). Qué
 * solicitudes admiten acciones lo dice el servidor con `isTerminal` — ver `canRejectRequest`.
 *
 * ⚠️ §M5-POR-PAGAR: el mapa es la pestaña POR ESTADO. «Por pagar» no sale de ningún estado, sale del dato
 * `isPayable` del servidor; quien decide la pestaña de una solicitud es `m5TabOf`, no este mapa.
 *
 * ⚠️ Se EXPORTA solo para la comprobación normativa de §23.14.6-3bis (partición total); ninguna
 * otra pantalla lo consume.
 */
export const M5_STATUS_TAB: Record<SellRequestStatus, M5TabAll> = {
  // El pendiente es NUESTRO, y con el reloj de caducidad de 7 días hábiles (D33) corriendo en
  // contra: al vencer, la solicitud caduca sola y al vendedor le llega un «no procederemos» que
  // NADIE decidió. Por eso NO se llama «Por recibir»: ese rótulo describía el modelo viejo —el
  // vendedor mandaba el paquete primero— e inducía a ESPERAR, que es literalmente la conducta
  // que hace que ese correo salga. Aquí no hay nada que recibir (§23.1a, §23.8aa).
  cotizada: 'por_ofertar',
  // v1.51 (M-46): el tramo en que el pendiente NO es nuestro. Los tres son MONITOREO desde esta
  // cola (su respuesta, su decisión de enviar, su paquete); las colas con acción propia —por
  // autorizar, por confirmar envío, guías por cancelar— son vistas aparte (§23.8).
  // ⚠️ `aceptada` NUNCA bajo un rótulo que diga «en camino»: aceptar no mueve nada (criterio 156)
  // y el único estado que significa «un paquete viaja» es `en_transito`. «Con el vendedor» no se
  // puede leer como «hay cartas llegando», que era el riesgo real.
  // ⚠️ Concesión consciente (§23.8ab): en `en_transito` el paquete lo tiene la PAQUETERÍA, no el
  // vendedor. Se acepta porque el fallo caro es el contrario —creer que hay cartas en casa cuando
  // no las hay— y porque la fila desambigua sola: la pestaña agrupa, el BADGE precisa.
  ofertada: 'con_vendedor',
  aceptada: 'con_vendedor',
  en_transito: 'con_vendedor',
  recibida: 'verificando',
  verificacion: 'verificando',
  aprobada: 'verificando',
  // Los CUATRO terminales viven en «Cerradas». `expirada` es el cuarto (criterio 113): sin esta
  // línea una solicitud expirada no aparecía en ninguna pestaña de M5.
  // ⚠️ Aquí es donde vive la solicitud `rechazada` — NO en «Piezas rechazadas» (§23.8ac). El
  // MOTIVO lo pinta la fila con su badge (`RECHAZADA`/`SIN ENVÍO`/`NO PROCEDIÓ`), no la pestaña.
  pagada: 'cerradas',
  rechazada: 'cerradas',
  abandonada: 'cerradas',
  expirada: 'cerradas',
};

/**
 * §M5-POR-PAGAR reglas 1-2 · la ÚNICA decisión de pestaña (lista, contadores y avisos). «Por pagar» ⇔ solicitud viva con
 * `isPayable === true`: lo dice el servidor, aquí no se recalcula. Un estado de «Cerradas» nunca va a «Por pagar».
 * `=== true`: sin el dato se queda en la pestaña de su estado.
 */
export function m5TabOf(req: Pick<AdminBuylistDTO, 'status' | 'isPayable'>): M5TabAll {
  const byStatus = M5_STATUS_TAB[req.status];
  return byStatus !== 'cerradas' && req.isPayable === true ? 'por_pagar' : byStatus;
}

// Orden de las pestañas OPERATIVAS en la barra (sigue el pipeline).
export const M5_OP_TAB_ORDER: M5OpTab[] = ['por_ofertar', 'con_vendedor', 'verificando', 'por_pagar'];
const M5_PAGE_SIZE = 25;

/** Límites del motivo de rechazo (contrato §M5: 3–500 chars; 400 si no cumple). */
const REJECT_REASON_MIN = 3;
const REJECT_REASON_MAX = 500;

/**
 * Fase del ítem rechazado derivada de `now` vs los plazos del SERVER (contrato §M5: la
 * fase no se persiste ni se expone como campo; la deriva el front). Legacy sin fechas
 * (rechazos pre-M-22) → 'unknown'.
 */
type RejectPhase = 'return' | 'abandon' | 'expired' | 'unknown';
function rejectPhase(
  returnDeadlineAt: string | null,
  abandonDeadlineAt: string | null,
  now: number = Date.now(),
): RejectPhase {
  if (!returnDeadlineAt || !abandonDeadlineAt) return 'unknown';
  if (now <= new Date(returnDeadlineAt).getTime()) return 'return';
  if (now <= new Date(abandonDeadlineAt).getTime()) return 'abandon';
  return 'expired';
}

const PHASE_TONE: Record<RejectPhase, 'warning' | 'danger' | 'neutral'> = {
  return: 'warning',
  abandon: 'danger',
  expired: 'neutral',
  unknown: 'neutral',
};

/** Identidad visible del vendedor: nombre + correo (v1.18); cae al UUID si falta el join. */
function sellerLabel(req: Pick<AdminBuylistDTO, 'userId' | 'seller'>): string {
  return req.seller ? `${req.seller.name} · ${req.seller.email}` : req.userId;
}


/** Estados terminales de item: ya no admiten decisión. */
const ITEM_TERMINAL = new Set(['pagada', 'convertida_inventario']);
const BULK_CAUSES: BuylistRejectReasonCode[] = ['condition_mismatch', 'wrong_card', 'not_received', 'other'];

/** Diálogo de rechazo múltiple (§60.5 c): más de 6 cartas ⇒ las 6 primeras + «y {r} más» desplegable. */
const BULK_VISIBLE = 6;

/** `receive` salió bien y `verify` no (§60.5 a): la fila queda en `recibida` con «Iniciar verificación» de respaldo. */
class VerifyStepError extends Error {
  constructor(readonly cause: unknown) {
    super('verify failed after receive');
  }
}

/**
 * ¿Esta carta se puede marcar para «Rechazar seleccionadas»? (§60.5 c · contrato v1.82 §PNL.4). En `verificacion`,
 * ⛔ nunca una `skip` (F-4: no se rechaza lo que no se compró), ni una ya rechazada, ni una terminal. El servidor
 * re-valida bajo candado (todo o nada): esto solo decide QUÉ casillas existen.
 */
export function isBulkRejectable(reqStatus: SellRequestStatus, it: SellItemDTO): boolean {
  return (
    reqStatus === 'verificacion' &&
    it.offerDecision !== 'skip' &&
    !ITEM_TERMINAL.has(it.itemStatus) &&
    it.itemStatus !== 'rechazada'
    // `ajustada` SÍ (con o sin baja pendiente): rechazarla cancela la baja (anexo §3.2, DECISIONES.12).
  );
}

/**
 * La barra «Bruto − Envío = Se deposita» es fija abajo y, con la línea del alza, crece: desplaza lo justo para que el aviso
 * (y el botón que va encima) quede entero por encima de ella. Sin barra, solo lo mete en pantalla.
 * ⛔ No fiarlo a `scroll-margin-bottom` + `block: 'nearest'`: el Chromium 141 de la CI no movía la página cuando el aviso ya
 * estaba dentro de la ventana (aunque debajo de la barra). Se mide y se desplaza a mano.
 */
function revealAboveBar(notice: HTMLElement | null, payoutBar: HTMLElement | null | undefined) {
  if (!notice) return;
  notice.scrollIntoView?.({ block: 'nearest' });
  const bar = payoutBar?.getBoundingClientRect();
  if (!bar?.height) return;
  const covered = notice.getBoundingClientRect().bottom + 8 - bar.top;
  if (covered > 0) window.scrollBy(0, covered);
}

export function M5View() {
  const t = useTranslations('admin.m5');
  const tModules = useTranslations('admin.modules'); // §37.2: h1 = rótulo del menú
  const tDesk = useTranslations('admin.m5.desk');
  const tf2 = useTranslations('admin.m5.flow.f2');
  const tVerr = useTranslations('admin.m5.flow.f2.version.errors');
  const tItems = useTranslations('admin.m5.items');
  /** La mesa abierta YA cargó bien: solo entonces la mesa sustituye a la lista de cartas (si carga o falla, la lista sigue). */
  const [deskReady, setDeskReady] = useState(false);
  const tCauses = useTranslations('admin.m5.flow.f2.rejectPanel.causes');
  const tm = useTranslations('admin');
  const tc = useTranslations('common');
  const te = useTranslations('error');
  const locale = useLocale() as AppLocale;
  const steps = useBuylistSteps();
  const { isSuperAdmin } = useRole();
  const qc = useQueryClient();
  // ⚠️ Back-office: quien lee es el OPERADOR (DESIGN_SYSTEM §26). Aquí caen `REQUEST_NOT_RECEIVED`
  // y `APPROVED_PRICE_CAP_EXCEEDED` de la mesa de verificación, que **solo** existen de este lado.
  const getError = useStoreCreditError('operator');
  const tRoot = useTranslations();
  // Operativas: TODAS las solicitudes vivas (§M5-VIVAS, `live-requests`); las etapas y el buscador filtran en memoria.
  // 💰 rev BSD-1 (BSD-1.3 punto 4): «solo con alerta en su guía de entrada» ⇒ `?inboundLabelAlert=true` (filtra el
  // SERVIDOR con el mismo `labelAlertOf` de M4). Sin el filtro, la petición es la de siempre.
  const [inboundAlertOnly, setInboundAlertOnly] = useState(false);
  // §FICHA-CLIENTE: `?userId=<id>` (enlace «Abrir en M5» de la ficha de M6) ⇒ solo las solicitudes de ese cliente; se quita con su ✕.
  const urlUserId = useSearchParams()?.get('userId') ?? null;
  const [userFilter, setUserFilter] = useState<string | null>(urlUserId && /^[0-9a-zA-Z-]{1,64}$/.test(urlUserId) ? urlUserId : null);
  const listKey = [...(inboundAlertOnly ? ['admin-buylist', 'inbound-alert'] : ['admin-buylist']), ...(userFilter ? [userFilter] : [])];
  const query = useQuery({
    queryKey: listKey,
    queryFn: () =>
      readLiveRequests({
        ...(inboundAlertOnly ? { inboundLabelAlert: true } : {}),
        ...(userFilter ? { userId: userFilter } : {}),
      }),
  });

  // Feedback de la última acción, anclado a SU solicitud (éxito o mensaje real del backend).
  // `final` (§60.14, F-33): la carta ya no admite decisiones (`409 CONFLICT {reason:'ITEM_FINAL'}`). No es un fallo de
  // la aplicación ⇒ `role="status"` y variante `warning`, con el foco en el aviso (el botón que abrió el diálogo
  // desaparece al recargar).
  const [feedback, setFeedback] = useState<
    // `pickup`: aviso de «Entregada», que también se pinta en «Piezas rechazadas» (ahí no hay ficha de solicitud).
    { requestId: string; kind: 'success' | 'error' | 'final'; message: string; pickup?: boolean } | null
  >(null);
  const finalNoticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedback?.kind === 'final') finalNoticeRef.current?.focus();
  }, [feedback]);

  // CLABE revelada: SOLO estado local efímero de esta vista (nunca query-cache/estado
  // global) y solo bajo demanda — cada reveal queda auditado server-side (contrato §M5).
  /**
   * Qué solicitud tiene la MESA DE DECISIÓN abierta (§23.6). Una a la vez: la mesa es densa
   * —cinco cifras por línea sobre solicitudes de hasta 40— y dos abiertas a la vez convierten
   * la cola en el «tablero de aeropuerto» que §23.6 existe para evitar.
   */
  const [deskFor, setDeskFor] = useState<string | null>(null);
  /** §M5-VIVAS regla 8: la ÚNICA ficha `aceptada` con «Opciones de guía» abiertas (su detalle es el único que se pide). */
  const [guideOptionsFor, setGuideOptionsFor] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ requestId: string; clabe: string } | null>(null);
  // §CREDITO-TIENDA SC-1: solicitud cuya revelación está esperando el «sí» al aviso.
  const [revealWarn, setRevealWarn] = useState<string | null>(null);

  function refresh() {
    void qc.invalidateQueries({ queryKey: ['admin-buylist'] });
  }
  /**
   * §MESA-VERSION regla 10: una baja hecha con «Por pagar» abierta saca la solicitud de la pestaña y su ficha ya no está
   * para decirlo. Aviso de página, y la pestaña se FIJA (la automática saltaría sola a «Verificando»).
   * `true` = ya se anunció. Se lee la pestaña del momento de la respuesta (ref), no la del clic.
   */
  function announceLoweredFromPayable(requestId: string): boolean {
    if (activeTabRef.current !== 'por_pagar') return false;
    setTab('por_pagar');
    setFeedback(null);
    setPageNotice(t('payableLowered', { id: requestId }));
    setGoVerifying(true);
    setLoweredTick((n) => n + 1);
    refresh();
    return true;
  }
  function ok(requestId: string, message: string) {
    setFeedback({ requestId, kind: 'success', message });
    refresh();
  }
  function fail(requestId: string, error: unknown) {
    setFeedback({ requestId, kind: 'error', message: personaError(error) });
  }
  // §NO-LLEGO-APROBADA regla 7: la pantalla está atrasada respecto al servidor ⇒ aviso `final` y releer las dos consultas.
  function staleNotice(requestId: string, message: string, pickup = false) {
    setFeedback({ requestId, kind: 'final', message, pickup });
    refresh();
    void qc.invalidateQueries({ queryKey: ['admin-buylist-rejected'] });
  }
  /** «Entregada» (los dos `PickupLine`): la carta cambió entre la lectura y el clic. */
  function pickupFailed(requestId: string, error: unknown) {
    const err = asApiError(error);
    if ((err?.status === 409 && err.code === 'CONFLICT') || (err?.status === 422 && err.code === 'VALIDATION_ERROR')) {
      staleNotice(requestId, tf2('pickup.changed'), true);
      return;
    }
    fail(requestId, error);
  }

  /**
   * §M5-S · `409 INVALID_TRANSITION`: el mensaje NO se arma aquí. Lo resuelve el catálogo
   * compartido (`error.INVALID_TRANSITION[_WITH_DETAILS]` + `DETAILED_ERRORS` en `QueryState`),
   * que es donde §26 manda que viva todo el copy de error — esta vista tenía su propia copia con
   * su propio rótulo de estado, y una copia es una cosa más que se desincroniza sin que nada falle
   * (SB-D5/I3). `getError` ya declara audiencia `operator`.
   */

  // --- Recibir / Verificar (contrato POST /admin/buylist/:id/receive|verify) ---
  // §60.5 a · §PNL.4 (REGLA GENERAL: lo más automático posible): en `en_transito` UN clic encadena `receive → verify`,
  // con un solo `loading`. Si `verify` falla tras un `receive` bueno, la fila queda en `recibida` con el «Iniciar
  // verificación» de hoy como respaldo y un aviso en la fila.
  const [verifyFailedFor, setVerifyFailedFor] = useState<string | null>(null);
  const [goVerifying, setGoVerifying] = useState(false);
  const activeTabRef = useRef<M5TabAll | null>(null);
  // Regla 10: quien actuó está abajo, en la ficha que desaparece; el foco lleva al aviso (se ve y sigue el teclado).
  const loweredNoticeRef = useRef<HTMLDivElement>(null);
  const [loweredTick, setLoweredTick] = useState(0);
  useEffect(() => {
    if (loweredTick > 0) loweredNoticeRef.current?.focus();
  }, [loweredTick]);
  // §BUYLIST-PERSONA §1.6: «INE cotejada» por solicitud en persona; sin ella el servidor responde 422 `PERSONA_ID_CHECK_REQUIRED`.
  const [idCheckedFor, setIdCheckedFor] = useState<Record<string, boolean>>({});
  const personaError = usePersonaError();
  const receiveMutation = useMutation({
    mutationFn: async (id: string) => {
      // Solo «INE cotejada» marcada llega aquí desde una solicitud en persona (el botón está apagado sin ella).
      if (idCheckedFor[id] === true) await receiveBuylistRequest(id, { inPerson: true, idChecked: true });
      else await receiveBuylistRequest(id);
      try {
        await verifyBuylistRequest(id);
      } catch (e) {
        throw new VerifyStepError(e);
      }
    },
    onSuccess: (_d, id) => {
      setFeedback(null);
      setVerifyFailedFor(null);
      setPageNotice(t('receiveReview.done', { id }));
      setGoVerifying(true);
      refresh();
    },
    onError: (e, id) => {
      if (e instanceof VerifyStepError) {
        setVerifyFailedFor(id);
        refresh();
      } else fail(id, e);
    },
  });
  const verifyMutation = useMutation({
    mutationFn: (id: string) => verifyBuylistRequest(id),
    onSuccess: (_d, id) => {
      if (verifyFailedFor === id) setVerifyFailedFor(null);
      ok(id, t('feedback.verified'));
    },
    onError: (e, id) => fail(id, e),
  });

  // --- Decisión por carta (contrato PATCH /admin/buylist/items/:itemId/decision) ---
  const [adjustTarget, setAdjustTarget] = useState<{ requestId: string; item: SellItemDTO } | null>(null);
  const [adjustPrice, setAdjustPrice] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  // §BUYLIST-ES F3 (§4.1): idioma recibido por línea (solo lo que el operador tocó; el resto = declarado) y el aviso de «sin precio».
  const [receivedPicks, setReceivedPicks] = useState<Record<string, PartialPick>>({});
  // §MESA-VERSION: `manual` = el servidor dijo que se puede teclear el monto (`manualPriceAllowed`). Cambiar la elección lo borra.
  const [versionIssue, setVersionIssue] = useState<{ itemId: string; text: string; manual: boolean } | null>(null);
  const adjustCents = pesosToCents(adjustPrice);

  // §MESA-ALZA: una sola cifra a la vista. Vale mientras la lista siga siendo la que se leyó (`seenAt`); cualquier otra
  // respuesta, cambiar la elección o recargar la borran. ⛔ La pantalla nunca reenvía sola: confirma un toque.
  const [priceRise, setPriceRise] = useState<PriceRise | null>(null);
  const rise = priceRise && priceRise.seenAt === query.dataUpdatedAt ? priceRise : null;
  const focusRiseFor = useRef<string | null>(null);
  usePressMemory();
  // §MESA-ALZA-TOTAL criterio 13: tras un toque que CONFIRMÓ, «Aprobar» sigue apagado hasta que llegue la lista nueva. Si no,
  // el segundo toque de un doble toque cae en «Aprobar al pactado» con la fila vieja (tras un `adjust`, pisaría su monto).
  const [settling, setSettling] = useState<{ itemId: string; seenAt: number } | null>(null);
  // Criterio 20: se guarda el AVISO cuya casilla se marcó, no la carta: otro `409` es otro aviso y llega sin marcar.
  const [riseRead, setRiseRead] = useState<PriceRise | null>(null);
  const riseNoticeRef = useRef<HTMLDivElement>(null);
  const cardNoticeRef = useRef<HTMLDivElement>(null);
  const payoutBarRefs = useRef(new Map<string, HTMLDivElement>());
  // §MESA-ALZA «409 CONCURRENT_UPDATE»: la línea cuya decisión no se guardó porque cambió; la frase sobrevive a la recarga.
  // `gone`: tras recargar, su fila ya no está a la vista ⇒ se dice arriba de la lista (nunca en los dos sitios).
  // `watch`: falta mirar la fila en la lista nueva. Se mira UNA vez (una salida posterior no es por este 409), y no se
  // mira si quien atiende cambió antes de vista (que ya no se vea es cosa suya).
  const [cardChanged, setCardChanged] = useState<{ itemId: string; seenAt: number; gone: boolean; watch: boolean } | null>(null);
  const cardGoneRef = useRef<HTMLDivElement>(null);
  /** Pestaña, buscador o filtros tocados a mano: la advertencia de arriba se quita y no vuelve. */
  function leaveView() {
    tabPinned.current = false;
    setCardChanged((c) => (!c || c.gone ? null : { ...c, watch: false }));
  }
  /** La pestaña la fijó el 409 «cambió» (no un clic): buscar otro folio la suelta. */
  const tabPinned = useRef(false);
  const focusCardFor = useRef<{ itemId: string; requestId: string } | null>(null);

  // §BUYLIST-FLUJO F2: el panel abierto en la fila (Bajar precio / No aceptar / No llegó); uno a la vez.
  const [reviewPanel, setReviewPanel] = useState<ReviewPanelState | null>(null);

  // --- Rechazo de VARIAS cartas con un motivo y UN correo (§60.5 c · contrato v1.82 §PNL.4) ---
  const [bulkSelected, setBulkSelected] = useState<Record<string, string[]>>({});
  const [bulkTarget, setBulkTarget] = useState<{ requestId: string; itemIds: string[] } | null>(null);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkCause, setBulkCause] = useState<BuylistRejectReasonCode | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkReasonError, setBulkReasonError] = useState<string | null>(null);
  /** Cartas que el servidor dijo NO COMPRADAS en un `422 ITEM_NOT_OFFERED` (se marcan en su fila). */
  const [notOfferedIds, setNotOfferedIds] = useState<Set<string>>(new Set());
  const bulkReasonTrimmed = bulkReason.trim();
  const bulkTextOk = bulkReasonTrimmed.length >= REJECT_REASON_MIN && bulkReasonTrimmed.length <= REJECT_REASON_MAX;
  // Causa obligatoria; el detalle solo es obligatorio con «Otra razón» (anexo §3.2).
  const bulkReasonValid = bulkCause != null && (bulkCause === 'other' ? bulkTextOk : bulkReasonTrimmed === '' || bulkTextOk);
  const bulkReasonRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (bulkTarget) setTimeout(() => bulkReasonRef.current?.focus(), 0);
  }, [bulkTarget]);

  function setSelectedFor(requestId: string, ids: string[]) {
    setBulkSelected((cur) => ({ ...cur, [requestId]: ids }));
  }
  function dropFromSelection(requestId: string, ids: readonly string[]) {
    setBulkSelected((cur) => ({ ...cur, [requestId]: (cur[requestId] ?? []).filter((x) => !ids.includes(x)) }));
  }
  function openBulk(requestId: string, itemIds: string[]) {
    setBulkTarget({ requestId, itemIds });
    setBulkReason('');
    setBulkCause(null);
    setBulkError(null);
    setBulkReasonError(null);
  }
  function closeBulk() {
    setBulkTarget(null);
    setBulkReason('');
    setBulkCause(null);
    setBulkError(null);
    setBulkReasonError(null);
  }
  const bulkMutation = useMutation({
    mutationFn: (vars: { requestId: string; itemIds: string[]; reasonCode: BuylistRejectReasonCode; reason: string }) =>
      rejectBuylistItems(vars.requestId, {
        itemIds: vars.itemIds,
        reasonCode: vars.reasonCode,
        ...(vars.reason ? { reason: vars.reason } : {}),
      }),
    onSuccess: async (res, vars) => {
      const k = vars.itemIds.length;
      closeBulk();
      setSelectedFor(vars.requestId, []);
      void qc.invalidateQueries({ queryKey: ['admin-buylist-rejected'] });
      void qc.invalidateQueries({ queryKey: ['admin-buylist-closed'] });
      // ⛔ La pantalla NO predice «se cerrará»: lo dice la solicitud RECARGADA (regla de auto-transición del servidor).
      await qc.invalidateQueries({ queryKey: ['admin-buylist'] });
      // §M5-VIVAS regla 6: una solicitud cerrada SALE de las vivas. El cierre lo confirma `requestClosed` (§PNL.10.1) o,
      // si no viniera, su ausencia en una lista recargada ENTERA (ni error ni lista que se movió).
      const reload = qc.getQueryState<LiveRequests>(listKey);
      const complete = reload?.status === 'success' && !reload.data?.changed ? reload.data : undefined;
      const gone = complete != null && !complete.data.some((r) => r.id === vars.requestId);
      if (res?.requestClosed === true || (res?.requestClosed == null && gone)) {
        setFeedback(null);
        setGoVerifying(false);
        setPageNotice(`${t('bulkReject.done', { k })} ${t('bulkReject.closed')}`);
      } else setFeedback({ requestId: vars.requestId, kind: 'success', message: t('bulkReject.done', { k }) });
    },
    onError: (e, vars) => {
      const err = asApiError(e);
      const ids = Array.isArray(err?.details?.itemIds) ? (err!.details!.itemIds as unknown[]).filter((x): x is string => typeof x === 'string') : null;
      if (err?.status === 422 && err.code === 'ITEM_NOT_OFFERED' && ids) {
        setNotOfferedIds((cur) => new Set([...cur, ...ids]));
        dropFromSelection(vars.requestId, ids);
        setBulkTarget((cur) => (cur ? { ...cur, itemIds: cur.itemIds.filter((x) => !ids.includes(x)) } : cur));
        setBulkError(t('bulkReject.error.notOffered', { n: ids.length }));
        return;
      }
      if (err?.status === 409 && err.code === 'CONFLICT') {
        refresh();
        if (ids) {
          dropFromSelection(vars.requestId, ids);
          setBulkTarget((cur) => (cur ? { ...cur, itemIds: cur.itemIds.filter((x) => !ids.includes(x)) } : cur));
          setBulkError(t('bulkReject.error.conflictItems', { n: ids.length }));
        } else setBulkError(t('bulkReject.error.closed'));
        return;
      }
      if (err?.status === 404) {
        refresh();
        setBulkError(t('bulkReject.error.notFound'));
        return;
      }
      if (err?.status === 400 && err.details?.field === 'reasonCode') {
        setBulkError(t('bulkReject.error.reasonCode'));
        return;
      }
      if (err?.status === 400 && err.code === 'VALIDATION_ERROR' && err.details?.field !== 'itemIds') {
        setBulkReasonError(t('rejectReasonInvalid'));
        return;
      }
      setBulkError(getError(e));
    },
  });

  const decisionMutation = useMutation({
    mutationFn: (vars: {
      requestId: string;
      itemId: string;
      // El rechazo (siempre con `reasonCode`) vive en `RejectPanel` (§BUYLIST-FLUJO F2b), no aquí.
      decision: 'approve' | 'adjust';
      approvedPriceCents?: number;
      /** §BUYLIST-ES F3 (§4.1): versión recibida que eligió el operador (sin default, §4.7). Con `approve` y `adjust`. */
      received?: ReceivedPick;
      /** §MESA-ALZA: solo al confirmar la cifra que la fila enseña. */
      expectedApprovedCents?: number;
      /** §MESA-ALZA-TOTAL: solo al confirmar pasar el máximo por solicitud (el total que la fila enseña). */
      expectedRequestGrossCents?: number;
      /** La mandó el botón de la fila (no el diálogo «Ajustar»): sus errores se dicen en la fila. */
      fromRow?: boolean;
      /** §MESA-ALZA regla 11: la baja viva que la persona vio al tocar (solo con `approve`, siempre). */
      expectedRevisionProposedAt?: string | null;
    }) =>
      decideBuylistItem(vars.itemId, {
        decision: vars.decision,
        approvedPriceCents: vars.approvedPriceCents,
        ...(vars.expectedApprovedCents != null ? { expectedApprovedCents: vars.expectedApprovedCents } : {}),
        ...(vars.expectedRequestGrossCents != null ? { expectedRequestGrossCents: vars.expectedRequestGrossCents } : {}),
        ...(vars.decision === 'approve' ? { expectedRevisionProposedAt: vars.expectedRevisionProposedAt ?? null } : {}),
        // F4: `receivedProductId` solo si la carta tiene liga que elegir (`undefined` = no aplica; `null` = normal).
        ...receivedPayload(vars.received),
      }),
    onMutate: () => {
      focusCardFor.current = null;
      setCardChanged(null);
    },
    onSuccess: (d, vars) => {
      setPriceRise(null);
      holdAfterConfirm(vars);
      if (vars.decision === 'adjust') closeAdjust();
      setVersionIssue((v) => (v?.itemId === vars.itemId ? null : v));
      // §4.1 (baja): la decisión devuelve la fila `ajustada` y NO aprueba: decide el vendedor en 7 días. Alza o igual ⇒ aprobada.
      const lowered = vars.decision === 'approve' && d?.itemStatus === 'ajustada';
      if (lowered && announceLoweredFromPayable(vars.requestId)) return;
      ok(
        vars.requestId,
        lowered
          ? tf2('version.lowered')
          : vars.decision === 'approve'
            ? t('feedback.approved')
            : t('feedback.adjusted'),
      );
    },
    onError: (e, vars) => {
      // §60.14 (F-33 · FE-BRJ-4, contrato §PNL.10.2): la carta ya es inventario o ya se pagó. Se distingue por
      // `details.reason` ANTES que cualquier otra rama del 409: ⛔ no es `CONFLICT_WITH_DETAILS` (su sujeto es la
      // solicitud) ni `CONCURRENT_UPDATE`. Cierra el diálogo (el motivo tecleado ya no tiene uso), recarga como
      // `refresh()` y pinta el aviso en la fila. `itemStatus` solo elige la rama del `select`; desconocido ⇒ la base.
      const err = asApiError(e);
      setPriceRise(null);
      const next = priceRiseFrom(e, {
        requestId: vars.requestId,
        itemId: vars.itemId,
        seenAt: query.dataUpdatedAt,
        decision: vars.decision,
        fromRow: vars.fromRow === true,
        approvedPriceCents: vars.approvedPriceCents,
        received: vars.received,
      });
      // Con aviso nuevo manda el aviso; sin él (cambió la carta u otro error), la fila espera a la lista.
      if (!next) holdAfterConfirm(vars);
      if (next) {
        if (vars.decision === 'adjust') closeAdjust();
        setVersionIssue((v) => (v?.itemId === vars.itemId ? null : v));
        setFeedback(null);
        focusRiseFor.current = next.itemId;
        setPriceRise(next);
        return;
      }
      if (err?.status === 409 && err.code === 'PICKUP_ALREADY_DONE') {
        if (vars.decision === 'adjust') closeAdjust();
        staleNotice(vars.requestId, tf2('pickup.alreadyDone'));
        return;
      }
      // §MESA-ALZA: la carta cambió mientras se miraba. Recargar y decirlo en la fila. ⛔ Nunca se reenvía solo.
      if (err?.status === 409 && err.code === 'CONFLICT' && err.details?.reason === 'CONCURRENT_UPDATE') {
        if (vars.decision === 'adjust') closeAdjust();
        setVersionIssue((v) => (v?.itemId === vars.itemId ? null : v));
        setFeedback(null);
        setCardChanged({ itemId: vars.itemId, seenAt: query.dataUpdatedAt, gone: false, watch: true });
        // La pestaña se fija: la automática saltaría sola a otra al vaciarse ésta.
        if (tab === null) tabPinned.current = true;
        setTab(activeTabRef.current);
        focusCardFor.current = { itemId: vars.itemId, requestId: vars.requestId };
        refresh();
        return;
      }
      if (err?.status === 409 && err.code === 'CONFLICT' && err.details?.reason === 'ITEM_FINAL') {
        if (vars.decision === 'adjust') closeAdjust();
        refresh();
        const itemStatus = err.details.itemStatus;
        setFeedback({
          requestId: vars.requestId,
          kind: 'final',
          message:
            // §MESA-VERSION 8h: rechazada por otra causa y lo llegado vale menos. No es inventario ni está pagada.
            itemStatus === 'rechazada'
              ? tf2('version.itemFinalRejected')
              : typeof itemStatus === 'string' && ITEM_TERMINAL.has(itemStatus)
                ? te('CONFLICT_ITEM_FINAL_WITH_DETAILS', { itemStatus })
                : te('CONFLICT_ITEM_FINAL'),
        });
        return;
      }
      // El ajuste/rechazo muestran el error DENTRO de su modal (p. ej. 422
      // APPROVED_PRICE_CAP_EXCEEDED o el 400 VALIDATION_ERROR del motivo).
      // §BUYLIST-ES F3: 422 de versión. `VERSION_PRICE_UNAVAILABLE` ⇒ aviso en la fila con «Carta distinta»; los demás, texto claro.
      const vText = versionErrorText(e, tVerr, locale);
      // 409 `VERSION_NOT_CONFIRMED` (§4.7): se reabre el selector de esa línea (sin confirmar) con el aviso.
      if (versionErrorCode(e) === 'VERSION_NOT_CONFIRMED') {
        setReceivedPicks((p) => {
          const { [vars.itemId]: _gone, ...rest } = p;
          void _gone;
          return rest;
        });
      }
      if (versionErrorCode(e) === 'VERSION_PRICE_UNAVAILABLE') {
        // §MESA-VERSION «Señales (a)»: solo aprobar da la marca, y solo `=== true`; sin ella, todo como antes.
        const manual = vars.decision === 'approve' && err?.details?.manualPriceAllowed === true;
        setVersionIssue({ itemId: vars.itemId, text: manual ? tVerr('unavailableManual') : (vText ?? ''), manual });
        return;
      }
      if (vars.decision === 'adjust' && !vars.fromRow) setAdjustError(vText ?? getError(e));
      else if (vText) setFeedback({ requestId: vars.requestId, kind: 'error', message: vText });
      else fail(vars.requestId, e);
    },
  });

  function holdAfterConfirm(vars: { itemId: string; expectedApprovedCents?: number }) {
    if (vars.expectedApprovedCents == null) return;
    setSettling({ itemId: vars.itemId, seenAt: query.dataUpdatedAt });
    void query.refetch();
  }

  // §MESA-ALZA: con la respuesta ya puesta el foco va al aviso (el botón queda apagado: por el tope, o hasta marcar la
  // casilla). Y el aviso queda por encima de la barra, que acaba de crecer (`revealAboveBar`).
  useEffect(() => {
    const id = focusRiseFor.current;
    if (!id || decisionMutation.isPending || rise?.itemId !== id) return;
    focusRiseFor.current = null;
    const notice = riseNoticeRef.current;
    notice?.focus({ preventScroll: true });
    revealAboveBar(notice, payoutBarRefs.current.get(rise.requestId));
  }, [rise, decisionMutation.isPending]);

  // §NO-LLEGO-APROBADA regla 8: «Quitar de la cuenta» = rechazo `other` de la carta ya devuelta. El motivo es dato que viaja al
  // servidor (el texto del contrato), no copy de la pantalla: no cambia con el idioma del operador.
  const removeReturnedMutation = useMutation({
    mutationFn: (vars: { requestId: string; itemId: string; cardName: string }) =>
      decideBuylistItem(vars.itemId, { decision: 'reject', reasonCode: 'other', reason: 'Carta ya devuelta al vendedor' }),
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['admin-buylist-rejected'] });
      ok(vars.requestId, tf2('pickup.removed', { card: vars.cardName }));
    },
    onError: (e, vars) => {
      refresh();
      fail(vars.requestId, e);
    },
  });

  function openAdjust(requestId: string, item: SellItemDTO) {
    setAdjustTarget({ requestId, item });
    setAdjustPrice(item.quotedPriceCents != null ? String(item.quotedPriceCents / 100) : '');
    setAdjustError(null);
  }
  function closeAdjust() {
    setAdjustTarget(null);
    setAdjustPrice('');
    setAdjustError(null);
  }

  // --- Cierre explícito de la solicitud (contrato §M5 · POST /admin/buylist/:id/reject, v1.24) ---
  // Cierra a `rechazada` una solicitud atorada cuyos ítems YA están todos rechazados (bug P-4).
  // Confirmación destructiva en modal (DESIGN_SYSTEM §7.6: «rechazar buylist»); `reason` opcional.
  const [rejectRequestTarget, setRejectRequestTarget] = useState<AdminBuylistDTO | null>(null);
  const [rejectRequestReason, setRejectRequestReason] = useState('');
  const [rejectRequestError, setRejectRequestError] = useState<string | null>(null);
  const rejectRequestMutation = useMutation({
    mutationFn: (vars: { requestId: string; reason?: string }) =>
      rejectBuylistRequest(vars.requestId, { reason: vars.reason }),
    onSuccess: (_d, vars) => {
      closeRejectRequest();
      // Tras cerrar, la solicitud cae en la pestaña «Cerradas» (status `rechazada`).
      ok(vars.requestId, t('feedback.requestRejected'));
    },
    // El 422 REQUEST_HAS_NON_REJECTED_ITEMS (quedan ítems vivos) se muestra DENTRO del modal.
    onError: (e) => setRejectRequestError(getError(e)),
  });
  function openRejectRequest(req: AdminBuylistDTO) {
    setRejectRequestTarget(req);
    setRejectRequestReason('');
    setRejectRequestError(null);
  }
  function closeRejectRequest() {
    setRejectRequestTarget(null);
    setRejectRequestReason('');
    setRejectRequestError(null);
  }

  // --- «Declinar ahora» (D39 · POST /admin/buylist/:id/decline) y «Cancelar la oferta» (POST …/offer/cancel) ---
  // DESIGN_SYSTEM §25.8: acción `secondary` de la ficha `cotizada`, con confirmación §7.6 porque es TERMINAL y
  // manda el correo 4. Los dos roles (el operador ya tenía este poder por omisión: dejarla caducar). El motivo es
  // INTERNO (0–500, bitácora) y ⛔ nunca llega al vendedor. «Cancelar la oferta» es la puerta de una `ofertada`
  // (contrato, tabla «Qué ofrece M5 en cada estado»): una `ofertada` NO se declina — primero se cancela.
  const [closeAction, setCloseAction] = useState<{ kind: 'decline' | 'cancelOffer'; requestId: string } | null>(null);
  const [closeReason, setCloseReason] = useState('');
  const [closeError, setCloseError] = useState<string | null>(null);
  /** Aviso a nivel de página: tras declinar, la solicitud SALE de su pestaña y su ficha ya no está para anclarlo. */
  const [pageNotice, setPageNotice] = useState<string | null>(null);
  const [confirmTicks, setConfirmTicks] = useState<Record<string, number>>({});
  const closeReasonTooLong = closeReason.trim().length > REJECT_REASON_MAX;
  const closeMutation = useMutation({
    mutationFn: (vars: { kind: 'decline' | 'cancelOffer'; requestId: string; reason: string }) =>
      vars.kind === 'decline'
        ? declineBuylistRequest(vars.requestId, { reason: vars.reason })
        : cancelBuylistOffer(vars.requestId, { reason: vars.reason }),
    onSuccess: (_d, vars) => {
      closeCloseAction();
      void qc.invalidateQueries({ queryKey: ['admin-buylist'] });
      void qc.invalidateQueries({ queryKey: ['admin-buylist-closed'] });
      // Declinar anula la oferta `pending_authorization` viva; las dos cambian «vendedores con solicitudes vivas».
      void qc.invalidateQueries({ queryKey: ['buylist-pending-auth'] });
      void qc.invalidateQueries({ queryKey: ['buylist-live-sellers'] });
      setFeedback(null);
      setGoVerifying(false);
      setPageNotice(
        vars.kind === 'decline'
          ? tDesk('decline.done', { id: vars.requestId })
          : tDesk('cancelOffer.done', { id: vars.requestId }),
      );
      if (deskFor === vars.requestId) setDeskFor(null);
    },
    // `409 DECLINE_NOT_ALLOWED` / `409 OFFER_NOT_CANCELLABLE`: dentro del diálogo, con su copy de `error.*`.
    onError: (e) => setCloseError(getError(e)),
  });
  function openCloseAction(kind: 'decline' | 'cancelOffer', requestId: string) {
    setCloseAction({ kind, requestId });
    setCloseReason('');
    setCloseError(null);
  }
  function closeCloseAction() {
    setCloseAction(null);
    setCloseReason('');
    setCloseError(null);
  }

  // --- Conversión a inventario (contrato POST .../convert-to-inventory) ---
  const convertMutation = useMutation({
    mutationFn: (vars: { requestId: string; itemId: string }) =>
      convertBuylistItemToInventory(vars.itemId),
    onSuccess: (d, vars) => {
      // IMP-B: la conversión puede dispararse desde la pestaña «Cerradas» (solicitud
      // pagada, ítem `aprobada`) → invalida también esa query para que el ítem se
      // repinte como `convertida_inventario` sin recargar la página.
      void qc.invalidateQueries({ queryKey: ['admin-buylist-closed'] });
      ok(
        vars.requestId,
        d.alreadyConverted
          ? t('feedback.alreadyConverted')
          : t('feedback.converted', { folio: d.folio ?? d.inventoryItemId ?? '' }),
      );
    },
    onError: (e, vars) => fail(vars.requestId, e),
  });

  // --- Reveal de CLABE (contrato GET .../reveal-clabe · super_admin, auditado) ---
  // Mutation (no query): la CLABE en claro no debe quedar en el cache de react-query.
  const revealMutation = useMutation({
    mutationFn: (id: string) => revealBuylistClabe(id),
    onSuccess: (d, id) => {
      setRevealed({ requestId: id, clabe: d.clabe });
      setFeedback(null);
    },
    onError: (e, id) => fail(id, e),
  });

  // --- Pago SPEI (§BUYLIST-FLUJO F1a): el modal de un paso vive en `SpeiPayModal` (referencia, CLABE, 409/422) ---
  const [payTarget, setPayTarget] = useState<string | null>(null);
  function openPay(requestId: string) {
    setPayTarget(requestId);
  }
  function closePay() {
    setPayTarget(null);
  }
  const [creditTarget, setCreditTarget] = useState<string | null>(null);
  const tCredit = useTranslations('storeCredit.admin');

  // --- Pestañas por etapa + buscador (folio/vendedor) ---
  const [tab, setTab] = useState<M5TabAll | null>(null);
  const [search, setSearch] = useState('');
  const all = query.data?.data ?? [];
  const searchTerm = search.trim().toLowerCase();
  // Buscador global por folio o vendedor —id, nombre o correo— (clave i18n `admin.searchGlobal`).
  // En las pestañas OPERATIVAS filtra client-side; en «Cerradas» alimenta el `q` server-side.
  const filtered =
    searchTerm === ''
      ? all
      : all.filter(
          (r) =>
            r.id.toLowerCase().includes(searchTerm) ||
            r.userId.toLowerCase().includes(searchTerm) ||
            (r.seller?.name.toLowerCase().includes(searchTerm) ?? false) ||
            (r.seller?.email.toLowerCase().includes(searchTerm) ?? false),
        );
  const counts = Object.fromEntries(
    M5_OP_TAB_ORDER.map((key) => [key, filtered.filter((r) => m5TabOf(r) === key).length]),
  ) as Record<M5OpTab, number>;
  // Etapa activa: la elegida por el operador o, por defecto, la primera con solicitudes.
  const firstNonEmpty = M5_OP_TAB_ORDER.find((key) => counts[key] > 0) ?? M5_OP_TAB_ORDER[0];
  const activeTab: M5TabAll = tab ?? firstNonEmpty;
  activeTabRef.current = activeTab;
  const visible = filtered.filter((r) => m5TabOf(r) === activeTab);
  // §M5-POR-PAGAR regla 5: una en revisión SIN el dato no está en «Por pagar» y ahí se avisa (el buscador no lo calla).
  const payUnconfirmed = all.some(
    (r) => (r.status === 'verificacion' || r.status === 'aprobada') && typeof r.isPayable !== 'boolean',
  );
  // Regla 6: las que se veían en «Verificando» y, tras recargar la MISMA lista, pasaron a «Por pagar». Si la pestaña era
  // la automática se fija en «Verificando»: el aviso ofrece ir, la pantalla no salta sola.
  const [readyIds, setReadyIds] = useState<string[]>([]);
  const listId = JSON.stringify(listKey);
  const verifyingNow = activeTab === 'verificando' ? visible.map((r) => r.id).join(' ') : '';
  const seenRef = useRef<{ list: string; data: typeof query.data; verifying: string }>();
  useEffect(() => {
    const prev = seenRef.current;
    seenRef.current = { list: listId, data: query.data, verifying: verifyingNow };
    if (!query.data || !prev || prev.list !== listId || prev.data === query.data) return;
    const seen = prev.verifying.split(' ');
    const ready = query.data.data.filter((r) => seen.includes(r.id) && m5TabOf(r) === 'por_pagar');
    if (ready.length === 0) return;
    setReadyIds((ids) => [...new Set([...ids, ...ready.map((r) => r.id)])]);
    setTab('verificando');
  }, [listId, query.data, verifyingNow]);
  // Se deja de anunciar la que ya no está en «Por pagar» (se pagó o cambió).
  // §NO-LLEGO-APROBADA regla 8: con una carta ya devuelta que aún suma tampoco se anuncia como lista.
  const readyNow = readyIds.filter((id) => all.some((r) => r.id === id && m5TabOf(r) === 'por_pagar' && !r.items.some(isReturnedRow)));
  // §MESA-ALZA: solo se decide con la lista NUEVA (`dataUpdatedAt` distinto del que había al fallar).
  const changedRowInView = cardChanged !== null && visible.some((r) => r.items.some((it) => it.id === cardChanged.itemId));
  const cardRowDue = cardChanged !== null && cardChanged.watch && query.dataUpdatedAt !== cardChanged.seenAt;
  useEffect(() => {
    if (cardRowDue) setCardChanged((c) => (c ? { ...c, watch: false, gone: !changedRowInView } : c));
  }, [cardRowDue, changedRowInView]);
  // La carta cambió y su fila sigue a la vista: con la lista ya nueva, el foco va a su aviso (si no se movió a otro sitio).
  const cardNoticeDue = cardChanged !== null && !cardChanged.watch && !cardChanged.gone;
  useEffect(() => {
    const due = focusCardFor.current;
    if (!due || !cardNoticeDue) return;
    focusCardFor.current = null;
    // En el navegador el botón tocado puede seguir con el foco: eso no cuenta como haberse movido.
    const active = document.activeElement;
    if (active && active !== document.body && !active.matches(`[data-testid="f2-approve-${due.itemId}"]`)) return;
    const notice = cardNoticeRef.current;
    notice?.focus({ preventScroll: true });
    revealAboveBar(notice, payoutBarRefs.current.get(due.requestId));
  }, [cardNoticeDue]);
  // El botón que se tocó desapareció con la fila: el foco va al aviso.
  const cardGone = cardChanged?.gone === true;
  useEffect(() => {
    if (cardGone) cardGoneRef.current?.focus();
  }, [cardGone]);
  // Cambiar de pestaña cierra la ficha abierta: volver a pintar «Con el vendedor» no pide ningún detalle.
  useEffect(() => setGuideOptionsFor(null), [activeTab]);

  // --- Pestaña «Cerradas» (v1.25-buylist-orders-pagination · GET /admin/buylist server-side) ---
  // Query dedicada y paginada (mismo patrón que «Piezas rechazadas»): pide `status` CSV + filtros
  // (fecha/monto) + `q` (del buscador global). Solo se pide al abrir la pestaña.
  const [closedPage, setClosedPage] = useState(1);
  const [closedFrom, setClosedFrom] = useState('');
  const [closedTo, setClosedTo] = useState('');
  const [closedMinPesos, setClosedMinPesos] = useState('');
  const [closedMaxPesos, setClosedMaxPesos] = useState('');
  // Debounce (P-5): el filtrado client-side de las pestañas OPERATIVAS sigue usando el `search`
  // inmediato (arriba), pero lo que alimenta la RED de «Cerradas» (buscador global + montos) sólo
  // entra por su VALOR DEBOUNCED, para no disparar un fetch por pulsación. Las fechas no se debouncean.
  const debouncedClosedSearch = useDebouncedValue(search);
  const debouncedClosedMinPesos = useDebouncedValue(closedMinPesos);
  const debouncedClosedMaxPesos = useDebouncedValue(closedMaxPesos);
  const closedMinCents = pesosToCents(debouncedClosedMinPesos);
  const closedMaxCents = pesosToCents(debouncedClosedMaxPesos);
  // El buscador global alimenta `q` server-side cuando la pestaña activa es «Cerradas».
  const closedQ = debouncedClosedSearch.trim() === '' ? undefined : debouncedClosedSearch.trim();
  const closedFilters = {
    // ⚠️ v1.51.8 (BL-18) — **`live: false`, NO un CSV que enumere los cuatro terminales.**
    // Aquí sobrevivía la última copia de esa enumeración en el cliente, después de haberla
    // retirado de los otros cinco sitios. El servidor filtra **por exclusión** sobre su propio set
    // terminal (criterio 129), así que **un terminal nuevo entra a esta pestaña solo**: sin tocar
    // este archivo, sin tocar el endpoint y sin que nadie tenga que acordarse.
    live: false,
    page: closedPage,
    pageSize: M5_PAGE_SIZE,
    q: closedQ,
    from: closedFrom || undefined,
    to: closedTo || undefined,
    minCents: closedMinCents ?? undefined,
    maxCents: closedMaxCents ?? undefined,
    userId: userFilter ?? undefined,
  };
  const closedQuery = useQuery({
    queryKey: [
      'admin-buylist-closed',
      closedPage,
      closedQ ?? '',
      closedFrom,
      closedTo,
      closedMinCents ?? '',
      closedMaxCents ?? '',
      userFilter ?? '',
    ],
    queryFn: () => getAdminBuylist(closedFilters),
    enabled: activeTab === 'cerradas',
  });
  const closedTotalPages =
    closedQuery.data && closedQuery.data.pageSize > 0
      ? Math.max(1, Math.ceil(closedQuery.data.total / closedQuery.data.pageSize))
      : 1;
  // Cualquier cambio de filtro vuelve a la página 1 (evita quedar en una página inexistente).
  function resetClosedPage() {
    setClosedPage(1);
  }

  // --- Pestaña «Piezas rechazadas» (contrato §M5 · GET /admin/buylist/rejected-items) ---
  // Query aparte (transversal a solicitudes), paginada server-side; solo se pide al abrirla.
  const [rejectedPage, setRejectedPage] = useState(1);
  const rejectedQuery = useQuery({
    queryKey: ['admin-buylist-rejected', rejectedPage],
    queryFn: () => getAdminRejectedBuylistItems({ page: rejectedPage }),
    enabled: activeTab === 'piezas_rechazadas',
  });
  const rejectedTotalPages =
    rejectedQuery.data && rejectedQuery.data.pageSize > 0
      ? Math.max(1, Math.ceil(rejectedQuery.data.total / rejectedQuery.data.pageSize))
      : 1;

  /** Salta desde una fila rechazada a su solicitud (folio al buscador, etapa automática). */
  function jumpToRequest(sellRequestId: string) {
    leaveView();
    setSearch(sellRequestId);
    setTab(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h1 font-bold">{tModules('m5')}</h1>
      <p className="text-sm text-muted">{t('cherryPick')}</p>
      {userFilter && (
        <p className="flex items-center gap-1 text-sm text-text" data-testid="m5-user-filter">
          {t('userFilter')}
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('userFilterRemove')}
            onClick={() => {
              leaveView();
              setUserFilter(null);
            }}
          >
            ✕
          </Button>
        </p>
      )}
      {pageNotice && (
        <div
          ref={loweredNoticeRef}
          tabIndex={-1}
          className="focus-visible:shadow-focus focus-visible:outline-none"
          data-testid="m5-page-notice"
        >
          <Banner variant="success" role="status">
            {pageNotice}
            {goVerifying && (
              <>
                {' '}
                <button
                  type="button"
                  className="underline underline-offset-4 hover:text-accent"
                  onClick={() => {
                    leaveView();
                    setTab('verificando');
                    setGoVerifying(false);
                  }}
                >
                  {t('receiveReview.goVerifying')}
                </button>
              </>
            )}
          </Banner>
        </div>
      )}

      {readyNow.length > 0 && (
        <div data-testid="m5-ready-notice">
          <Banner variant="success" role="status">
            {readyNow.map((id) => `${t('readyToPay.notice', { id })} `)}
            <button
              type="button"
              className="underline underline-offset-4 hover:text-accent"
              onClick={() => {
                leaveView();
                setTab('por_pagar');
                setReadyIds([]);
              }}
            >
              {t('readyToPay.go')}
            </button>
          </Banner>
        </div>
      )}

      {/* Buscador por folio/usuario (clave i18n admin.searchGlobal) */}
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-text" data-testid="m5-inbound-alert-filter">
        <input
          type="checkbox"
          className="h-5 w-5 accent-text"
          checked={inboundAlertOnly}
          onChange={(e) => {
            leaveView();
            setInboundAlertOnly(e.target.checked);
            setTab(null);
          }}
        />
        {t('inbound.alertFilter')}
      </label>
      <div className="max-w-sm">
        <Input
          label={t('searchLabel')}
          value={search}
          onChange={(e) => {
            const wasPinned = tabPinned.current;
            leaveView();
            if (wasPinned) setTab(null);
            setSearch(e.target.value);
          }}
          placeholder={tm('searchGlobal')}
        />
      </div>

      {/* Las CUATRO colas del ciclo (§23.8). Son vistas con ACCIÓN PROPIA y por eso viven fuera de
          las pestañas de etapa: éstas particionan `SellRequestStatus`, aquéllas contestan un
          pendiente NUESTRO que, si nadie mira, cuesta dinero o cuesta una venta. */}
      <BuylistCycleQueues isSuperAdmin={isSuperAdmin} onOpenRequest={jumpToRequest} />

      {/* Pestañas por etapa: cada operativa muestra el conteo de solicitudes en esa etapa.
          «Cerradas» (v1.25) y «Piezas rechazadas» (v1.18) son transversales, server-side paginadas; su
          conteo es el `total` del query dedicado (solo tras cargar). */}
      <div role="tablist" aria-label={t('title')} className="flex flex-wrap gap-1 border-b border-border">
        {M5_OP_TAB_ORDER.map((key) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={activeTab === key}
            onClick={() => {
              leaveView();
              setTab(key);
            }}
            className={cn(
              '-mb-px flex items-center gap-2 px-3 py-2 text-sm font-medium focus-visible:shadow-focus focus-visible:outline-none',
              activeTab === key ? 'border-b-2 border-primary text-text' : 'text-muted hover:text-text',
            )}
          >
            {t(`tabs.${key}`)}
            {query.data && !query.isError && <span className="tabular text-xs text-muted">{counts[key]}</span>}
          </button>
        ))}
        <button
          role="tab"
          type="button"
          aria-selected={activeTab === 'cerradas'}
          onClick={() => {
            leaveView();
            setTab('cerradas');
          }}
          className={cn(
            '-mb-px flex items-center gap-2 px-3 py-2 text-sm font-medium focus-visible:shadow-focus focus-visible:outline-none',
            activeTab === 'cerradas' ? 'border-b-2 border-primary text-text' : 'text-muted hover:text-text',
          )}
        >
          {t('tabs.cerradas')}
          {closedQuery.data && (
            <span className="tabular text-xs text-muted">{closedQuery.data.total}</span>
          )}
        </button>
        <button
          role="tab"
          type="button"
          aria-selected={activeTab === 'piezas_rechazadas'}
          onClick={() => {
            leaveView();
            setTab('piezas_rechazadas');
          }}
          className={cn(
            '-mb-px flex items-center gap-2 px-3 py-2 text-sm font-medium focus-visible:shadow-focus focus-visible:outline-none',
            activeTab === 'piezas_rechazadas' ? 'border-b-2 border-primary text-text' : 'text-muted hover:text-text',
          )}
        >
          {t('tabs.piezas_rechazadas')}
          {rejectedQuery.data && (
            <span className="tabular text-xs text-muted">{rejectedQuery.data.total}</span>
          )}
        </button>
      </div>

      {cardGone && (
        <div
          ref={cardGoneRef}
          tabIndex={-1}
          className="focus-visible:shadow-focus focus-visible:outline-none"
          data-testid="m5-card-changed-gone"
        >
          <Banner variant="warning" role="alert">
            {tf2('revise.errors.cardChangedGone')}
          </Banner>
        </div>
      )}

      {activeTab === 'piezas_rechazadas' ? (
        <QueryState
          isLoading={rejectedQuery.isLoading}
          isError={rejectedQuery.isError}
          error={rejectedQuery.error}
          onRetry={() => rejectedQuery.refetch()}
        >
          {rejectedQuery.data && (
            <div className="flex flex-col gap-4">
              {/* PROJECT criterio 16 / contrato §M5: una carta rechazada (no-NM) JAMÁS se
                  convierte a inventario vendible → esta pestaña no ofrece esa acción. */}
              <p className="text-xs text-muted">{t('rejected.intro')}</p>
              {/* §NO-LLEGO-APROBADA regla 7: a nivel de pestaña, porque al releer la fila puede salir de la lista. */}
              {feedback?.kind === 'final' && feedback.pickup && (
                <div ref={finalNoticeRef} tabIndex={-1} className="focus-visible:shadow-focus focus-visible:outline-none">
                  <Banner variant="warning" role="status">
                    {feedback.message}
                  </Banner>
                </div>
              )}
              {rejectedQuery.data.data.length === 0 ? (
                <EmptyState title={t('rejected.empty')} />
              ) : (
                <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface px-4">
                  {rejectedQuery.data.data.map((row) => {
                    const phase = rejectPhase(row.returnDeadlineAt, row.abandonDeadlineAt);
                    return (
                      <div key={row.id} className="flex flex-col gap-2 py-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <CardImage src={row.card.imageSmallUrl} alt={row.card.name} className="w-10 shrink-0" />
                          <span className="text-sm font-medium" lang="en">
                            {row.card.name}
                          </span>
                          <span className="text-xs text-muted" lang="en">
                            {row.card.setName} · #{row.card.number}
                          </span>
                          <FinishBadge finish={row.finish} productType={row.productType} />
                          {/* La cotización original NO se paga: fuera del total (tachada). */}
                          {row.quotedPriceCents != null && (
                            <span className="tabular text-xs text-muted line-through">
                              {formatMoneyCents(row.quotedPriceCents, locale)}
                            </span>
                          )}
                          <Badge tone={PHASE_TONE[phase]} shape="outline">
                            {t(`rejected.phase.${phase}`)}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                          {/* Vendedor legible (nombre + correo); UUID relegado al tooltip. */}
                          <Link
                            href={{ pathname: '/admin/m6', query: { user: row.seller?.id ?? '' } }}
                            title={row.seller?.id}
                            aria-label={t('sellerLink', { id: row.seller?.name ?? row.seller?.id ?? '' })}
                            className="underline-offset-2 hover:text-text hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                          >
                            {t('seller')}: {row.seller ? `${row.seller.name} · ${row.seller.email}` : '—'}
                          </Link>
                          <span>
                            {t('rejected.rejectedAtLabel')}:{' '}
                            <span className="tabular">{row.rejectedAt ? formatDate(row.rejectedAt, locale) : '—'}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => jumpToRequest(row.sellRequestId)}
                            className="tabular underline-offset-2 hover:text-text hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                          >
                            {t('rejected.viewRequest', { id: row.sellRequestId })}
                          </button>
                        </div>
                        {row.reason && (
                          <p className="text-sm">
                            <span className="text-muted">{t('rejected.reasonLabel')}:</span> {row.reason}
                          </p>
                        )}
                        {/* Plazos del server (7d devolución a costo del usuario / 30d abandono). */}
                        {row.returnDeadlineAt && row.abandonDeadlineAt ? (
                          <p className="text-xs text-muted">
                            {t('rejected.returnUntil', { date: formatDate(row.returnDeadlineAt, locale) })}
                            {' · '}
                            {t('rejected.abandonAt', { date: formatDate(row.abandonDeadlineAt, locale) })}
                          </p>
                        ) : (
                          <p className="text-xs text-muted">{t('rejected.noDeadlines')}</p>
                        )}
                        <PickupLine
                          itemId={row.id}
                          cardName={row.card.name}
                          pickup={row.pickup}
                          onDone={(msg) => {
                            void qc.invalidateQueries({ queryKey: ['admin-buylist-rejected'] });
                            ok(row.sellRequestId, msg);
                          }}
                          onError={(e) => pickupFailed(row.sellRequestId, e)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
              {/* Paginación simple server-side (page/pageSize/total del contrato). */}
              {rejectedTotalPages > 1 && (
                <div className="flex items-center gap-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={rejectedPage <= 1}
                    onClick={() => setRejectedPage((p) => Math.max(1, p - 1))}
                  >
                    {t('rejected.prev')}
                  </Button>
                  <span className="tabular text-xs text-muted">
                    {t('rejected.pageInfo', { page: rejectedQuery.data.page, totalPages: rejectedTotalPages })}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={rejectedPage >= rejectedTotalPages}
                    onClick={() => setRejectedPage((p) => p + 1)}
                  >
                    {t('rejected.next')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </QueryState>
      ) : activeTab === 'cerradas' ? (
        <div className="flex flex-col gap-4">
          {/* Filtros server-side de «Cerradas» (v1.25). El buscador global de arriba alimenta `q`. */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <Input
                label={t('filters.dateFrom')}
                type="date"
                value={closedFrom}
                onChange={(e) => {
                  setClosedFrom(e.target.value);
                  resetClosedPage();
                }}
              />
            </div>
            <div className="w-40">
              <Input
                label={t('filters.dateTo')}
                type="date"
                value={closedTo}
                onChange={(e) => {
                  setClosedTo(e.target.value);
                  resetClosedPage();
                }}
              />
            </div>
            <div className="w-32">
              <Input
                label={t('filters.minAmount')}
                type="text"
                inputMode="decimal"
                prefix="MX$"
                value={closedMinPesos}
                onChange={(e) => {
                  setClosedMinPesos(e.target.value);
                  resetClosedPage();
                }}
              />
            </div>
            <div className="w-32">
              <Input
                label={t('filters.maxAmount')}
                type="text"
                inputMode="decimal"
                prefix="MX$"
                value={closedMaxPesos}
                onChange={(e) => {
                  setClosedMaxPesos(e.target.value);
                  resetClosedPage();
                }}
              />
            </div>
          </div>

          <QueryState
            isLoading={closedQuery.isLoading}
            isError={closedQuery.isError}
            error={closedQuery.error}
            onRetry={() => closedQuery.refetch()}
          >
            {closedQuery.data &&
              (closedQuery.data.data.length === 0 ? (
                <EmptyState title={t('closed.empty')} />
              ) : (
                <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface px-4">
                  {closedQuery.data.data.map((req) => (
                    <div key={req.id} data-testid={`m5-closed-${req.id}`} className="flex flex-col gap-2 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tabular text-sm font-medium">{req.id}</span>
                          {/* §23.1d: `expirada` se pinta por su MOTIVO, no por su estado — una
                              `no_offer` es culpa NUESTRA y no puede salir en rojo acusatorio. */}
                          <StatusBadge
                            domain="sellRequest"
                            value={req.status}
                            reason={req.expiredReason}
                          />
                          <Link
                            href={{ pathname: '/admin/m6', query: { user: req.userId } }}
                            title={req.userId}
                            aria-label={t('sellerLink', { id: req.seller?.name ?? req.userId })}
                            className="text-xs text-muted underline-offset-2 hover:text-text hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                          >
                            {t('seller')}: {sellerLabel(req)}
                          </Link>
                          <SellerContact seller={req.seller} />
                          <PayoutMethodTag req={req} />
                          <span className="tabular text-xs text-muted">
                            {t('created')}: {formatDate(req.createdAt, locale)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="tabular text-sm">
                            {t('quoted')}: {formatMoneyCents(req.quotedTotalCents, locale)}
                          </span>
                          {req.approvedTotalCents != null && (
                            <span className="tabular text-sm text-success">
                              {t('approvedTotal')}: {formatMoneyCents(req.approvedTotalCents, locale)}
                            </span>
                          )}
                        </div>
                      </div>
                      {/* §BUYLIST-FLUJO F1: comprobante de pago SPEI (referencia · fecha · neto), del servidor. */}
                      <PaymentReceipt req={req} />
                      <div className="flex justify-end">
                        <ConvertAllButton
                          req={req}
                          onDone={(msg) => {
                            void qc.invalidateQueries({ queryKey: ['admin-buylist-closed'] });
                            refresh();
                            ok(req.id, msg);
                          }}
                        />
                      </div>
                      {/* Resumen de los ítems. IMP-B: la solicitud cerrada/pagada es terminal a
                          NIVEL SOLICITUD, pero un ítem `aprobada` y NO convertido sigue siendo
                          convertible a inventario (el guard del backend mira el `itemStatus`, no el
                          estado de la solicitud: `convert-to-inventory` exige solo `aprobada`). El
                          orden natural pagar→convertir dejaba la carta atorada al desaparecer el
                          botón. Se ofrece la acción por-ítem cuando el backend aún la permite. */}
                      <div className="flex flex-col gap-1">
                        {req.items.map((it) => {
                          const stillConvertible = it.itemStatus === 'aprobada';
                          const convertPending =
                            convertMutation.isPending && convertMutation.variables?.itemId === it.id;
                          return (
                            <div key={it.id} className="flex flex-wrap items-center gap-2 text-xs text-muted">
                              <span className="font-medium text-text" lang="en">
                                {it.card.name}
                              </span>
                              <FinishBadge finish={it.finish} productType={it.productType} />
                              {it.language === 'es' && <LanguageChip language="es" size="tile" />}
                              <StatusBadge domain="sellItem" value={it.itemStatus} />
                              <span
                                className={cn(
                                  'tabular',
                                  it.itemStatus === 'rechazada' && 'line-through',
                                )}
                              >
                                {(it.quotedPriceCents != null ? formatMoneyCents(it.quotedPriceCents, locale) : '—')}
                              </span>
                              {it.approvedPriceCents != null && (
                                <span className="tabular text-success">
                                  {t('approvedLabel')}: {formatMoneyCents(it.approvedPriceCents, locale)}
                                </span>
                              )}
                              {stillConvertible && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  loading={convertPending}
                                  onClick={() => convertMutation.mutate({ requestId: req.id, itemId: it.id })}
                                >
                                  {t('convert')}
                                </Button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            {/* Paginación server-side (page/pageSize/total del contrato v1.25). */}
            {closedQuery.data && closedTotalPages > 1 && (
              <div className="mt-4 flex items-center gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={closedPage <= 1}
                  onClick={() => setClosedPage((p) => Math.max(1, p - 1))}
                >
                  {t('closed.prev')}
                </Button>
                <span className="tabular text-xs text-muted">
                  {t('closed.pageInfo', { page: closedQuery.data.page, totalPages: closedTotalPages })}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={closedPage >= closedTotalPages}
                  onClick={() => setClosedPage((p) => p + 1)}
                >
                  {t('closed.next')}
                </Button>
              </div>
            )}
          </QueryState>
        </div>
      ) : (
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {query.data?.changed && (
          <div data-testid="m5-list-changed">
            <Banner variant="warning" role="status">
              {t('listChanged')}
            </Banner>
          </div>
        )}
        {activeTab === 'por_pagar' && payUnconfirmed && (
          <div data-testid="m5-pay-unconfirmed">
            <Banner variant="warning" role="status">
              {t('payUnconfirmed')}
            </Banner>
          </div>
        )}
        {query.data &&
          (visible.length === 0 ? (
            <EmptyState title={searchTerm !== '' ? t('emptySearch') : t('emptyTab')} />
          ) : (
            visible.map((req) => {
          // ⚠️ **DINERO SALIENTE.** Aquí vivía la SEXTA copia: `SELL_REQUEST_PAYABLE_STATES`
          // transcrito a mano —y **con uno solo de los términos** del servidor—, así que la
          // pantalla habilitaba el pago en filas donde el servidor responde 422. No era una copia
          // que pudiera desincronizarse algún día: **ya lo estaba.** Ahora lo deriva el servidor
          // (`isPayable`, §4.39c sitio 10) del MISMO cuerpo que el pre-check y la guarda atómica de
          // `pay-spei`: tres lectores, una regla.
          //
          // ⚠️ **Y la prueba de que la forma es la correcta la dieron v1.57 Y v1.61:** la fórmula
          // ganó `receivedAt IS NOT NULL` (§M5-P — *«no se paga lo que no ha llegado»*) y después
          // `approvedTotalCents IS NOT NULL` + V-b (§M5-V — *«ni lo que no se ha juzgado»*), y
          // **esta línea no se tocó ninguna de las dos veces**. Una copia local habría tenido que
          // enterarse; ésta no tiene de qué enterarse. ⛔ Por eso tampoco se escribe aquí cuántos
          // términos son ni cuál va primero: esa cuenta vive en §M5-V.0 —y la vigila
          // `payability-contract.test.ts`—, y es exactamente la que ya caducó en dos comentarios.
          //
          // ⚠️ El ROL se queda aquí y NO se funde en el campo: «¿esta solicitud está en condición
          // de pagarse?» es propiedad de LA FILA; «¿puedo pagarla yo?» es propiedad DEL ACTOR.
          // Un check de permiso en el cliente es affordance; un check de máquina de estados es una
          // regla duplicada — solo la segunda se cura. El servidor impone el rol igual con
          // `MoneyOutGuard`: `isPayable: true` NO autoriza un pago.
          //
          // `=== true` por lo mismo que `isTerminal === false`, y con más razón: si el campo
          // faltara, el botón que sobra es un **botón de pago**.
          const canPay = isSuperAdmin && req.isPayable === true;
          // ⚠️ **POR QUÉ el botón está apagado** (contrato §M5-V.5, v1.61). `isPayable` dice *si*
          // se puede pagar; este número dice **qué falta y a dónde ir** — sin él, el súper-admin
          // se queda delante de un control muerto sin explicación, que es la mitad del defecto que
          // §M5-P llamó ALTA («un control que desinforma al que autoriza el dinero»).
          //
          // ⛔ **NO se cuenta aquí**, aunque `req.items` esté a mano: el set de estados «sin
          // veredicto» ES la regla, y transcribirlo sería la SÉPTIMA copia de un set de estados en
          // un flujo de dinero — exactamente lo que `isTerminal` e `isPayable` vinieron a borrar.
          // Y llevaría **dos** reglas, no una: la lista de estados **y** el filtro `offerDecision
          // = 'buy'` (las `skip` no cuentan). *La segunda es justo la que un lector se salta.*
          //
          // `?? 0` porque el campo es ADITIVO (backend primero, frontend después): contra un
          // backend anterior a v1.61 no se pinta nada, en vez de «faltan undefined cartas».
          // El copy es NORMATIVO (DESIGN_SYSTEM §27.1.4, «la cadena preventiva del botón
          // apagado»); la clave es de frontend. Se muestra ⇔ `pendingDecisionItemCount > 0`.
          const pendingDecisions = req.pendingDecisionItemCount ?? 0;
          const pendingDecisionsNote =
            pendingDecisions > 0 ? t('pay.pendingDecisions', { count: pendingDecisions }) : undefined;
          // §27.1.4: *«un botón apagado sin motivo visible es un callejón»* — el motivo se pinta
          // debajo y el botón lo REFERENCIA, para que el lector de pantalla lo anuncie con él.
          const pendingDecisionsId = `pay-pending-${req.id}`;
          const inCredit = paysInCredit(req);
          const payButton = (
            <Button
              variant="accent"
              size="sm"
              disabled={!canPay || req.status === 'pagada'}
              title={!isSuperAdmin ? tm('masked') : pendingDecisionsNote}
              aria-describedby={pendingDecisionsNote ? pendingDecisionsId : undefined}
              onClick={() => (inCredit ? setCreditTarget(req.id) : openPay(req.id))}
            >
              {inCredit ? tCredit('payCredit') : t('paySpei')}
            </Button>
          );
          // Solo se muestran las acciones de la ETAPA actual de la solicitud:
          //  - decidir carta (aprobar/ajustar/rechazar) solo tras recibir/verificar;
          //  - revelar CLABE / pagar SPEI solo en verificación o por-pagar.
          const canDecide = req.status === 'recibida' || req.status === 'verificacion';
          const showMoneyOut = req.status === 'verificacion' || req.status === 'aprobada';
          // §BUYLIST-FLUJO F1b: revisión física (diseño A) = filas con foto ampliable, PACTADO y mercado de hoy.
          const reviewMode = canDecide || showMoneyOut;
          // §NO-LLEGO-APROBADA regla 8: con una carta ya devuelta que aún suma, la ficha falla cerrada (ni cifra ni pago).
          const hasReturned = req.items.some(isReturnedRow);
          const canRemoveReturned = canDecide || req.status === 'aprobada';
          const payBar = showMoneyOut && !hasReturned && req.payout != null;
          // «Rechazar solicitud» (v1.24): cierre explícito del hueco de estado (bug P-4). Desde v1.82.3
          // (contrato §PNL.12.3) la precondición la DERIVA EL SERVIDOR: `isRejectable = isTerminal === false ∧
          // Regla C` (las líneas `skip` no cuentan). Aquí vivía `allItemsRejected`, la copia local de la regla
          // SIN el filtro `skip` — exactamente el defecto: con una `skip` viva la solicitud quedaba atorada en
          // `verificacion` sin botón. Se borró y NO se sustituye por otra copia: el servidor le dice.
          //
          // `=== true` a propósito: si el campo faltara (backend anterior a v1.82.3), fallar hacia «no ofrecer la
          // acción» deja al operador sin un botón; fallar al revés le ofrece un cierre que el servidor rechaza.
          // Fail-closed, como `isTerminal === false` (lo que vivía aquí desde v1.51 ya está dentro de `isRejectable`).
          const canRejectRequest = req.isRejectable === true;
          return (
            <div key={req.id} data-testid={`m5-request-${req.id}`} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="tabular text-sm font-medium">{req.id}</span>
                  <StatusBadge domain="sellRequest" value={req.status} reason={req.expiredReason} />
                  <InPersonTag deliveryMode={req.deliveryMode} />
                  {/* 💰 rev BSD-1 (§BSD-UX.6c): la versalita «Se cierra sola» ⇔ `guideDueSoon` del SERVIDOR (BSD-F6). */}
                  <GuideDueTag req={req} />
                  {/* Vendedor legible (v1.18: seller.name + seller.email del server); el UUID
                      queda en el tooltip. Sigue enlazando a su ficha 360° en M6 (?user=<id>). */}
                  <Link
                    href={{ pathname: '/admin/m6', query: { user: req.userId } }}
                    title={req.userId}
                    aria-label={t('sellerLink', { id: req.seller?.name ?? req.userId })}
                    className="text-xs text-muted underline-offset-2 hover:text-text hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                  >
                    {t('seller')}: {sellerLabel(req)}
                  </Link>
                  <SellerContact seller={req.seller} />
                  <PayoutMethodTag req={req} />
                  {/* Fecha de creación (orden createdAt desc lo aplica el server; no se re-ordena). */}
                  <span className="tabular text-xs text-muted">
                    {t('created')}: {formatDate(req.createdAt, locale)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="tabular text-sm">
                    {t('quoted')}: {formatMoneyCents(req.quotedTotalCents, locale)}
                  </span>
                  {/* Total aprobado RECOMPUTADO por el backend (excluye rechazadas, SEC-A1:
                      la UI nunca suma dinero por su cuenta). */}
                  {req.approvedTotalCents != null && (
                    <span className="tabular text-sm text-success">
                      {t('approvedTotal')}: {formatMoneyCents(req.approvedTotalCents, locale)}
                    </span>
                  )}
                </div>
              </div>

              {/* §BUYLIST-RASTREO: plazo vencido sin confirmar ⇒ aviso y «Confirmar envío» justo bajo el encabezado (visible sin desplazarse). */}
              {isShipDeadlinePassed(req) && (
                <ShipDeadlineNotice onConfirm={() => setConfirmTicks((m) => ({ ...m, [req.id]: (m[req.id] ?? 0) + 1 }))} />
              )}

              <PipelineStepper steps={steps} current={req.status} />

              {/* §BUYLIST-FLUJO F1c: cinta de estado (ofertado neto · vence · rastreo · lleva N días), todo del servidor. */}
              <RequestRibbon req={req} />
              <InPersonDue req={req} />
              {(req.status === 'aceptada' || req.status === 'en_transito') && <InboundCarrierStatus req={req} mode="notes" />}
              {/* §BUYLIST-FLUJO F1b: comprobante de envío una vez recibida; de pago, en `pagada`. */}
              {/* «Guía del vendedor»: desde que hay guía (comprada o a mano) y en todos los estados siguientes. En `aceptada`
                  con guía viva de Skydropx la pinta `AcceptedRequestPanel` (misma pieza, sin duplicar). */}
              {hasSellerGuide(req) && !(req.status === 'aceptada' && liveSkydropxGuide(req)) && (
                <SellerGuideBlock requestId={req.id} {...sellerGuideOf(req)!} />
              )}
              {(req.status === 'recibida' || req.status === 'verificacion' || req.status === 'aprobada' || req.status === 'pagada') && (
                <ShipmentReceipt req={req} withoutGuide={hasSellerGuide(req)} />
              )}
              {req.status === 'pagada' && <PaymentReceipt req={req} />}

              {/* Acciones a nivel solicitud: recepción física, verificación y cierre explícito */}
              <div className="flex flex-wrap gap-2">
                {/* §23.6 · la MESA DE DECISIÓN es la acción principal de una `cotizada`: es
                    donde se decide QUÉ comprar y a cuánto, viendo cuántas copias ya tenemos y
                    cuántas vienen en camino. Va antes que «Recibir» porque bajo el ciclo de
                    oferta una `cotizada` ya no salta a `recibida`: pasa por `ofertada`. */}
                {req.status === 'cotizada' && (
                  <Button
                    size="sm"
                    variant={deskFor === req.id ? 'ghost' : 'primary'}
                    onClick={() => setDeskFor(deskFor === req.id ? null : req.id)}
                  >
                    {deskFor === req.id ? tDesk('close') : tDesk('open')}
                  </Button>
                )}
                {/* §25.8 «Declinar ahora» (D39): `secondary`, no `destructive` — no destruimos nada del
                    cliente, le contestamos. Solo `cotizada` abierta (`isTerminal` del SERVIDOR, fail-closed). */}
                {req.status === 'cotizada' && req.isTerminal === false && (
                  <Button size="sm" variant="secondary" onClick={() => openCloseAction('decline', req.id)}>
                    {tDesk('decline.action')}
                  </Button>
                )}
                {/* Contrato «Qué ofrece M5 en cada estado»: en `ofertada` la otra acción es `offer/cancel`. */}
                {req.status === 'ofertada' && (
                  <Button size="sm" variant="secondary" onClick={() => openCloseAction('cancelOffer', req.id)}>
                    {tDesk('cancelOffer.action')}
                  </Button>
                )}
                {/* §BUYLIST-PERSONA: el dueño marca/quita «Entrega en persona» (ofertada, pending_authorization o aceptada; el servidor manda con su 409/403). */}
                <InPersonControl
                  req={req}
                  onDone={(text) => {
                    setGoVerifying(false);
                    setPageNotice(text);
                  }}
                />
                {/* En persona y aceptada: la recepción pide «INE cotejada» (no hay `en_transito`: sin guía ni «ya lo mandé»). */}
                {req.status === 'aceptada' && req.deliveryMode === 'in_person' && (
                  <InPersonReceive
                    req={req}
                    checked={idCheckedFor[req.id] === true}
                    onChecked={(v) => setIdCheckedFor((m) => ({ ...m, [req.id]: v }))}
                    loading={receiveMutation.isPending && receiveMutation.variables === req.id}
                    onReceive={() => receiveMutation.mutate(req.id)}
                  />
                )}
                {/* §M5-S (v1.68, cierre de P-58): «Marcar recibida» SOLO en `en_transito` — el
                    único predecesor legítimo de `recibida` (`aceptada → confirm-shipment →
                    en_transito → receive`). Antes colgaba de `cotizada`: el paso equivocado,
                    que saltaba al 5 sin precio pactado ni aceptación. Desde `recibida` el
                    servidor responde `200` idempotente, así que el botón desaparece: no hay
                    nada que repetir. Candado S-3: test de render por los 11 estados. */}
                {req.status === 'en_transito' && (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={receiveMutation.isPending && receiveMutation.variables === req.id}
                    onClick={() => receiveMutation.mutate(req.id)}
                  >
                    {t('receive')}
                  </Button>
                )}
                {/* §M5-S: «Verificar» SOLO en `recibida` (su único predecesor). */}
                {req.status === 'recibida' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={verifyMutation.isPending && verifyMutation.variables === req.id}
                    onClick={() => verifyMutation.mutate(req.id)}
                  >
                    {t('verify')}
                  </Button>
                )}
                {/* Cierre explícito «Rechazar solicitud» (v1.24 · POST .../reject): sólo cuando
                    TODOS los ítems ya están rechazados y la solicitud NO es terminal —según el
                    `isTerminal` del SERVIDOR (v1.51), no según una lista local. Resuelve la
                    solicitud atorada en «Verificando» del caso reportado por el PO (bug P-4). */}
                {canRejectRequest && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => openRejectRequest(req)}
                  >
                    {t('rejectRequest')}
                  </Button>
                )}
              </div>

              {deskFor === req.id && (
                <BuylistDecisionDesk
                  sellRequestId={req.id}
                  onClose={() => setDeskFor(null)}
                  onReady={setDeskReady}
                  // §60.5 d: «Declinar» DENTRO de la mesa abre el MISMO diálogo y verbo que el de la fila.
                  onDecline={req.status === 'cotizada' && req.isTerminal === false ? () => openCloseAction('decline', req.id) : undefined}
                />
              )}

              {/* Dueño 2026-11-22: ya NO hay «mesa de solo lectura» aparte; lo pactado al ofertar (`offeredPriceCents`) vive
                  en la lista única de cartas de más abajo. */}

              {/* Guía + confirmación: solo en `aceptada`, que es el único estado donde las dos
                  acciones existen. Capturar la guía NO mueve el estado; confirmar sí — y son dos
                  actos separados porque el plazo mide algo del VENDEDOR y nos enteramos por algo
                  NUESTRO. */}
              {/* 💰 rev BSD-1 (§BSD-UX.6a–c): la ficha `aceptada` gana la guía de entrada de Skydropx, «Declinar» y la marca del
                  cierre; la captura a mano y la confirmación siguen dentro (`BuylistShipmentActions`). */}
              {req.status === 'aceptada' && (
                <AcceptedRequestPanel
                  req={req}
                  confirmTick={confirmTicks[req.id] ?? 0}
                  optionsOpen={guideOptionsFor === req.id}
                  onToggleOptions={() => setGuideOptionsFor((cur) => (cur === req.id ? null : req.id))}
                  onNotice={(n) => {
                    // `409` de «Declinar» ⇒ `warning` sobre la ficha releída; éxito ⇒ aviso de página (tras declinar, la
                    // solicitud SALE de su pestaña y su ficha ya no está para anclarlo).
                    if (n.variant === 'warning') setFeedback({ requestId: n.requestId, kind: 'final', message: n.text });
                    else {
                      setGoVerifying(false);
                      setPageNotice(n.text);
                    }
                  }}
                />
              )}
              {/* §60.5 b · ✏ §BSD-UX.6a: desde BSD-1 una `aceptada` SÍ se declina — la nota ya no dice «ya no se cancela». */}
              {req.status === 'aceptada' && (
                <p className="text-xs text-muted" data-testid={`m5-accepted-note-${req.id}`}>
                  {t('acceptedNote')}
                </p>
              )}
              {verifyFailedFor === req.id && req.status === 'recibida' && (
                <Banner variant="warning" role="status">
                  {t('receiveReview.verifyFailed')}
                </Banner>
              )}

              {(() => {
                // §60.5 c — barra de rechazo múltiple: solo con ≥ 1 rechazable (⛔ las `skip` no cuentan).
                const rejectable = req.items.filter((it) => isBulkRejectable(req.status, it) && !notOfferedIds.has(it.id));
                if (rejectable.length === 0) return null;
                const sel = (bulkSelected[req.id] ?? []).filter((id) => rejectable.some((it) => it.id === id));
                const n = rejectable.length;
                const k = sel.length;
                const hintId = `m5-bulk-hint-${req.id}`;
                return (
                  <div className="flex flex-wrap items-center gap-3 border-y border-border py-2" data-testid={`m5-bulk-bar-${req.id}`}>
                    <label className="flex min-h-[44px] items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-text"
                        checked={k > 0 && k === n}
                        aria-checked={k > 0 && k < n ? 'mixed' : k === n}
                        ref={(el) => {
                          if (el) el.indeterminate = k > 0 && k < n;
                        }}
                        onChange={() => setSelectedFor(req.id, k === n ? [] : rejectable.map((it) => it.id))}
                      />
                      {t('bulkReject.all', { n })}
                    </label>
                    <span className="text-sm" aria-live="polite">
                      {t('bulkReject.count', { k })}
                    </span>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={k === 0}
                      aria-describedby={k === 0 ? hintId : undefined}
                      onClick={() => openBulk(req.id, rejectable.filter((it) => sel.includes(it.id)).map((it) => it.id))}
                    >
                      {t('bulkReject.selected', { k })}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const ids = rejectable.map((it) => it.id);
                        setSelectedFor(req.id, ids);
                        openBulk(req.id, ids);
                      }}
                    >
                      {t('bulkReject.allCta', { n })}
                    </Button>
                    {k === 0 && (
                      <span id={hintId} className="text-xs text-muted">
                        {t('bulkReject.hint')}
                      </span>
                    )}
                  </div>
                );
              })()}

              {(() => {
                const isNotBought = (it: (typeof req.items)[number]) => it.offerDecision === 'skip' || notOfferedIds.has(it.id);
                const boughtItems = req.items.filter((it) => !isNotBought(it));
                const skippedItems = req.items.filter(isNotBought);
                const renderItem = (it: (typeof req.items)[number]) => {
                  const decisionPending =
                    decisionMutation.isPending && decisionMutation.variables?.itemId === it.id;
                  const decidable = !ITEM_TERMINAL.has(it.itemStatus);
                  const isRejected = it.itemStatus === 'rechazada';
                  // §60.7 a / §E2E-ADM.2 (F-4): la decisión por carta va por `offerDecision`. `skip` ⇒ «NO COMPRADA»
                  // y ningún botón ni casilla; `buy` ⇒ Aprobar y Rechazar (⛔ Ajustar); `null` (pre-ciclo) ⇒ los tres.
                  const notBought = isNotBought(it);
                  const canAdjust = it.offerDecision !== 'buy' && it.offerDecision !== 'skip';
                  const bulkable = isBulkRejectable(req.status, it) && !notOfferedIds.has(it.id);
                  // §MESA-VERSION regla 8: la «No llegó» que sí llega se trata como no vista (se elige otra vez lo que llegó).
                  const reappeared = isReappearedLine(req.status, it);
                  const needsPick = reappeared || it.receivedVersionSet !== true;
                  const sentPick = needsPick ? completePick(it, receivedPicks[it.id]) : null;
                  const checked = (bulkSelected[req.id] ?? []).includes(it.id);
                  // Detalle del rechazo (motivo + plazos del servidor) y «recoger»: se pinta en fila normal y en la compacta.
                  const rejectedDetail = (
                    <>
                                        {isRejected && (
                      <div className="flex flex-col gap-0.5 pl-14 text-xs text-muted">
                        {it.rejectionReason && (
                          <p>
                            {t('rejected.reasonLabel')}: {it.rejectionReason}
                          </p>
                        )}
                        {it.rejectedAt && (
                          <p>
                            {t('rejected.rejectedAtLabel')}:{' '}
                            <span className="tabular">{formatDate(it.rejectedAt, locale)}</span>
                          </p>
                        )}
                        {it.returnDeadlineAt && it.abandonDeadlineAt && (
                          <p>
                            {t('rejected.returnUntil', { date: formatDate(it.returnDeadlineAt, locale) })}
                            {' · '}
                            {t('rejected.abandonAt', { date: formatDate(it.abandonDeadlineAt, locale) })}
                          </p>
                        )}
                      </div>
                    )}
                    {(isRejected || isReturnedRow(it)) && (
                      <div className="pl-14">
                        <PickupLine
                          itemId={it.id}
                          cardName={it.card.name}
                          pickup={it.pickup}
                          onDone={(msg) => {
                            void qc.invalidateQueries({ queryKey: ['admin-buylist-rejected'] });
                            refresh();
                            ok(req.id, msg);
                          }}
                          onError={(e) => pickupFailed(req.id, e)}
                        />
                      </div>
                    )}
                    </>
                  );
                  // Lista ÚNICA (dueño 2026-11-22): las NO compradas van en una fila compacta dentro del grupo plegable.
                  if (notBought) {
                    return (
                      <div key={it.id} className="flex flex-col gap-1 py-2" data-testid={`m5-item-${it.id}`}>
                      <div className="flex flex-wrap items-center gap-3">
                        <CardPhotoLightbox card={it.card} width={28} height={40} />
                        <span className="min-w-[8rem] flex-1 text-sm" lang="en">
                          {it.card.name}
                        </span>
                        <span className="tabular font-mono text-xs text-muted">{it.card.number}</span>
                        <FinishBadge finish={it.finish} productType={it.productType} />
                        <span className="tabular text-xs text-muted">
                          {it.quotedPriceCents != null ? formatMoneyCents(it.quotedPriceCents, locale) : '—'}
                        </span>
                        {it.itemStatus !== 'cotizada' && <StatusBadge domain="sellItem" value={it.itemStatus} />}
                        <span className={cn('font-mono text-[11px] uppercase tracking-[0.06em]', notOfferedIds.has(it.id) ? 'text-accent' : 'text-muted')} data-testid={`m5-not-bought-${it.id}`}>
                          {t('notBought.tag')}
                        </span>
                        {it.approvedPriceCents != null && (
                          <span className="tabular text-xs text-success">
                            {t('approvedLabel')}: {formatMoneyCents(it.approvedPriceCents, locale)}
                          </span>
                        )}
                        {it.revision?.state === 'cancelled' && (
                          <Badge tone="neutral" shape="outline">
                            <span data-testid={`f2-retired-${it.id}`}>{tf2('status.retired')}</span>
                          </Badge>
                        )}
                      </div>
                      {rejectedDetail}
                      </div>
                    );
                  }
                  const cardBlock = (
                    <>
                      {/* Foto ampliable (visor): único referente visual para verificar la carta física contra el catálogo. */}
                      {reviewMode ? <ReviewPhoto item={it} /> : <CardPhotoLightbox card={it.card} width={40} height={56} />}
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm font-medium" lang="en">
                          {it.card.name}
                        </span>
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="tabular font-mono text-xs text-muted">{it.card.number}</span>
                          <FinishBadge finish={it.finish} productType={it.productType} />
                        </span>
                      </span>
                    </>
                  );
                  const pactado = it.agreedPriceCents ?? it.offeredPriceCents ?? null;
                  return (
                    <div key={it.id} className="flex flex-col gap-1 py-3" data-testid={`m5-item-${it.id}`}>
                    <div className={`flex flex-col gap-3 ${ITEM_GRID}`}>
                      <div className="flex items-center gap-3">
                        {bulkable ? (
                          <label className="flex min-h-[44px] items-center gap-3">
                            <input
                              type="checkbox"
                              className="h-5 w-5 accent-text"
                              checked={checked}
                              aria-label={t('bulkReject.selectOne', { card: it.card.name, folio: it.id })}
                              onChange={(e) =>
                                setSelectedFor(
                                  req.id,
                                  e.target.checked
                                    ? [...(bulkSelected[req.id] ?? []), it.id]
                                    : (bulkSelected[req.id] ?? []).filter((x) => x !== it.id),
                                )
                              }
                            />
                            {cardBlock}
                          </label>
                        ) : (
                          cardBlock
                        )}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="eyebrow lg:hidden">{tItems('colQuoted')}</span>
                        {/* Ítem rechazado: cotización tachada — NO suma en el total aprobado. */}
                        <span className={cn('tabular text-sm text-muted', isRejected && 'line-through')}>
                          {it.quotedPriceCents != null ? formatMoneyCents(it.quotedPriceCents, locale) : '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="eyebrow lg:hidden">{tItems('colAgreed')}</span>
                        {reviewMode ? (
                          /* F1b: el PACTADO (lo ofertado, o la baja aceptada), no el cotizado; mercado de hoy con chip ±%. */
                          <ReviewLineFacts requestId={req.id} item={it} />
                        ) : (
                          <span className="tabular font-serif text-xl leading-none" data-testid={`m5-agreed-${it.id}`}>
                            {pactado != null ? formatMoneyCents(pactado, locale) : '—'}
                          </span>
                        )}
                        {!reviewMode && <OfferedOriginal item={it} />}
                        {it.approvedPriceCents != null && it.approvedPriceCents !== pactado && (
                          <span className="tabular text-xs text-success">
                            {t('approvedLabel')}: {formatMoneyCents(it.approvedPriceCents, locale)}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col items-start gap-1">
                        <span className="eyebrow lg:hidden">{tItems('colStatus')}</span>
                        <StatusBadge domain="sellItem" value={it.itemStatus} />
                        {isRejected && (
                          <Badge tone="danger" shape="outline">
                            {t('rejectedOutOfTotal')}
                          </Badge>
                        )}
                        {it.revision?.state === 'cancelled' && (
                          <Badge tone="neutral" shape="outline">
                            <span data-testid={`f2-retired-${it.id}`}>{tf2('status.retired')}</span>
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {canRemoveReturned && isReturnedRow(it) && !ITEM_TERMINAL.has(it.itemStatus) && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={removeReturnedMutation.isPending && removeReturnedMutation.variables?.itemId === it.id}
                            onClick={() => removeReturnedMutation.mutate({ requestId: req.id, itemId: it.id, cardName: it.card.name })}
                          >
                            {tf2('pickup.remove')}
                          </Button>
                        )}
                        {/* §NO-LLEGO-APROBADA regla 5: ya devuelta al vendedor ⇒ sin decisión (el servidor responde 409). */}
                        {canDecide && decidable && !notBought && !it.pickup?.doneAt && (
                          <>
                            {/* §BUYLIST-FLUJO F2 (diseño A): Aprobar al pactado · Bajar precio · No aceptar · No llegó, en la fila. */}
                            {/* §BUYLIST-ES F3 (§4.1): «Idioma recibido» por línea, SIN default (§4.7); también con baja viva (B1). */}
                            {reappeared && (
                              <p className="basis-full text-xs font-medium text-text" data-testid={`version-reappeared-${it.id}`}>
                                {tf2('version.reappeared')}
                              </p>
                            )}
                            {it.itemStatus !== 'aprobada' && needsPick && (
                              <ReceivedVersionSelector
                                item={it}
                                pick={receivedPicks[it.id] ?? null}
                                onChange={(next) => {
                                  setVersionIssue(null);
                                  setPriceRise(null);
                                  setCardChanged(null);
                                  setReceivedPicks((p) => ({ ...p, [it.id]: next }));
                                }}
                                disabled={decisionPending}
                              />
                            )}
                            <ReviewItemActions
                              item={it}
                              hideNet={hasReturned}
                              panel={reviewPanel}
                              onPanel={setReviewPanel}
                              // §MESA-ALZA-TOTAL: apagado mientras viaja CUALQUIER decisión de la línea (también `adjust`).
                              approving={decisionPending}
                              // BES-1: hay que confirmar lo recibido (un toque, aunque coincida con lo declarado) antes de aprobar.
                              // §MESA-ALZA: sobre el tope no hay forma de insistir con la misma elección.
                              approveDisabled={
                                (needsPick && !sentPick) ||
                                (settling?.itemId === it.id && settling.seenAt === query.dataUpdatedAt) ||
                                (rise?.itemId === it.id && riseBlocksApprove(rise, riseRead === rise))
                              }
                              approveDescribedBy={rise?.kind === 'confirm' && rise.itemId === it.id && riseRead !== rise ? readCheckId(it.id) : undefined}
                              confirmCents={rise?.kind === 'confirm' && rise.itemId === it.id ? rise.approveCents : null}
                              confirmAsksIne={rise?.kind === 'confirm' && rise.itemId === it.id && rise.ineMissing != null}
                              differs={needsPick && pickDiffers(it, receivedPicks[it.id])}
                              onApprove={() => {
                                // Con la cifra a la vista se reenvía LA MISMA decisión, la misma elección y esa cifra.
                                const shown = rise?.kind === 'confirm' && rise.itemId === it.id ? rise : null;
                                if (shown && !shown.fromApprove) {
                                  decisionMutation.mutate({
                                    requestId: req.id,
                                    itemId: it.id,
                                    decision: 'adjust',
                                    approvedPriceCents: shown.adjustCents,
                                    received: shown.received,
                                    expectedApprovedCents: shown.approveCents,
                                    fromRow: true,
                                  });
                                  return;
                                }
                                decisionMutation.mutate({
                                  requestId: req.id,
                                  itemId: it.id,
                                  decision: 'approve',
                                  received: shown ? shown.received : (sentPick ?? undefined),
                                  expectedRevisionProposedAt: it.revision?.state === 'pending' ? (it.revision.proposedAt ?? null) : null,
                                  ...(shown ? { expectedApprovedCents: shown.approveCents } : {}),
                                  ...(shown?.overRequestCap ? { expectedRequestGrossCents: shown.overRequestCap.grossCents } : {}),
                                  fromRow: true,
                                });
                              }}
                            />
                            {canAdjust && it.revision?.state !== 'pending' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={it.receivedVersionSet !== true && !completePick(it, receivedPicks[it.id])}
                                onClick={() => openAdjust(req.id, it)}
                              >
                                {t('adjust')}
                              </Button>
                            )}
                          </>
                        )}
                        {/* Convertir a inventario: SOLO para aprobadas. Un ítem `rechazada`
                            (no-NM) NUNCA es convertible (contrato §M5, PROJECT criterio 16),
                            ni siquiera vencidos sus plazos: el botón no se ofrece. */}
                        {/* §BUYLIST-FLUJO F1 (auditoría): el botón DESHABILITADO de «Por ofertar» se quitó; solo aparece cuando se puede usar. */}
                        {it.itemStatus === 'aprobada' && !isRejected && !isReturnedRow(it) && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={
                              convertMutation.isPending && convertMutation.variables?.itemId === it.id
                            }
                            onClick={() => convertMutation.mutate({ requestId: req.id, itemId: it.id })}
                          >
                            {t('convert')}
                          </Button>
                        )}
                      </div>
                    </div>
                    {cardChanged?.itemId === it.id && !cardChanged.gone && (
                      <div
                        ref={cardNoticeRef}
                        data-testid={`card-changed-${it.id}`}
                        tabIndex={-1}
                        className="focus-visible:shadow-focus focus-visible:outline-none"
                      >
                        <Banner variant="warning" role="alert" className="mt-2">
                          {tf2('revise.errors.cardChanged')}
                        </Banner>
                      </div>
                    )}
                    {rise?.itemId === it.id && (
                      <PriceRiseNotice
                        ref={riseNoticeRef}
                        rise={rise}
                        inlinePayout={!payBar && !hasReturned}
                        read={riseRead === rise}
                        onRead={(read) => setRiseRead(read ? rise : null)}
                      />
                    )}
                    {versionIssue?.itemId === it.id && (
                      <div data-testid={`version-unavailable-${it.id}`}>
                      <Banner variant="warning" role="alert" className="mt-2">
                        <span className="flex flex-wrap items-center gap-3">
                          <span>{versionIssue.text}</span>
                          {versionIssue.manual && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => setReviewPanel({ itemId: it.id, kind: 'reduce' })}
                              data-testid={`version-lower-price-${it.id}`}
                            >
                              {tf2('actions.reduce')}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setVersionIssue(null);
                              setReviewPanel({ itemId: it.id, kind: 'wrong_card' });
                            }}
                            data-testid={`version-different-card-${it.id}`}
                          >
                            {tf2('version.differentCard')}
                          </Button>
                        </span>
                      </Banner>
                      </div>
                    )}
                    {reviewPanel?.itemId === it.id && reviewPanel.kind === 'reduce' && (
                      <RevisePricePanel
                        hideNet={hasReturned}
                        req={req}
                        item={it}
                        getError={getError}
                        received={sentPick}
                        receivedRequired={needsPick}
                        ceilingNote={versionIssue?.itemId === it.id && versionIssue.manual}
                        reappeared={reappeared}
                        onVersionNotConfirmed={() =>
                          setReceivedPicks((p) => {
                            const { [it.id]: _gone, ...rest } = p;
                            void _gone;
                            return rest;
                          })
                        }
                        onManualNotApplicable={() => {
                          setVersionIssue((v) => (v?.itemId === it.id ? null : v));
                          refresh();
                        }}
                        onClose={() => setReviewPanel(null)}
                        onDone={(msg) => {
                          setReviewPanel(null);
                          setVersionIssue((v) => (v?.itemId === it.id ? null : v));
                          refresh();
                          if (!announceLoweredFromPayable(req.id)) ok(req.id, msg);
                        }}
                      />
                    )}
                    {reviewPanel?.itemId === it.id && reviewPanel.kind !== 'reduce' && (
                      <RejectPanel
                        key={reviewPanel.kind}
                        req={req}
                        item={it}
                        initialCause={reviewPanel.kind === 'not_received' ? 'not_received' : reviewPanel.kind === 'wrong_card' ? 'wrong_card' : null}
                        getError={getError}
                        onClose={() => setReviewPanel(null)}
                        onDone={(msg) => {
                          setReviewPanel(null);
                          void qc.invalidateQueries({ queryKey: ['admin-buylist-rejected'] });
                          refresh();
                          ok(req.id, msg);
                        }}
                        onFinal={(err) => {
                          setReviewPanel(null);
                          refresh();
                          const itemStatus = err.details?.itemStatus;
                          setFeedback({
                            requestId: req.id,
                            kind: 'final',
                            message:
                              typeof itemStatus === 'string' && ITEM_TERMINAL.has(itemStatus)
                                ? te('CONFLICT_ITEM_FINAL_WITH_DETAILS', { itemStatus })
                                : te('CONFLICT_ITEM_FINAL'),
                          });
                        }}
                      />
                    )}
                    {rejectedDetail}
                    </div>
                  );
                };
                // Dueño 2026-11-22: con la mesa de decisión abierta (`cotizada`) la mesa YA ES la lista de cartas.
                if (req.status === 'cotizada' && deskFor === req.id && deskReady) return null;
                return (
                  <div className="flex flex-col gap-3" data-testid={`m5-items-${req.id}`}>
                    <ItemListHeader requestId={req.id} buy={boughtItems.length} skip={skippedItems.length} />
                    <div className="flex flex-col divide-y divide-border">{boughtItems.map(renderItem)}</div>
                    {skippedItems.length > 0 && (
                      <NotBoughtGroup requestId={req.id} count={skippedItems.length}>
                        {skippedItems.map(renderItem)}
                      </NotBoughtGroup>
                    )}
                  </div>
                );
              })()}

              {/* §BUYLIST-FLUJO F2a: «Convertir todas» (diálogo con ubicación y la lista de lo que se da de alta). */}
              <div className="flex justify-end">
                <ConvertAllButton
                  req={req}
                  onDone={(msg) => {
                    void qc.invalidateQueries({ queryKey: ['admin-buylist-closed'] });
                    refresh();
                    ok(req.id, msg);
                  }}
                />
              </div>

              {/* CLABE revelada bajo demanda: solo esta solicitud, solo hasta ocultarla */}
              {revealed?.requestId === req.id && (
                <Banner variant="warning" role="status" title={t('clabeLabel')}>
                  <span className="tabular font-medium text-text">{revealed.clabe}</span>
                  <p className="text-xs">{t('clabeNotice')}</p>
                </Banner>
              )}

              {/* Acciones de dinero saliente: solo en la etapa de verificación / por-pagar. */}
              {showMoneyOut && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-muted">{inCredit ? tCredit('modal.note') : tm('moneyOutNote')}</span>
                    <div className="flex flex-wrap gap-2">
                      {/* §CREDITO-TIENDA §6: pagada en crédito no usa la CLABE (`reveal-clabe` responde 409). */}
                      {inCredit ? null : revealed?.requestId === req.id ? (
                        <Button size="sm" variant="ghost" onClick={() => setRevealed(null)}>
                          {t('hideClabe')}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!isSuperAdmin}
                          title={!isSuperAdmin ? tm('masked') : undefined}
                          loading={revealMutation.isPending && revealMutation.variables === req.id}
                          onClick={() => (revealLocksCash(req) ? setRevealWarn(req.id) : revealMutation.mutate(req.id))}
                        >
                          {t('revealClabe')}
                        </Button>
                      )}
                      {!payBar && !hasReturned && payButton}
                    </div>
                  </div>
                  {/* §M5-V.5 + §27.1.4: POR QUÉ está apagado, en texto secundario y bajo el botón. */}
                  {pendingDecisionsNote && !hasReturned && (
                    <p id={pendingDecisionsId} className="text-xs text-muted sm:text-right">
                      {pendingDecisionsNote}
                    </p>
                  )}
                </div>
              )}

              {req.status === 'pagada' && (
                <p className="text-xs text-success">{t('paidNote')}</p>
              )}
              {/* §BUYLIST-FLUJO F1b: barra fija Bruto − Envío = Se deposita (servidor); el pago sale de aquí. */}
              {payBar && (
                <PayoutBar
                  barRef={(el) => {
                    if (el) payoutBarRefs.current.set(req.id, el);
                    else payoutBarRefs.current.delete(req.id);
                  }}
                  req={req}
                  pendingDecisions={pendingDecisions}
                  action={payButton}
                  increase={rise?.kind === 'confirm' && rise.requestId === req.id && rise.payout ? <IncreasePayoutLine payout={rise.payout} /> : null}
                />
              )}
              {hasReturned && canRemoveReturned && (
                <div data-testid={`m5-no-transfer-${req.id}`}>
                  <Banner variant="danger" role="alert">
                    {tf2('pickup.noTransfer')}
                  </Banner>
                </div>
              )}

              {feedback?.requestId === req.id && feedback.kind === 'final' && (
                <div ref={finalNoticeRef} tabIndex={-1} className="focus-visible:shadow-focus focus-visible:outline-none">
                  <Banner variant="warning" role="status">
                    {feedback.message}
                  </Banner>
                </div>
              )}
              {feedback?.requestId === req.id && feedback.kind !== 'final' && (
                <Banner
                  variant={feedback.kind === 'success' ? 'success' : 'danger'}
                  role={feedback.kind === 'success' ? 'status' : 'alert'}
                  title={feedback.kind === 'error' ? tc('errorTitle') : undefined}
                >
                  {feedback.message}
                </Banner>
              )}
              {showMoneyOut && !isSuperAdmin && (
                <Banner variant="warning">{te('MONEY_OUT_FORBIDDEN')}</Banner>
              )}
            </div>
          );
            })
          ))}
      </QueryState>
      )}

      {/* §60.5 c — «Rechazar seleccionadas / todas»: un motivo, UN correo (contrato v1.82 §PNL.4). Foco en el motivo. */}
      <Modal
        open={bulkTarget !== null}
        onClose={closeBulk}
        title={t('bulkReject.title', { k: bulkTarget?.itemIds.length ?? 0 })}
        footer={
          <>
            <Button variant="secondary" onClick={closeBulk}>
              {tc('cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={!bulkReasonValid || (bulkTarget?.itemIds.length ?? 0) === 0}
              loading={bulkMutation.isPending}
              onClick={() =>
                bulkTarget &&
                bulkMutation.mutate({
                  requestId: bulkTarget.requestId,
                  itemIds: Array.from(new Set(bulkTarget.itemIds)),
                  reasonCode: bulkCause as BuylistRejectReasonCode,
                  reason: bulkReasonTrimmed,
                })
              }
              data-testid="m5-bulk-confirm"
            >
              {t('bulkReject.confirm', { k: bulkTarget?.itemIds.length ?? 0 })}
            </Button>
          </>
        }
      >
        {bulkTarget && (() => {
          const req = all.find((r) => r.id === bulkTarget.requestId);
          const rows = bulkTarget.itemIds
            .map((id) => req?.items.find((it) => it.id === id))
            .filter((it): it is SellItemDTO => !!it);
          const row = (it: SellItemDTO) => (
            <li key={it.id} className="flex flex-wrap items-center gap-2 py-1 text-sm">
              <span lang="en" className="font-medium">
                {it.card.name}
              </span>
              <span className="text-xs text-muted" lang="en">
                {it.card.setName} · #{it.card.number}
              </span>
              <FinishBadge finish={it.finish} productType={it.productType} />
              {it.language === 'es' && <LanguageChip language="es" size="tile" />}
              <span className="tabular font-mono text-[11px] text-muted">{it.id}</span>
              {it.revision?.state === 'pending' && (
                <span className="border border-accent px-2 py-0.5 text-xs text-accent" data-testid={`m5-bulk-cancels-${it.id}`}>
                  {t('bulkReject.cancelsRow')}
                </span>
              )}
            </li>
          );
          const cancelsCount = rows.filter((it) => it.revision?.state === 'pending').length;
          return (
            <div className="flex flex-col gap-3">
              <ul className="divide-y divide-border" data-testid="m5-bulk-list">
                {rows.slice(0, BULK_VISIBLE).map(row)}
              </ul>
              {rows.length > BULK_VISIBLE && (
                <details>
                  <summary className="cursor-pointer text-sm underline underline-offset-4">
                    {t('bulkReject.more', { r: rows.length - BULK_VISIBLE })}
                  </summary>
                  <ul className="divide-y divide-border">{rows.slice(BULK_VISIBLE).map(row)}</ul>
                </details>
              )}
              <fieldset>
                <legend className="eyebrow mb-2">{t('bulkReject.causeLegend')}</legend>
                <div className="flex flex-col border border-border-strong" data-testid="m5-bulk-causes">
                  {BULK_CAUSES.map((c) => (
                    <label
                      key={c}
                      className={cn(
                        'flex min-h-[44px] cursor-pointer items-center gap-2 border-b border-border px-3 text-sm last:border-b-0 focus-within:shadow-focus',
                        bulkCause === c ? 'bg-text text-bg' : 'bg-surface',
                      )}
                    >
                      <input
                        type="radio"
                        name="m5-bulk-cause"
                        className="sr-only"
                        checked={bulkCause === c}
                        onChange={() => {
                          setBulkCause(c);
                          setBulkError(null);
                        }}
                        data-testid={`m5-bulk-cause-${c}`}
                      />
                      <span aria-hidden>{bulkCause === c ? '●' : '○'}</span>
                      {tCauses(c)}
                    </label>
                  ))}
                </div>
              </fieldset>
              {cancelsCount > 0 && (
                <Banner variant="warning" role="status">
                  <span data-testid="m5-bulk-cancels-notice">{t('bulkReject.cancelsNotice', { n: cancelsCount })}</span>
                </Banner>
              )}
              <Textarea
                ref={bulkReasonRef}
                label={bulkCause === 'other' ? t('bulkReject.reasonLabel') : t('bulkReject.reasonOptional')}
                hint={t('bulkReject.reasonHint')}
                value={bulkReason}
                maxLength={REJECT_REASON_MAX}
                counter={{ max: REJECT_REASON_MAX }}
                error={bulkReasonError ?? (bulkReason !== '' && !bulkTextOk ? t('rejectReasonInvalid') : undefined)}
                onChange={(e) => {
                  setBulkReason(e.target.value);
                  setBulkReasonError(null);
                }}
                data-testid="m5-bulk-reason"
              />
              <p className="text-sm text-text">{t('bulkReject.notice')}</p>
              {bulkError && (
                <Banner variant="danger" role="alert">
                  <span data-testid="m5-bulk-error">{bulkError}</span>
                </Banner>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Cierre explícito de la solicitud (v1.24 · POST /admin/buylist/:id/reject). Confirmación
          destructiva (DESIGN_SYSTEM §7.6: «rechazar buylist»): resumen de consecuencia + motivo
          OPCIONAL (interno, sin correo) + botón `destructive` a la derecha. No mueve dinero. */}
      <Modal
        open={!!rejectRequestTarget}
        onClose={closeRejectRequest}
        title={t('rejectRequestTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={closeRejectRequest}>
              {tc('cancel')}
            </Button>
            <Button
              variant="destructive"
              loading={rejectRequestMutation.isPending}
              onClick={() =>
                rejectRequestTarget &&
                rejectRequestMutation.mutate({
                  requestId: rejectRequestTarget.id,
                  reason: rejectRequestReason.trim() || undefined,
                })
              }
            >
              {t('rejectRequestConfirm')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {rejectRequestTarget && (
            <p className="text-sm text-muted">
              <span className="tabular font-medium text-text">{rejectRequestTarget.id}</span>
              {' · '}
              {sellerLabel(rejectRequestTarget)}
            </p>
          )}
          <p className="text-sm">{t('rejectRequestConsequence')}</p>
          {/* Motivo OPCIONAL (0–500): interno al AuditLog, NO PII, no se envía correo. */}
          <Input
            label={t('rejectRequestReasonLabel')}
            hint={t('rejectRequestReasonHint')}
            type="text"
            maxLength={REJECT_REASON_MAX}
            value={rejectRequestReason}
            onChange={(e) => setRejectRequestReason(e.target.value)}
          />
          {rejectRequestError && (
            <Banner variant="danger" role="alert" title={tc('errorTitle')}>
              {rejectRequestError}
            </Banner>
          )}
        </div>
      </Modal>

      {/* §25.8 · confirmación §7.6 de «Declinar ahora» y de «Cancelar la oferta» (motivo interno opcional). */}
      <Modal
        open={!!closeAction}
        onClose={closeCloseAction}
        title={closeAction ? tDesk(`${closeAction.kind}.title`) : ''}
        footer={
          <>
            <Button variant="secondary" onClick={closeCloseAction}>
              {tc('cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={closeReasonTooLong}
              loading={closeMutation.isPending}
              data-testid="m5-close-confirm"
              onClick={() =>
                closeAction &&
                !closeReasonTooLong &&
                closeMutation.mutate({ ...closeAction, reason: closeReason })
              }
            >
              {closeAction ? tDesk(`${closeAction.kind}.confirm`) : ''}
            </Button>
          </>
        }
      >
        {closeAction && (
          <div className="flex flex-col gap-3">
            <p className="tabular text-sm font-medium">{closeAction.requestId}</p>
            <p className="leading-[1.7]">{tDesk(`${closeAction.kind}.body`)}</p>
            <Input
              label={tDesk(`${closeAction.kind}.reasonLabel`)}
              hint={tDesk(`${closeAction.kind}.reasonHint`)}
              error={closeReasonTooLong ? tDesk('reasonTooLong') : undefined}
              type="text"
              maxLength={REJECT_REASON_MAX}
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
            />
            {closeError && (
              <Banner variant="danger" role="alert" title={tc('errorTitle')}>
                {closeError}
              </Banner>
            )}
          </div>
        )}
      </Modal>

      {/* Modal de ajuste de precio por carta (decision=adjust + approvedPriceCents) */}
      <Modal
        open={!!adjustTarget}
        onClose={closeAdjust}
        title={t('adjustTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={closeAdjust}>
              {tc('cancel')}
            </Button>
            <Button
              disabled={adjustCents == null || (adjustTarget != null && adjustTarget.item.receivedVersionSet !== true && !completePick(adjustTarget.item, receivedPicks[adjustTarget.item.id]))}
              loading={decisionMutation.isPending && decisionMutation.variables?.decision === 'adjust'}
              onClick={() =>
                adjustTarget &&
                adjustCents != null &&
                decisionMutation.mutate({
                  requestId: adjustTarget.requestId,
                  itemId: adjustTarget.item.id,
                  decision: 'adjust',
                  approvedPriceCents: adjustCents,
                  received: adjustTarget.item.receivedVersionSet === true ? undefined : (completePick(adjustTarget.item, receivedPicks[adjustTarget.item.id]) ?? undefined),
                })
              }
            >
              {t('adjustConfirm')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {adjustTarget && (
            <p className="text-sm text-muted">
              <span lang="en" className="font-medium text-text">{adjustTarget.item.card.name}</span>
              {' · '}
              {t('quoted')}:{' '}
              <span className="tabular">
                {(adjustTarget.item.quotedPriceCents != null ? formatMoneyCents(adjustTarget.item.quotedPriceCents, locale) : '—')}
              </span>
            </p>
          )}
          <Input
            label={t('adjustPriceLabel')}
            type="text"
            inputMode="decimal"
            prefix="MX$"
            value={adjustPrice}
            onChange={(e) => setAdjustPrice(e.target.value)}
          />
          {adjustCents != null && (
            <p className="text-xs text-muted">= {formatMoneyCents(adjustCents, locale)}</p>
          )}
          <p className="text-xs text-muted">{t('adjustHint')}</p>
          {adjustError && (
            <Banner variant="danger" role="alert" title={tc('errorTitle')}>
              {adjustError}
            </Banner>
          )}
        </div>
      </Modal>

      {/* §BUYLIST-FLUJO F1a · Modal SPEI en un paso. Manda SIEMPRE `expectedNetCents`; 409 ⇒ recarga y monto nuevo. */}
      <Modal
        open={revealWarn !== null}
        onClose={() => setRevealWarn(null)}
        title={tCredit('reveal.title')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRevealWarn(null)}>
              {tCredit('reveal.cancel')}
            </Button>
            <Button
              variant="accent"
              onClick={() => {
                if (revealWarn) revealMutation.mutate(revealWarn, { onSuccess: () => refresh() });
                setRevealWarn(null);
              }}
              data-testid="reveal-warn-confirm"
            >
              {tCredit('reveal.confirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-text">{tCredit('reveal.body')}</p>
      </Modal>
      <SpeiPayModal
        req={payTarget ? (all.find((r) => r.id === payTarget) ?? null) : null}
        onClose={closePay}
        onStale={refresh}
        getError={getError}
        onPaid={(requestId, paidNetCents) => {
          closePay();
          // Higiene: al registrar el pago se descarta cualquier CLABE revelada en pantalla.
          setRevealed(null);
          ok(requestId, t('feedback.paid', { amount: paidNetCents != null ? formatMoneyCents(paidNetCents, locale) : '—' }));
        }}
      />
      <CreditPayModal
        req={creditTarget ? (all.find((r) => r.id === creditTarget) ?? null) : null}
        onClose={() => setCreditTarget(null)}
        onStale={refresh}
        onPaid={(requestId, netCents) => {
          setCreditTarget(null);
          ok(requestId, tCredit('paidFeedback', { amount: formatMoneyCents(netCents, locale) }));
        }}
      />
    </div>
  );
}
