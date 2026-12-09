import { Body, Controller, HttpCode, Ip, Post, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowPasswordChangeRequired } from '../../common/decorators/allow-password-change-required.decorator';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { SIGNUP_DAY_THROTTLER, SIGNUP_THROTTLER, SignupThrottle } from '../../common/throttle/signup-throttle';
import {
  AccountSetupDto,
  ChangePasswordDto,
  ForgotPasswordDto,
  GoogleLoginDto,
  GoogleCompleteDto,
  LoginDto,
  RefreshDto,
  RegisterDto,
  RegisterEmailOnlyDto,
  ResetPasswordDto,
  SetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';
import { PasswordAttemptsRetryAfterInterceptor } from './retry-after.interceptor';

const HOUR_MS = 60 * 60 * 1000;

// v1.80 (C7): `Retry-After` en `429 TOO_MANY_PASSWORD_ATTEMPTS` (login y change-password).
@UseInterceptors(PasswordAttemptsRetryAfterInterceptor)
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // SEC-C1: registro público → límite estrecho por IP para frenar abuso/creación masiva.
  // v1.117 (§CTA.4): además el cubo `signup` (5/min por IP) COMPARTIDO con `register/email-only` — 5 entre los dos.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @SignupThrottle(SIGNUP_THROTTLER)
  @Public()
  @Post('register')
  @HttpCode(201)
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  // v1.117⟨cuenta-correo⟩ (§CTA.4): alta con SOLO el correo (carrito/upsell). `409 EMAIL_TAKEN` revela la existencia
  // (decisión del dueño, P-CTA-3) y se acota: `signup` compartido con `register` (5/min/IP) y `signup-day` (30/24 h/IP).
  // Con un `Bearer` válido lo ignora (es público).
  @SignupThrottle(SIGNUP_THROTTLER, SIGNUP_DAY_THROTTLER)
  @Public()
  @Post('register/email-only')
  @HttpCode(201)
  registerEmailOnly(@Body() dto: RegisterEmailOnlyDto, @Ip() ip: string) {
    return this.auth.registerEmailOnly(dto, ip);
  }

  // v1.117 (§CTA.4): el enlace «Termina tu cuenta» (nombre + contraseña). Público; 10/min por IP. Sin sesión en la respuesta.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Public()
  @Post('account-setup')
  @HttpCode(200)
  accountSetup(@Body() dto: AccountSetupDto) {
    return this.auth.accountSetup(dto);
  }

  // v1.117 (§CTA.4, I-4): contraseña SIN la actual, solo con `accountSetupPending`. Solo `customer`; 5/min por IP.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Roles(Role.customer)
  @Post('set-password')
  @HttpCode(200)
  setPassword(@CurrentUser('id') userId: string, @Body() dto: SetPasswordDto, @Ip() ip: string) {
    return this.auth.setPassword(userId, dto, ip);
  }

  // SEC-C1: login público sin lockout era el vector de toma de cuenta admin por fuerza
  // bruta. Se limita a 5 intentos/min por IP (los fallos también consumen cupo).
  // v1.80 (C7): ADEMÁS, límite por CUENTA en el servicio (el tope por IP le cree al atacante
  // desde dónde viene; el de cuenta no — `AuthService.login`, §4.57).
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  // v1.1: login/registro con Google (ID token verificado server-side). Mismo shape que /login.
  // Límite estrecho por IP (igual que /login) para frenar abuso.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Public()
  @Post('google')
  @HttpCode(200)
  google(@Body() dto: GoogleLoginDto) {
    return this.auth.google(dto.idToken);
  }

  // §CELULAR-ALTA (v2 §6.2): completa el alta de Google con el celular (token firmado de 15 min). Mismo límite que /auth/google.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Public()
  @Post('google/complete')
  @HttpCode(200)
  googleComplete(@Body() dto: GoogleCompleteDto) {
    return this.auth.googleComplete(dto.signupToken, dto.phone, dto.firstName, dto.lastName, dto.name);
  }

  // SEC-C1: refresh también público; límite algo más holgado para clientes legítimos.
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  // v1.67: en la allowlist de PASSWORD_CHANGE_REQUIRED (rendirse siempre se permite).
  // v1.71 (SEC-CR-1): DEJA de ser no-op. Revoca TODAS las sesiones de la cuenta vía
  // `tokenVersion +1` (decisión del dueño 2026-09-14). El actor viene de una sesión válida
  // (sin @Public ⇒ el guard ya lo autenticó), así que `id` siempre está disponible.
  @AllowPasswordChangeRequired()
  @Post('logout')
  @HttpCode(204)
  logout(@CurrentUser('id') userId: string) {
    return this.auth.logout(userId);
  }

  // v1.67 (Stream A · P-75, contrato §1 «Cambiar la propia contraseña»): AUTENTICADO, cualquier rol.
  // Rate-limit 5/min/IP (paridad con login: con una sesión robada es una superficie de adivinación
  // de la contraseña real). En la allowlist de PASSWORD_CHANGE_REQUIRED: es la salida.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @AllowPasswordChangeRequired()
  @Post('change-password')
  @HttpCode(200)
  changePassword(@CurrentUser('id') userId: string, @Body() dto: ChangePasswordDto, @Ip() ip: string) {
    return this.auth.changePassword(userId, dto, ip);
  }

  // ---------------- v1.5: verificación de correo + recuperación self-service ----------------

  // AUTENTICADO (customer+): usa el email de la sesión (sin body → cero enumeración).
  // Rate-limit 3/h/usuario en servicio; backstop IP aquí. ARCHITECTURE §4.11.
  @Throttle({ default: { ttl: HOUR_MS, limit: 10 } })
  @Post('verify-email/resend')
  @HttpCode(200)
  resendVerification(@CurrentUser('id') userId: string, @Ip() ip: string) {
    return this.auth.resendVerification(userId, ip);
  }

  // Público (el link se abre desde el correo, quizá sin sesión). Rate-limit 10/min/IP.
  // v1.117.2 (D-CTA-12): `{token, password}` | `{token, newPassword}`; la página NO llama al cargar (PT-CTA-8).
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Public()
  @Post('verify-email')
  @HttpCode(200)
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto);
  }

  // Público. SIEMPRE 200 (anti-enumeración). Rate-limit 10/h/IP (+ tope por email en servicio).
  // v1.117.2 (D-CTA-14): responde ANTES de buscar la cuenta; el trabajo corre en proceso tras responder.
  @Throttle({ default: { ttl: HOUR_MS, limit: 10 } })
  @Public()
  @Post('forgot-password')
  @HttpCode(200)
  forgotPassword(@Body() dto: ForgotPasswordDto, @Ip() ip: string) {
    return this.auth.forgotPassword(dto.email, ip);
  }

  // Público. Consume el token de reset. Rate-limit 10/min/IP.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Public()
  @Post('reset-password')
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.password);
  }
}
