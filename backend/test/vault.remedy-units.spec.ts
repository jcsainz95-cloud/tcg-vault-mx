/** §BOVEDA-REMEDIAR — reglas puras del costo (BR-5) y blindaje de roles/contrato del endpoint. */
import { Role } from '@prisma/client';
import { costFromMarket, REMEDY_COST_PCT } from '../src/modules/vault/vault-remedy.service';
import { AdminVaultsController } from '../src/modules/vault/admin-vaults.controller';
import { RemedyDto } from '../src/modules/vault/dto/remedy.dto';
import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';

describe('§BOVEDA-REMEDIAR — costo y contrato', () => {
  it('70 % del mercado en centavos ENTEROS, redondeo al más cercano', () => {
    expect(REMEDY_COST_PCT).toBe(70);
    expect(costFromMarket(10000)).toBe(7000);
    expect(costFromMarket(10001)).toBe(7001);
    expect(costFromMarket(1)).toBe(1);
    expect(costFromMarket(3)).toBe(2);
    expect(Number.isInteger(costFromMarket(12345))).toBe(true);
  });
  it('el controlador sigue siendo vault_operator + super_admin (sin cliente)', () => {
    const roles = Reflect.getMetadata('roles', AdminVaultsController) as Role[] | undefined;
    expect(roles).toEqual([Role.vault_operator, Role.super_admin]);
  });
  it('DTO: clave 8-64, costo entero (el rango 0…mercado lo da el servicio: 422), confirmOutcome acotado', () => {
    const bad = (o: object) => validateSync(plainToInstance(RemedyDto, o)).length > 0;
    expect(bad({ idempotencyKey: 'corta' })).toBe(true);
    expect(bad({ idempotencyKey: 'x'.repeat(65) })).toBe(true);
    expect(bad({ idempotencyKey: 'clave-valida', costCents: -1 })).toBe(false); // negativo ⇒ 422 COST_OUT_OF_RANGE en el servicio, no 400
    expect(bad({ idempotencyKey: 'clave-valida', costCents: 1.5 })).toBe(true);
    expect(bad({ idempotencyKey: 'clave-valida', confirmOutcome: 'otra' })).toBe(true);
    expect(bad({ idempotencyKey: 'clave-valida', costCents: 0, confirmOutcome: 'created' })).toBe(false);
  });
});
