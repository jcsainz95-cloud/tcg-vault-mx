import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import { Public } from '../../common/decorators/public.decorator';
import { OrderRetryService } from './order-retry.service';

export class OrderRetryResolveDto {
  /** El token viaja en el CUERPO (nunca en la ruta): fuera de access logs, `Referer` y cachés. */
  @IsString() @MaxLength(200) token!: string;
}

/** §PEDIDOS-FALLIDOS §5 — público, sin sesión; 20/min por IP; respuesta sin PII ni precios. */
@Controller()
export class OrderRetryController {
  constructor(private readonly retry: OrderRetryService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('orders/retry/resolve')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  resolve(@Body() dto: OrderRetryResolveDto) {
    return this.retry.resolve(dto.token);
  }
}
