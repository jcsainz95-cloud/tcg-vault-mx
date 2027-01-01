/**
 * list-paste-counter.service.ts — §USO-FUNCIONES §4 (`docs/API_CONTRACT_USO_FUNCIONES.md`): cuántas veces `POST /decks-meta/paste`
 * dio resultado, por día CDMX. Conteo ANÓNIMO: la tabla solo tiene `day` y `count`.
 *
 * ⛔ Sin usuario, sesión, IP, hash, cookie, texto de la lista, cartas ni hora. El `User-Agent` se lee para descartar robots y
 * no se guarda ni se registra. Best-effort (patrón d4): un fallo solo deja `warn`; sin reintento.
 *
 * Vive aquí (y no en Marketing) para no crear dependencia entre módulos: solo usa Prisma (@Global). `isBotUserAgent` es una
 * función pura importada del fichero, no del módulo de demanda.
 */
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { toMexicoCityDateKey } from '../../common/business-days';
import { isBotUserAgent } from '../demand/demand-search.service';

@Injectable()
export class ListPasteCounterService {
  private readonly logger = new Logger(ListPasteCounterService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Suma 1 al día CDMX de `now`, salvo robot o `User-Agent` vacío. Nunca lanza. */
  async record(userAgent: unknown, now = new Date()): Promise<void> {
    if (isBotUserAgent(userAgent)) return;
    try {
      const day = new Date(`${toMexicoCityDateKey(now)}T00:00:00.000Z`);
      await this.prisma.listPasteDailyCount.upsert({
        where: { day },
        create: { day, count: 1 },
        update: { count: { increment: 1 } },
      });
    } catch (e) {
      this.logger.warn(`contador de listas pegadas no incrementado (${(e as Error).message})`);
    }
  }
}
