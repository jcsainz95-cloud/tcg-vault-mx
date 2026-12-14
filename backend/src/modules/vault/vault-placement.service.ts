import { Injectable, Logger, Optional } from '@nestjs/common';
import { MissingReason, PreparationItemStatus, Prisma, Role } from '@prisma/client';
import { MISSING_REASON_VALUES as MISSING_REASON_VALUES_SHARED, PREPARATION_ITEM_STATUS_VALUES } from '../../common/enum-values';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { nullIfBlank } from '../shipments/preparation-view';
import { assertMarkFitsLine, parseAccessoryMarkBody } from '../shipments/accessory-prep';
import { ivaIsIncluded } from '../../common/money';
import { RefundLedgerService } from '../payments/refunds/refund-ledger.service';
import { VaultAccessoryPrepItemDTO, missingRefundPlan, toVaultAccessoryPrepItem } from './vault-accessory-prep';
import {
  VAULT_VERB_TX_OPTIONS,
  VaultPlacementBlockReason,
  activeWithdrawalsOf,
  blockReasonOf,
  customerDrawersOf,
  lockCustomerVaultGate,
  placeableWhere,
  suggestionLocationIds,
  suggestionOf,
} from './vault-placement.rules';
import {
  PLACEMENT_VIEW_INCLUDE,
  PlacementViewRow,
  VaultPlacementDTO,
  VaultPreparationItemDTO,
  VaultPreparationStateDTO,
  byFolio,
  locationRefOf,
  marksSnapshotOf,
  operatorNamesOf,
  placementCorruptionOf,
  preparationStateOf,
  toVaultPlacementDTO,
  toVaultPreparationItem,
} from './vault-preparation.view';

/** La sesión: `placedBy/preparedBy/markedBy` salen de aquí, ⛔ nunca del cuerpo. */
export interface VaultActor {
  id: string;
  role: Role | string;
}

type Tx = Prisma.TransactionClient;

export type VaultPlacementSkipReason = VaultPlacementBlockReason | 'not_picked';
export type VaultPlacementItemResultDTO =
  | { inventoryItemId: string; folio: string; result: 'moved' | 'already_there' }
  // ⭐ v1.80.1 (§M4-SHIP.15.3): la carta marcada `missing` NACE caso «Por reponer» al colocar (o en el 6-bis).
  | { inventoryItemId: string; folio: string; result: 'missing'; caseId: string; missingReason: MissingReason }
  | { inventoryItemId: string; folio: string; result: 'skipped'; reason: VaultPlacementSkipReason };

export type ConfirmVaultPlacementResponse =
  | {
      outcome: 'placed' | 'nothing_to_place';
      placement: VaultPlacementDTO;
      items: VaultPlacementItemResultDTO[];
      /** §BOVEDA-WA-ACC (aditivo): un renglón por accesorio de la colocación; `[]` sin ellos. */
      accessoryItems: VaultAccessoryConfirmResult[];
    }
  | { outcome: 'already_placed'; placement: VaultPlacementDTO };

/** §BOVEDA-WA-ACC (2.4): qué pasó con cada accesorio al confirmar (aditivo en `placed`/`nothing_to_place`). */
export interface VaultAccessoryConfirmResult {
  placementItemId: string;
  accessoryId: string;
  quantity: number;
  missingQty: number;
  /** Unidades que quedaron en el cajón del cliente (`quantity − missingQty` de lo palomeado). */
  custodyQty: number;
  /** El reembolso del faltante (cuando lo hubo): lo ejecuta Stripe después del commit. */
  refundCents: number | null;
}

export interface PrepItemResponse {
  /** §BOVEDA-WA-ACC (2.4): discriminador (`card` = el de siempre; `accessory` = fila de custodia de un accesorio). */
  kind: 'card';
  changed: boolean;
  item: VaultPreparationItemDTO;
  preparation: VaultPreparationStateDTO;
}

export interface PrepAccessoryItemResponse {
  kind: 'accessory';
  changed: boolean;
  item: VaultAccessoryPrepItemDTO;
  preparation: VaultPreparationStateDTO;
}

export interface PreparedResponse {
  outcome: 'prepared' | 'already_prepared';
  placement: VaultPlacementDTO;
  preparation: VaultPreparationStateDTO;
}

export interface UnprepareVaultPlacementResponse {
  outcome: 'unprepared' | 'not_prepared';
  placement: VaultPlacementDTO;
  preparation: VaultPreparationStateDTO;
}

/** Dominio del cuerpo de `PATCH …/prep-items` (clase E: DERIVADO del enum de Prisma, ⛔ lista a mano). */
const PREP_STATUS_VALUES: readonly PreparationItemStatus[] = PREPARATION_ITEM_STATUS_VALUES;
/** ⭐ v1.80.1 (§M4-SHIP.15.2): UN solo modelo de motivo — el mismo enum que el palomeo de envío. */
const MISSING_REASON_VALUES: readonly MissingReason[] = MISSING_REASON_VALUES_SHARED;

/** Una colocación ya cargada con su vista (bajo la puerta, por el mismo `tx`). */
interface LoadedView {
  row: PlacementViewRow;
  items: VaultPreparationItemDTO[];
  names: Map<string, string | null>;
  preparation: VaultPreparationStateDTO;
}

/**
 * ⭐⭐ VaultPlacementService — los CUATRO verbos que escriben una colocación en bóveda
 * (API_CONTRACT §M4-VAULT.5 y .10): palomear (`PATCH …/prep-items/:id`), dar por preparado
 * (`POST …/prepared`), deshacerlo (`DELETE …/prepared`) y colocar (`POST …/confirm`).
 *
 * Las tres reglas que comparten, dichas una vez:
 * 1. **Puerta del cliente** (`lockCustomerVaultGate`) dentro de la transacción, ANTES de leer lo que
 *    deciden, y relectura por el mismo `tx`.
 * 2. **CAS con el estado en el `WHERE`** (`REL-B`): la garantía la da el `updateMany … count === 1`,
 *    ⛔ nunca una lectura previa — el contracargo NO toma la puerta y puede colarse.
 * 3. **Bitácora DENTRO de la transacción** (`tx.auditLog.create`), ⛔ nunca post-commit.
 * ⛔ Ninguno toca dinero, `status/ownerType/ownerUserId/ownershipStatus` de una pieza, ni llama a
 * `tryAutoPublish`; el `confirm` solo escribe `locationId` de las piezas.
 */
@Injectable()
export class VaultPlacementService {
  private readonly logger = new Logger(VaultPlacementService.name);

  constructor(
    private readonly prisma: PrismaService,
    // §BOVEDA-WA-ACC (2.4): el libro de reembolsos del faltante de un accesorio. `@Optional()` por las pruebas que construyen el
    // servicio a mano; sin él, una colocación CON accesorios faltantes lanza (⛔ nunca se cierra sin reembolsar).
    @Optional() private readonly ledger?: RefundLedgerService,
  ) {}

  // ================================================================ lecturas comunes

  /** Colocación con su orden (lo mínimo para 404 / invariantes / puerta). */
  private async loadHead(db: Tx | PrismaService, placementId: string) {
    return db.vaultPlacement.findUnique({
      where: { id: placementId },
      include: {
        order: { select: { orderNumber: true, userId: true, fulfillmentMode: true } },
        location: { select: { id: true, label: true, zone: true } },
      },
    });
  }

  /** Invariantes de la orden (§M4-VAULT.5 paso 3) ⇒ `409 CONFLICT` + log `error`. Devuelve el userId. */
  private assertSane(p: {
    id: string;
    order: { userId: string | null; fulfillmentMode: 'vault' | 'direct_ship' } | null;
  }): string {
    const bad = placementCorruptionOf(p);
    if (bad) {
      this.logger.error(`Colocación corrupta: ${bad}`);
      throw BusinessException.conflict('CONFLICT', `Corrupt vault placement: ${bad}`);
    }
    return p.order!.userId as string;
  }

  /** La vista completa de una colocación (cartas, bloqueo, conteos, nombres) por el `tx` dado. */
  private async loadView(tx: Tx, placementId: string, userId: string): Promise<LoadedView> {
    const row = await tx.vaultPlacement.findUniqueOrThrow({
      where: { id: placementId },
      include: PLACEMENT_VIEW_INCLUDE,
    });
    row.items.sort(byFolio);
    const withdrawals = await activeWithdrawalsOf(
      tx,
      row.items.map((i) => i.inventoryItemId),
    );
    const items = row.items.map((pi) =>
      toVaultPreparationItem(pi, userId, withdrawals.has(pi.inventoryItemId)),
    );
    const names = await operatorNamesOf(tx, [row.preparedByUserId, row.placedByUserId]);
    return { row, items, names, preparation: preparationStateOf(row, items, names) };
  }

  /**
   * ⭐ H-2 (v1.79.3) — EL helper del `409 PLACEMENT_NOT_PENDING` de los cuatro verbos.
   * `placed` ⇒ `{status:'placed', location:{id,label,zone}}` (el cajón donde quedó, nombrable;
   * ⛔ sin `locationId`); `cancelled` ⇒ `{status:'cancelled', cancelReason}`.
   */
  private notPending(p: {
    status: string;
    cancelReason: string | null;
    location: { id: string; label: string; zone: import('@prisma/client').VaultZone } | null;
  }): BusinessException {
    const details =
      p.status === 'placed'
        ? { status: 'placed', location: p.location ? locationRefOf(p.location) : null }
        : { status: 'cancelled', cancelReason: p.cancelReason };
    return BusinessException.conflict(
      'PLACEMENT_NOT_PENDING',
      `Vault placement is ${p.status}`,
      details,
    );
  }

  private async placementDto(tx: Tx, placementId: string): Promise<VaultPlacementDTO> {
    const p = await tx.vaultPlacement.findUniqueOrThrow({
      where: { id: placementId },
      include: {
        order: { select: { orderNumber: true } },
        location: { select: { id: true, label: true, zone: true } },
      },
    });
    const names = await operatorNamesOf(tx, [p.preparedByUserId, p.placedByUserId]);
    return toVaultPlacementDTO(p, names);
  }

  private async audit(
    tx: Tx,
    actor: VaultActor,
    action: string,
    placementId: string,
    after: Record<string, unknown>,
    before?: Record<string, unknown>,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorRole: (actor.role as Role) ?? null,
        action,
        entityType: 'VaultPlacement',
        entityId: placementId,
        ...(before === undefined ? {} : { before: before as Prisma.InputJsonValue }),
        after: after as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
  }

  // ================================================================ PATCH …/prep-items/:id

  /** §M4-VAULT.10 — palomear / marcar faltante / deshacer UNA carta. */
  async markItem(
    placementId: string,
    placementItemId: string,
    body: unknown,
    actor: VaultActor,
  ): Promise<PrepItemResponse | PrepAccessoryItemResponse> {
    // 1. cuerpo: dominio del enum (clase E) ⇒ 400 con `allowed`.
    const status = (body as { status?: unknown } | null)?.status;
    if (typeof status !== 'string' || !(PREP_STATUS_VALUES as readonly string[]).includes(status)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid preparation status', {
        field: 'status',
        allowed: [...PREP_STATUS_VALUES],
      });
    }
    const target = status as PreparationItemStatus;
    // ⭐ v1.80.1 (§M4-VAULT.10 / §M4-SHIP.5): `missingReason` OBLIGATORIO ⇔ `status='missing'`; presente con otro
    // `status`, ausente con `missing`, o fuera del dominio ⇒ `400 {field:'missingReason'}`.
    const rawReason = (body as { missingReason?: unknown } | null)?.missingReason;
    const reasonGiven = rawReason !== undefined && rawReason !== null;
    if (
      (target === 'missing') !== reasonGiven ||
      (reasonGiven && (typeof rawReason !== 'string' || !(MISSING_REASON_VALUES as readonly string[]).includes(rawReason)))
    ) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'missingReason is required with status=missing (and only then)', {
        field: 'missingReason',
        allowed: [...MISSING_REASON_VALUES],
      });
    }
    const missingReason = target === 'missing' ? (rawReason as MissingReason) : null;
    // 2. colocación y carta DE ESTA colocación (⛔ no revelar que la carta existe en otra).
    const head = await this.loadHead(this.prisma, placementId);
    const pi = head
      ? await this.prisma.vaultPlacementItem.findUnique({ where: { id: placementItemId } })
      : null;
    // §BOVEDA-WA-ACC (2.4): el mismo verbo acepta también ids de `VaultPlacementAccessoryItem` (misma puerta y mismas guardas).
    let accessoryItemId: string | null = null;
    if (head && (!pi || pi.placementId !== placementId)) {
      const ai = await this.prisma.vaultPlacementAccessoryItem.findUnique({ where: { id: placementItemId }, select: { id: true, placementId: true } });
      if (ai && ai.placementId === placementId) accessoryItemId = ai.id;
    }
    if (!head || (accessoryItemId === null && (!pi || pi.placementId !== placementId))) {
      throw BusinessException.notFound('NOT_FOUND', 'Vault placement item not found');
    }
    // 3. invariantes.
    const userId = this.assertSane(head);
    // 4. transacción + puerta.
    return this.prisma.$transaction(async (tx) => {
      await lockCustomerVaultGate(tx, userId);
      // 5. bajo la puerta.
      const now = await this.loadHead(tx, placementId);
      if (!now) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
      if (now.status !== 'pending') throw this.notPending(now);
      if (now.preparedAt !== null) {
        throw BusinessException.conflict('PREPARATION_CLOSED', 'Preparation is closed', {
          preparedAt: now.preparedAt.toISOString(),
        });
      }
      if (accessoryItemId !== null) return this.applyAccessoryMark(tx, placementId, userId, accessoryItemId, body, target, missingReason, actor);
      const view = await this.loadView(tx, placementId, userId);
      const current = view.items.find((i) => i.placementItemId === placementItemId)!;
      // 6. una carta bloqueada no se palomea ni se marca faltante (volver a `pending` sí).
      if (target !== 'pending' && current.placeability.kind === 'blocked') {
        throw BusinessException.conflict('PREP_ITEM_BLOCKED', 'Item cannot be placed', {
          reason: current.placeability.reason,
        });
      }
      // 7. doble toque ⇒ 200 sin escribir (⭐ v1.80.1: `prepStatus` Y `missingReason`; cambiar de `not_found` a
      //    `damaged` es un cambio).
      if (current.prepStatus === target && current.missingReason === missingReason) {
        return { kind: 'card' as const, changed: false, item: current, preparation: view.preparation };
      }
      // 8. escribir con los valores LEÍDOS en el WHERE (los CHECK exigen el sello entero o nada).
      const stamp = new Date();
      const data =
        target === 'pending'
          ? { prepStatus: target, prepMarkedAt: null, prepMarkedByUserId: null, missingReason: null }
          : { prepStatus: target, prepMarkedAt: stamp, prepMarkedByUserId: actor.id, missingReason };
      const res = await tx.vaultPlacementItem.updateMany({
        where: { id: placementItemId, prepStatus: current.prepStatus, missingReason: current.missingReason },
        data,
      });
      if (res.count !== 1) {
        // Bajo la puerta solo puede ocurrir si alguien escribió sin tomarla: se dice, no se adivina.
        throw BusinessException.conflict('CONFLICT', 'Preparation mark changed concurrently');
      }
      // 9. bitácora SOLO cuando entra o sale `missing` (el dato que un día moverá dinero).
      if (target === 'missing' || current.prepStatus === 'missing') {
        await this.audit(
          tx,
          actor,
          target === 'missing' ? 'vault_placement.item_missing' : 'vault_placement.item_missing_cleared',
          placementId,
          {
            placementItemId,
            inventoryItemId: current.inventoryItemId,
            folio: current.folio,
            orderId: view.row.orderId,
            missingReason,
          },
        );
      }
      const after = await this.loadView(tx, placementId, userId);
      return {
        kind: 'card' as const,
        changed: true,
        item: after.items.find((i) => i.placementItemId === placementItemId)!,
        preparation: after.preparation,
      };
    }, VAULT_VERB_TX_OPTIONS);
  }

  /**
   * §BOVEDA-WA-ACC (2.4) — palomear / marcar faltante / deshacer UNA fila de custodia de accesorio, DENTRO de la tx de `markItem`
   * (misma puerta del cliente, `PLACEMENT_NOT_PENDING` y `PREPARATION_CLOSED` ya comprobados). El faltante lleva `missingQty`
   * (1..quantity; en un componente de paquete, todo o nada: `missingQty = quantity`). El reembolso NO se escribe aquí: nace al
   * confirmar (mismo momento que el caso «Por reponer» de las cartas), así «deshacer» no mueve dinero.
   */
  private async applyAccessoryMark(
    tx: Tx,
    placementId: string,
    userId: string,
    itemId: string,
    body: unknown,
    target: PreparationItemStatus,
    missingReason: MissingReason | null,
    actor: VaultActor,
  ): Promise<PrepAccessoryItemResponse> {
    const mark = parseAccessoryMarkBody(body);
    const cur = await tx.vaultPlacementAccessoryItem.findUniqueOrThrow({ where: { id: itemId } });
    assertMarkFitsLine(mark, { kind: 'accessory', quantity: cur.quantity });
    if (cur.bundleComponentId !== null && mark.status === 'missing' && mark.missingQty !== cur.quantity) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'an energy of a bundle is missing as a whole (missingQty = quantity)', { field: 'missingQty', max: cur.quantity, min: cur.quantity });
    }
    const missingQty = mark.status === 'missing' ? (mark.missingQty as number) : 0;
    const view = await this.loadView(tx, placementId, userId);
    const respond = async (changed: boolean): Promise<PrepAccessoryItemResponse> => {
      const v = changed ? await this.loadView(tx, placementId, userId) : view;
      const row = v.row.accessoryItems.find((a) => a.id === itemId)!;
      return { kind: 'accessory', changed, item: toVaultAccessoryPrepItem(row, v.row.order), preparation: v.preparation };
    };
    if (cur.prepStatus === target && cur.missingReason === missingReason && cur.missingQty === missingQty) return respond(false);
    const stamp = new Date();
    const data =
      target === 'pending'
        ? { prepStatus: target, prepMarkedAt: null, prepMarkedByUserId: null, missingQty: 0, missingReason: null }
        : { prepStatus: target, prepMarkedAt: stamp, prepMarkedByUserId: actor.id, missingQty, missingReason };
    const res = await tx.vaultPlacementAccessoryItem.updateMany({
      where: { id: itemId, prepStatus: cur.prepStatus, missingQty: cur.missingQty, missingReason: cur.missingReason },
      data,
    });
    if (res.count !== 1) throw BusinessException.conflict('CONFLICT', 'Preparation mark changed concurrently');
    if (target === 'missing' || cur.prepStatus === 'missing') {
      await this.audit(tx, actor, target === 'missing' ? 'vault_placement.accessory_missing' : 'vault_placement.accessory_missing_cleared', placementId, {
        placementItemId: itemId,
        accessoryId: cur.accessoryId,
        orderId: view.row.orderId,
        missingQty,
        missingReason,
      });
    }
    return respond(true);
  }

  // ================================================================ POST …/prepared

  /** §M4-VAULT.10 — dar por preparado. */
  async prepare(placementId: string, actor: VaultActor): Promise<PreparedResponse> {
    const head = await this.loadHead(this.prisma, placementId);
    if (!head) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
    const userId = this.assertSane(head);
    return this.prisma.$transaction(async (tx) => {
      await lockCustomerVaultGate(tx, userId);
      const answer = async (): Promise<PreparedResponse> => {
        const now = await this.loadHead(tx, placementId);
        if (!now) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
        if (now.status !== 'pending') throw this.notPending(now);
        if (now.preparedAt === null) {
          // No hay escritor que lo produzca tras perder el CAS: se dice, no se adivina.
          throw BusinessException.conflict('CONFLICT', 'Vault placement changed concurrently');
        }
        const view = await this.loadView(tx, placementId, userId);
        return {
          outcome: 'already_prepared',
          placement: await this.placementDto(tx, placementId),
          preparation: view.preparation,
        };
      };
      const now = await this.loadHead(tx, placementId);
      if (!now) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
      if (now.status !== 'pending') throw this.notPending(now);
      if (now.preparedAt !== null) return answer(); // 200 idempotente, ⛔ sin escribir ni bitácora
      // 4. conteo bajo la puerta: colocables sin marcar.
      const view = await this.loadView(tx, placementId, userId);
      // §BOVEDA-WA-ACC (2.4): los accesorios sin marcar también cuentan; un paquete con faltante PARCIAL no se da por preparado.
      const accPending = view.row.accessoryItems.filter((a) => a.prepStatus === 'pending').length;
      if (view.preparation.pending + accPending > 0) {
        throw BusinessException.conflict('PREPARATION_INCOMPLETE', 'Preparation is incomplete', {
          pendingCount: view.preparation.pending + accPending,
        });
      }
      const partial = missingRefundPlan(view.row.accessoryItems, view.row.order).bundlePartial;
      if (partial.length > 0) {
        throw BusinessException.conflict('BUNDLE_PARTIAL_MISSING', 'An energy bundle is missing as a whole or not at all', { orderAccessoryLineIds: partial });
      }
      // 5. CAS.
      const stamp = new Date();
      const res = await tx.vaultPlacement.updateMany({
        where: { id: placementId, status: 'pending', preparedAt: null },
        data: { preparedAt: stamp, preparedByUserId: actor.id },
      });
      if (res.count !== 1) return answer(); // lo coló el contracargo ⇒ contesta por estado
      // 6. bitácora (CA #4) en la tx.
      await this.audit(tx, actor, 'vault_placement.prepared', placementId, {
        orderId: view.row.orderId,
        ...marksSnapshotOf(view.items),
      });
      const after = await this.loadView(tx, placementId, userId);
      return {
        outcome: 'prepared',
        placement: await this.placementDto(tx, placementId),
        preparation: after.preparation,
      };
    }, VAULT_VERB_TX_OPTIONS);
  }

  // ================================================================ DELETE …/prepared

  /** §M4-VAULT.10 (v1.79.2) — deshacer «preparado». Conserva las marcas por carta. */
  async unprepare(placementId: string, actor: VaultActor): Promise<UnprepareVaultPlacementResponse> {
    const head = await this.loadHead(this.prisma, placementId);
    if (!head) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
    const userId = this.assertSane(head);
    return this.prisma.$transaction(async (tx) => {
      await lockCustomerVaultGate(tx, userId);
      // 3. bajo la puerta, se relee (y lo mismo si el CAS pierde: contesta por estado).
      const byState = async (): Promise<UnprepareVaultPlacementResponse | null> => {
        const now = await this.loadHead(tx, placementId);
        if (!now) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
        if (now.status !== 'pending') throw this.notPending(now);
        if (now.preparedAt === null) {
          const view = await this.loadView(tx, placementId, userId);
          return {
            outcome: 'not_prepared',
            placement: await this.placementDto(tx, placementId),
            preparation: view.preparation,
          };
        }
        return null;
      };
      const early = await byState();
      if (early) return early;
      const before = await tx.vaultPlacement.findUniqueOrThrow({
        where: { id: placementId },
        select: { preparedAt: true, preparedByUserId: true },
      });
      // 4. CAS con el estado en el WHERE — ⛔ jamás sobre la lectura del paso 3.
      const res = await tx.vaultPlacement.updateMany({
        where: { id: placementId, status: 'pending', preparedAt: { not: null } },
        data: { preparedAt: null, preparedByUserId: null },
      });
      if (res.count !== 1) {
        const again = await byState();
        if (again) return again;
        throw BusinessException.conflict('CONFLICT', 'Vault placement changed concurrently');
      }
      // 5. las marcas se conservan (no se toca VaultPlacementItem). 6. bitácora en la tx.
      const view = await this.loadView(tx, placementId, userId);
      await this.audit(
        tx,
        actor,
        'vault_placement.unprepared',
        placementId,
        { orderId: view.row.orderId, ...marksSnapshotOf(view.items) },
        {
          preparedAt: before.preparedAt ? before.preparedAt.toISOString() : null,
          preparedByUserId: before.preparedByUserId,
        },
      );
      return {
        outcome: 'unprepared',
        placement: await this.placementDto(tx, placementId),
        preparation: view.preparation,
      };
    }, VAULT_VERB_TX_OPTIONS);
  }

  // ================================================================ POST …/confirm

  /** §M4-VAULT.5 — colocar (los 12 pasos + 6-bis de v1.79.3). */
  async confirm(
    placementId: string,
    body: unknown,
    actor: VaultActor,
  ): Promise<ConfirmVaultPlacementResponse> {
    // 1. cuerpo: `locationId` PRESENTE y no-string o en blanco ⇒ 400. Ausente o null ⇒ se decide en 6-bis.
    const raw = (body as { locationId?: unknown } | null)?.locationId;
    if (raw !== undefined && raw !== null && (typeof raw !== 'string' || raw.trim() === '')) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid locationId', {
        field: 'locationId',
      });
    }
    const locationId = typeof raw === 'string' ? raw : null;

    // 2. colocación (atajo de lectura: se repite bajo la puerta).
    const head = await this.loadHead(this.prisma, placementId);
    if (!head) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
    if (head.status !== 'pending') {
      return this.answerConfirmByState(this.prisma, placementId, locationId);
    }
    // 3. invariantes (antes de la puerta: la puerta necesita el userId).
    const userId = this.assertSane(head);

    // §BOVEDA-WA-ACC (2.4): los reembolsos de faltantes de accesorio nacen en la tx y se EJECUTAN (Stripe) después del commit.
    const refundIds: string[] = [];
    const confirmed = await this.prisma.$transaction(async (tx): Promise<ConfirmVaultPlacementResponse> => {
      refundIds.length = 0;
      // 4. puerta del cliente.
      await lockCustomerVaultGate(tx, userId);
      // 5. estado bajo la puerta.
      const now = await this.loadHead(tx, placementId);
      if (!now) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
      if (now.status !== 'pending') return this.answerConfirmByState(tx, placementId, locationId, userId);
      const view = await this.loadView(tx, placementId, userId);
      // 6. preparado precede a colocado (CA #21).
      if (now.preparedAt === null) {
        throw BusinessException.conflict('PLACEMENT_NOT_PREPARED', 'Vault placement is not prepared', {
          preparation: view.preparation,
        });
      }
      const stamp = new Date();
      const drawers = (await customerDrawersOf(tx, [userId])).get(userId) ?? [];
      const suggestion = suggestionOf(drawers);
      const suggestionAudit = {
        source: suggestion.source,
        locationIds: suggestionLocationIds(suggestion),
      };

      // 6-bis. ¿hay algo que guardar? (estable bajo la puerta: las marcas solo cambian sin preparar).
      const cardPickedCount = await tx.vaultPlacementItem.count({
        where: { placementId, prepStatus: 'picked' },
      });
      // §BOVEDA-WA-ACC (2.4): `nothing_to_place` cuenta cartas Y accesorios (una fila con unidades que SE QUEDAN).
      const accStaying = view.row.accessoryItems.filter((a) => a.prepStatus !== 'pending' && a.quantity - a.missingQty > 0);
      const pickedCount = cardPickedCount + accStaying.length;
      if (pickedCount === 0) {
        const res = await tx.vaultPlacement.updateMany({
          where: { id: placementId, status: 'pending', preparedAt: { not: null } },
          data: {
            status: 'cancelled',
            cancelledAt: stamp,
            cancelledByUserId: actor.id,
            cancelReason: 'nothing_to_place',
          },
        });
        if (res.count !== 1) return this.answerConfirmByState(tx, placementId, locationId, userId);
        // ⭐ v1.80.1 (§M4-SHIP.15.3, PS-20): el cierre directo TAMBIÉN abre un caso por cada carta `missing`.
        const results: VaultPlacementItemResultDTO[] = [];
        for (const it of view.items) {
          results.push(it.prepStatus === 'missing' ? await this.openCase(tx, view, it, userId, actor, stamp) : this.unmovedResult(it));
        }
        const accEarly = await this.refundMissingAccessories(tx, view, actor, refundIds);
        await this.audit(tx, actor, 'vault_placement.nothing_to_place', placementId, {
          orderId: view.row.orderId,
          locationId: null,
          requestedLocationId: locationId,
          suggestion: suggestionAudit,
          ...this.resultsAudit(results),
        });
        return {
          outcome: 'nothing_to_place',
          placement: await this.placementDto(tx, placementId),
          items: results,
          accessoryItems: this.accessoryResults(view, accEarly, new Map()),
        };
      }
      if (locationId === null) {
        throw BusinessException.validation('LOCATION_NOT_AVAILABLE', 'A drawer is required', {
          reason: 'location_required',
          pickedCount,
        });
      }

      // 7. el cajón (bajo la puerta, ANTES de reclamar ⇒ un 422 no escribió nada).
      const loc = await tx.vaultLocation.findUnique({ where: { id: locationId } });
      const reject = (reason: string, extra: Record<string, unknown> = {}) =>
        BusinessException.validation('LOCATION_NOT_AVAILABLE', `Drawer not available: ${reason}`, {
          reason,
          ...extra,
        });
      if (!loc) throw reject('not_found');
      if (!loc.isActive) throw reject('inactive');
      if (loc.zone !== 'customer_custody') throw reject('not_customer_custody');
      if (drawers.length > 0 && !drawers.some((d) => d.id === locationId)) {
        // H-5: el MISMO valor que customerDrawers acaba de devolver bajo la puerta (⛔ 2ª consulta).
        throw reject('not_customer_drawer', { customerDrawers: drawers });
      }

      // 8. RECLAMAR la transición (REL-B) — ⛔ jamás sobre una lectura previa.
      const claim = await tx.vaultPlacement.updateMany({
        where: { id: placementId, status: 'pending', preparedAt: { not: null } },
        data: { status: 'placed', placedAt: stamp, placedByUserId: actor.id, locationId },
      });
      if (claim.count !== 1) return this.answerConfirmByState(tx, placementId, locationId, userId);

      // 9-acc. §BOVEDA-WA-ACC (2.4, BWA-9): DESPUÉS del CAS de la colocación (el CHECK de BD exige `placed`), la custodia de cada
      // fila = `quantity − missingQty`; antes de confirmar es 0.
      const custodyOf = new Map<string, number>();
      for (const a of accStaying) {
        const q = a.quantity - a.missingQty;
        const set = await tx.vaultPlacementAccessoryItem.updateMany({ where: { id: a.id, custodyQty: 0 }, data: { custodyQty: q } });
        if (set.count === 1) custodyOf.set(a.id, q);
      }
      const accRefunds = await this.refundMissingAccessories(tx, view, actor, refundIds);

      // 9. mover, carta por carta.
      const orderNumber = nullIfBlank(view.row.order.orderNumber) ?? view.row.orderId;
      const results: VaultPlacementItemResultDTO[] = [];
      for (const it of view.items) {
        if (it.prepStatus === 'missing') {
          // ⭐ v1.80.1 (§M4-SHIP.15.3): nace el caso «Por reponer» — DESPUÉS del CAS de la colocación, bajo la puerta.
          results.push(await this.openCase(tx, view, it, userId, actor, stamp));
          continue;
        }
        if (it.prepStatus !== 'picked') {
          results.push(this.unmovedResult(it));
          continue;
        }
        const piece = await tx.inventoryItem.findUniqueOrThrow({
          where: { id: it.inventoryItemId },
          select: { locationId: true },
        });
        const moved = await tx.inventoryItem.updateMany({
          where: {
            id: it.inventoryItemId,
            ...placeableWhere(userId),
            // ⚠️ La trampa del NULL: `NOT: { locationId: target }` excluye `locationId = NULL`
            // (en SQL `NULL <> x` no es verdadero) ⇒ una carta sin ubicar nunca se colocaría.
            OR: [{ locationId: null }, { locationId: { not: locationId } }],
          },
          data: { locationId },
        });
        if (moved.count === 1) {
          await tx.inventoryMovement.create({
            data: {
              itemId: it.inventoryItemId,
              fromLocationId: piece.locationId,
              toLocationId: locationId,
              fromStatus: 'in_custody',
              toStatus: 'in_custody',
              reason: 'move',
              actorUserId: actor.id,
              note: `colocación en bóveda · ${orderNumber}`,
            },
          });
          results.push({ inventoryItemId: it.inventoryItemId, folio: it.folio, result: 'moved' });
          continue;
        }
        // count 0 ⇒ se relee: ¿ya estaba ahí, o ya no es colocable?
        const again = await tx.inventoryItem.findUniqueOrThrow({
          where: { id: it.inventoryItemId },
          select: { ownerType: true, ownerUserId: true, ownershipStatus: true, status: true, locationId: true },
        });
        const w = await activeWithdrawalsOf(tx, [it.inventoryItemId]);
        const reason = blockReasonOf(again, userId, w.has(it.inventoryItemId));
        if (reason === null && again.locationId === locationId) {
          results.push({ inventoryItemId: it.inventoryItemId, folio: it.folio, result: 'already_there' });
        } else {
          if (reason === null) {
            // Inalcanzable: colocable, fuera del cajón y el UPDATE no la tomó. Se dice, no se adivina.
            this.logger.error(`confirm ${placementId}: pieza ${it.inventoryItemId} colocable y no movida`);
          }
          results.push({
            inventoryItemId: it.inventoryItemId,
            folio: it.folio,
            result: 'skipped',
            reason: reason ?? 'not_in_custody',
          });
        }
      }

      // 10. nada colocado ⇒ placed → cancelled en la misma tx (se conserva el sello de preparación).
      const placedSomething = results.some((r) => r.result === 'moved' || r.result === 'already_there') || custodyOf.size > 0;
      if (!placedSomething) {
        await tx.vaultPlacement.updateMany({
          where: { id: placementId, status: 'placed' },
          data: {
            status: 'cancelled',
            placedAt: null,
            placedByUserId: null,
            locationId: null,
            cancelledAt: stamp,
            cancelledByUserId: actor.id,
            cancelReason: 'nothing_to_place',
          },
        });
      }
      // 11. bitácora (CA #22) DENTRO de la transacción.
      await this.audit(
        tx,
        actor,
        placedSomething ? 'vault_placement.placed' : 'vault_placement.nothing_to_place',
        placementId,
        {
          orderId: view.row.orderId,
          locationId,
          suggestion: suggestionAudit,
          ...this.resultsAudit(results),
        },
      );
      // 12. ⛔ sin correo ni aviso al cliente (P-B: «No»).
      return {
        outcome: (placedSomething ? 'placed' : 'nothing_to_place') as 'placed' | 'nothing_to_place',
        placement: await this.placementDto(tx, placementId),
        items: results,
        accessoryItems: this.accessoryResults(view, accRefunds, custodyOf),
      };
    }, VAULT_VERB_TX_OPTIONS);
    // §BOVEDA-WA-ACC: post-commit, Stripe. Un fallo NO revierte la colocación (la fila queda `requested`/`failed` en el libro).
    if (refundIds.length > 0 && this.ledger) {
      await this.ledger.executeAndNotify(refundIds, { id: actor.id, role: actor.role as Role });
    }
    return confirmed;
  }

  /** Lo que `confirm` informa por cada accesorio de la colocación (§2.4). */
  private accessoryResults(view: LoadedView, refundCents: ReadonlyMap<string, number>, custodyOf: ReadonlyMap<string, number>): VaultAccessoryConfirmResult[] {
    return view.row.accessoryItems.map((a) => ({
      placementItemId: a.id,
      accessoryId: a.accessoryId,
      quantity: a.quantity,
      missingQty: a.missingQty,
      custodyQty: custodyOf.get(a.id) ?? 0,
      refundCents: refundCents.get(a.id) ?? null,
    }));
  }

  /**
   * §BOVEDA-WA-ACC (2.4, BWA-8) — el reembolso AUTOMÁTICO del faltante de cada accesorio `missing`, en la misma tx de `confirm`
   * (bajo la puerta del cliente y tras ganar el CAS de la colocación ⇒ una sola vez): fila `item_missing` con
   * `idempotencyKey = vacc-missing:<itemId>:<missingQty>` (paquete: `vacc-missing:<lineId>:bundle`), CAS `refundedQty + k ≤ quantity`,
   * y ⛔ sin devolver a existencias (la unidad faltante no existe). Devuelve `itemId → centavos` y empuja los ids de fila a
   * `refundIds` (Stripe va después del commit).
   */
  private async refundMissingAccessories(tx: Tx, view: LoadedView, actor: VaultActor, refundIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const order = view.row.order;
    const plan = missingRefundPlan(view.row.accessoryItems, order);
    if (plan.rows.length === 0) return out;
    if (order.status !== 'settled' || !ivaIsIncluded(order.priceConvention)) {
      // Como el plan del envío directo: una orden que ya no está liquidada no se reembolsa por faltante (ya se reembolsó entera).
      this.logger.warn(`confirm ${view.row.id}: faltante de accesorio sin reembolso (orden ${order.orderNumber ?? order.id} en ${order.status}).`);
      return out;
    }
    if (!this.ledger) throw new Error('RefundLedgerService no disponible: no se puede reembolsar un faltante de accesorio');
    const refundActor = { id: actor.id, role: actor.role as Role };
    await this.ledger.assertOperatorCap(tx, refundActor, plan.rows.reduce((a, r) => a + r.components.amountCents, 0));
    for (const r of plan.rows) {
      const cas = await tx.$executeRaw`
        UPDATE "OrderAccessoryLine" SET "refundedQty" = "refundedQty" + ${r.accessoryQty}::int
         WHERE id = ${r.orderAccessoryLineId} AND "refundedQty" + ${r.accessoryQty}::int <= quantity`;
      if (cas !== 1) throw BusinessException.conflict('ACCESSORY_REFUND_EXCEEDS', 'More units than remain refundable', { orderAccessoryLineId: r.orderAccessoryLineId });
    }
    const created = await this.ledger.createRows(
      tx,
      plan.rows.map((r) => ({
        idempotencyKey: r.idempotencyKey,
        kind: 'item_missing' as const,
        orderId: order.id,
        orderAccessoryLineId: r.orderAccessoryLineId,
        vaultPlacementAccessoryItemId: r.itemId,
        accessoryQty: r.accessoryQty,
        missingReason: r.missingReason,
        components: r.components,
      })),
      refundActor,
    );
    for (const row of created) {
      refundIds.push(row.id);
      if (row.vaultPlacementAccessoryItemId) out.set(row.vaultPlacementAccessoryItemId, row.amountCents);
    }
    return out;
  }

  /**
   * ⭐ v1.80.1 (§M4-SHIP.15.3) — NACIMIENTO del caso «Por reponer» en una COMPRA A BÓVEDA: CAS de la pieza con `P` en
   * el `WHERE` → `lost|damaged` (⛔ dueño y `locationId` sin cambio: se le DEBE esa carta), movimiento con el actor
   * (la merma con firma) y `ReplacementCase{ source:'vault_purchase' }` + bitácora `replacement_case.opened`.
   * `count = 0` ⇒ `skipped` con su razón (la pieza dejó de ser del cliente: contracargo) y ⛔ sin caso.
   * ⛔ Cero dinero. Un duplicado bajo la puerta (`placementItemId @unique`, índice parcial `open` por pieza) es un
   * defecto ⇒ `P2002` ⇒ `409 CONFLICT`, rollback.
   */
  private async openCase(
    tx: Tx,
    view: LoadedView,
    it: VaultPreparationItemDTO,
    userId: string,
    actor: VaultActor,
    stamp: Date,
  ): Promise<VaultPlacementItemResultDTO> {
    const reason = it.missingReason as MissingReason;
    const toStatus = reason === 'damaged' ? 'damaged' : 'lost';
    const piece = await tx.inventoryItem.findUniqueOrThrow({ where: { id: it.inventoryItemId }, select: { locationId: true } });
    const cas = await tx.inventoryItem.updateMany({
      where: { id: it.inventoryItemId, ...placeableWhere(userId) },
      data: { status: toStatus },
    });
    if (cas.count !== 1) {
      const again = await tx.inventoryItem.findUniqueOrThrow({
        where: { id: it.inventoryItemId },
        select: { ownerType: true, ownerUserId: true, ownershipStatus: true, status: true },
      });
      const w = await activeWithdrawalsOf(tx, [it.inventoryItemId]);
      return {
        inventoryItemId: it.inventoryItemId,
        folio: it.folio,
        result: 'skipped',
        reason: blockReasonOf(again, userId, w.has(it.inventoryItemId)) ?? 'not_in_custody',
      };
    }
    const orderNumber = nullIfBlank(view.row.order.orderNumber) ?? view.row.orderId;
    let caseId: string;
    try {
      const c = await tx.replacementCase.create({
        data: {
          source: 'vault_purchase',
          placementItemId: it.placementItemId,
          customerUserId: userId,
          originalInventoryItemId: it.inventoryItemId,
          missingReason: reason,
          originOrderItemId: it.orderItemId,
          openedAt: stamp,
          openedByUserId: actor.id,
        },
        select: { id: true },
      });
      caseId = c.id;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw BusinessException.conflict('CONFLICT', 'A replacement case already exists for this piece');
      }
      throw e;
    }
    await tx.inventoryMovement.create({
      data: {
        itemId: it.inventoryItemId,
        fromLocationId: piece.locationId,
        toLocationId: piece.locationId,
        fromStatus: 'in_custody',
        toStatus,
        reason: toStatus,
        actorUserId: actor.id,
        note: `${orderNumber} · no salió al preparar (${reason}) · caso ${caseId}`,
      },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorRole: (actor.role as Role) ?? null,
        action: 'replacement_case.opened',
        entityType: 'ReplacementCase',
        entityId: caseId,
        after: {
          source: 'vault_purchase',
          customerUserId: userId,
          originalInventoryItemId: it.inventoryItemId,
          folio: it.folio,
          missingReason: reason,
          originOrderItemId: it.orderItemId,
          placementId: view.row.id,
        },
      },
      select: { id: true },
    });
    return { inventoryItemId: it.inventoryItemId, folio: it.folio, result: 'missing', caseId, missingReason: reason };
  }

  /** Resultado de una carta que NO se mueve (paso 9) y no es `missing`: `skipped` con su razón. */
  private unmovedResult(it: VaultPreparationItemDTO): VaultPlacementItemResultDTO {
    return {
      inventoryItemId: it.inventoryItemId,
      folio: it.folio,
      result: 'skipped',
      reason: it.placeability.kind === 'blocked' ? it.placeability.reason : 'not_picked',
    };
  }

  private resultsAudit(results: VaultPlacementItemResultDTO[]) {
    return {
      moved: results.filter((r) => r.result === 'moved').map((r) => r.inventoryItemId),
      alreadyThere: results.filter((r) => r.result === 'already_there').map((r) => r.inventoryItemId),
      missing: results
        .filter((r): r is Extract<VaultPlacementItemResultDTO, { result: 'missing' }> => r.result === 'missing')
        .map((r) => ({ id: r.inventoryItemId, caseId: r.caseId, missingReason: r.missingReason })),
      skipped: results
        .filter((r): r is Extract<VaultPlacementItemResultDTO, { result: 'skipped' }> => r.result === 'skipped')
        .map((r) => ({ id: r.inventoryItemId, reason: r.reason })),
    };
  }

  /**
   * La tabla de respuestas del `confirm` para una colocación que NO está `pending` (pasos 2, 5 y la
   * pérdida del CAS): ya `placed` en el MISMO cajón ⇒ `200 already_placed` (⛔ sin escribir); en otro
   * cajón, o sin cajón en el cuerpo ⇒ `409 {placed, location}`; `cancelled` ⇒ `409 {cancelled, …}`.
   */
  private async answerConfirmByState(
    db: Tx | PrismaService,
    placementId: string,
    locationId: string | null,
    userId?: string,
  ): Promise<ConfirmVaultPlacementResponse> {
    const p = await this.loadHead(db, placementId);
    if (!p) throw BusinessException.notFound('NOT_FOUND', 'Vault placement not found');
    if (p.status === 'placed' && locationId !== null && p.locationId === locationId) {
      const names = await operatorNamesOf(db as Tx, [p.preparedByUserId, p.placedByUserId]);
      return { outcome: 'already_placed', placement: toVaultPlacementDTO(p, names) };
    }
    if (p.status === 'pending') {
      // Perdió el CAS contra un «deshacer preparado» (solo alcanzable sin la puerta — defensa en
      // profundidad, §M4-VAULT.10): la tabla dice `409 PLACEMENT_NOT_PREPARED`.
      if (p.preparedAt === null && userId !== undefined) {
        const view = await this.loadView(db as Tx, placementId, userId);
        throw BusinessException.conflict('PLACEMENT_NOT_PREPARED', 'Vault placement is not prepared', {
          preparation: view.preparation,
        });
      }
      // `pending` y preparada tras perder el CAS: no hay escritor que lo produzca. Se dice, no se adivina.
      throw BusinessException.conflict('CONFLICT', 'Vault placement changed concurrently');
    }
    throw this.notPending(p);
  }
}
