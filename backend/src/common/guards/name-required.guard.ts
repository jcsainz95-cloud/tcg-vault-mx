import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRE_NAME_KEY } from '../decorators/require-name.decorator';
import { BusinessException } from '../business.exception';
import { isNameRequired, type NameState } from '../../modules/users/person-name';

/**
 * §NOMBRE-APELLIDO (API_CONTRACT_NOMBRE_APELLIDO §3): en rutas con `@RequireName()`, `isNameRequired({ ...user, email: user.dbEmail ?? user.email })` ⇒ 422 NAME_REQUIRED antes
 * de cualquier efecto. Solo `customer` (el staff no se evalúa, §5). `req.user` lo puebla JwtAuthGuard desde la BD (mismo select).
 */
@Injectable()
export class NameRequiredGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<boolean | undefined>(REQUIRE_NAME_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;
    const user = context.switchToHttp().getRequest().user as
      | (NameState & { role?: string; dbEmail?: string | null })
      | undefined;
    if (!user) throw new BusinessException('UNAUTHENTICATED', 401, 'Not authenticated');
    if (user.role !== 'customer') return true;
    if (isNameRequired({ ...user, email: user.dbEmail ?? user.email })) {
      throw BusinessException.validation('NAME_REQUIRED', 'First name and last name are required on the account', {
        field: 'firstName',
      });
    }
    return true;
  }
}
