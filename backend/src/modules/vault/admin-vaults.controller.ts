import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ActorThrottlerGuard } from '../admin/actor-throttler.guard';
import { RemedyDto } from './dto/remedy.dto';
import { VaultRemedyService } from './vault-remedy.service';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminVaultsService } from './admin-vaults.service';
import { MasterSetService } from '../inventory/master-set.service';
import { VaultPhysicalInventoryService } from './vault-physical-inventory.service';

/**
 * AdminVaultsController (v1.20-master-set-everywhere, §4.20a/§4.20c) — vista (ii): admin viendo
 * bóvedas de clientes. `vault_operator+`. LECTURA PURA (soporte/operación): sin acciones de
 * captura/publicación/ajuste/venta y SIN `buyable` (solo existe en la vista (iii) del cliente).
 * El shape es el MISMO contrato master-set con scope=user_vault y `owner` CON email.
 */
@Controller('admin/vaults')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminVaultsController {
  constructor(
    private readonly adminVaults: AdminVaultsService,
    private readonly masterSets: MasterSetService,
    private readonly physical: VaultPhysicalInventoryService,
    private readonly remedy: VaultRemedyService,
  ) {}

  /** GET /admin/vaults — lista de clientes con bóveda (valuación = misma base del portafolio §3). */
  @Get()
  list(
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('sort') sort = 'value_desc',
  ) {
    return this.adminVaults.list({
      q,
      page: Math.max(1, parseInt(page, 10) || 1),
      pageSize: Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)),
      sort,
    });
  }

  /** GET /admin/vaults/:userId/master-sets — índice master set de la bóveda del cliente. 404 si no existe. */
  @Get(':userId/master-sets')
  masterSetIndex(
    @Param('userId') userId: string,
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('sort') sort = 'release_desc',
  ) {
    return this.masterSets.index(
      {
        q,
        page: Math.max(1, parseInt(page, 10) || 1),
        pageSize: Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)),
        sort,
      },
      { kind: 'user_vault', userId },
      { includeOwnerEmail: true }, // vista admin (ii): owner CON email; SIN buyable
    );
  }

  /** GET /admin/vaults/:userId/master-sets/:setId — binder de la bóveda del cliente (read-only). */
  @Get(':userId/master-sets/:setId')
  masterSetBinder(@Param('userId') userId: string, @Param('setId') setId: string) {
    return this.masterSets.binder(
      setId,
      { kind: 'user_vault', userId },
      { includeOwnerEmail: true }, // SIN buyable: vista operativa, no de compra (§4.20d)
    );
  }

  /**
   * v1.23-sealed-sales (§M1) — pestaña «Sellado» de la bóveda de un cliente (hermana admin de
   * GET /vault/sealed). Mismo shape con `owner` (name/email). Lectura pura. 404 si usuario inexistente.
   */
  @Get(':userId/sealed')
  sealed(
    @Param('userId') userId: string,
    @Query('sealedSubtype') sealedSubtype?: string,
    @Query('condition') condition?: string,
    @Query('sort') sort?: string,
  ) {
    return this.adminVaults.sealed(userId, { sealedSubtype, condition, sort });
  }

  /** §BOVEDA-WA-ACC (2.5) — los accesorios en custodia de un cliente (staff). 404 si el usuario no existe. ⛔ Sin valuación. */
  @Get(':userId/accessories')
  accessories(@Param('userId') userId: string) {
    return this.adminVaults.accessories(userId);
  }

  /**
   * ⭐ v1.79.1 (§M4-VAULT.11) — inventario FÍSICO esperado del cliente: su cajón y qué cartas deben
   * estar ahí, con el estado físico de cada una. ⛔ Sin valuación (no llama a `pricing`). Mismo guard y
   * mismo `404` que sus hermanas. Lectura pura.
   */
  @Get(':userId/physical-inventory')
  physicalInventory(@Param('userId') userId: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.physical.forCustomer(userId, user.role);
  }

  /**
   * §BOVEDA-REMEDIAR — «Ya la tengo · agregar a bóveda». Operador y súper-admin; `costCents` y el dinero de la respuesta solo súper-admin
   * (el servicio lo aplica). ⛔ No mueve dinero del cliente. Throttle por usuario.
   */
  @Post(':userId/unassigned-lines/:orderItemId/remedy')
  @HttpCode(200)
  @UseGuards(ActorThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  remedyLine(
    @Param('userId') userId: string,
    @Param('orderItemId') orderItemId: string,
    @Body() dto: RemedyDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    return this.remedy.remedy(userId, orderItemId, dto, user);
  }
}
