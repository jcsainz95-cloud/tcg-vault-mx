import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UserStatus } from '@prisma/client';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { BusinessException } from '../business.exception';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * JwtAuthGuard — Valida el access token (Bearer) y puebla `req.user`.
 * Las rutas marcadas @Public() se dejan pasar sin token.
 *
 * v1.3.1: además de la firma, verifica contra la BD que la cuenta siga activa y que el
 * `tokenVersion` del token coincida con el vigente. Así un reset de contraseña o un
 * soft-delete (que incrementan `User.tokenVersion`) REVOCAN de inmediato las sesiones vivas.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const auth: string | undefined = req.headers['authorization'];
    if (!auth || !auth.startsWith('Bearer ')) {
      // v2.1.7 (I-1) — **401, no 422.** Era el único outlier del archivo: la línea de abajo (token
      // inválido) y las guards hermanas (`roles`, `money-out`, `email-verified`) ya usaban 401.
      //
      // El daño NO es cosmético: el interceptor del cliente filtra por `res.status === 401` para
      // disparar el refresh y limpiar la sesión, así que un 422 **esquivaba esa rama entera** y una
      // sesión sin token acababa en un error genérico en vez de ir al login. «Falta credencial» es
      // exactamente lo que significa 401; 422 dice «tu payload no valida», que aquí es falso.
      throw new BusinessException('UNAUTHENTICATED', 401, 'Missing bearer token');
    }
    const token = auth.slice('Bearer '.length);
    let payload: { sub?: unknown; email?: string | null; role?: string; tv?: unknown; typ?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token, {
        secret: this.config.get<string>('JWT_ACCESS_SECRET'),
        // S-B4: solo se acepta HS256 al verificar (evita algorithm-confusion).
        algorithms: ['HS256'],
      });
    } catch {
      throw new BusinessException('UNAUTHENTICATED', 401, 'Invalid or expired token');
    }
    // C7 rev v1.80.1 (deuda de backend en 114aecf, cerrada aquí; simétrico a `AuthService.refresh`,
    // SEC-C7-RT): la firma no basta. Solo entra lo que `issueTokens` emitió como ACCESS: sin `typ`
    // (un refresh lleva `typ: 'refresh'`, un dispositivo `typ: 'device'`), `sub` string y `tv`
    // NUMÉRICO. Antes `(tv ?? 0)` convertía «sin tv» en «versión 0» y casaba con cuentas que nunca
    // revocaron sesión; y un refresh firmado con el mismo secreto (env.validation ya lo impide,
    // pero la defensa no depende de eso) valía como Bearer.
    if (payload.typ !== undefined || typeof payload.sub !== 'string' || typeof payload.tv !== 'number') {
      throw new BusinessException('UNAUTHENTICATED', 401, 'Invalid or revoked token');
    }

    // Revocación por versión + estado de cuenta (reset/soft-delete/bloqueo).
    // v1.5: se añade `emailVerified` al select para poblar `req.user` (lo usa EmailVerifiedGuard).
    // v1.67: se añade `mustChangePassword` al MISMO select (lo usa PasswordChangeRequiredGuard) —
    // un guard más NO cuesta una consulta más (ARCHITECTURE §4.47.2).
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      // v1.80.9 (§M6-U.2): + `email` ⇒ `req.user.hasEmail` DESDE LA BD (no desde el token), para EmailVerifiedGuard.
      select: { status: true, tokenVersion: true, emailVerified: true, mustChangePassword: true, email: true, phone: true, firstName: true, lastName: true, username: true },
    });
    if (
      !user ||
      user.status === UserStatus.blocked ||
      user.status === UserStatus.deleted ||
      payload.tv !== user.tokenVersion
    ) {
      throw new BusinessException('UNAUTHENTICATED', 401, 'Invalid or revoked token');
    }

    req.user = {
      id: payload.sub,
      email: payload.email ?? null,
      role: payload.role,
      hasEmail: user.email !== null,
      emailVerified: user.emailVerified,
      mustChangePassword: user.mustChangePassword,
      phone: user.phone,
      // §NOMBRE-APELLIDO: para `NameRequiredGuard` (cero consultas extra). `email` ya viaja arriba (del token).
      firstName: user.firstName,
      lastName: user.lastName,
      username: user.username,
      dbEmail: user.email,
    };
    return true;
  }
}
