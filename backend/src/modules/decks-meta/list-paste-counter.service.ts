/**
 * list-paste-counter.service.ts — §USO-FUNCIONES §4 (`docs/API_CONTRACT_USO_FUNCIONES.md`): cuántas veces `POST /decks-meta/paste`
 * dio resultado, por día CDMX. Conteo ANÓNIMO: la tabla solo tiene `day` y `count`.
 *
 * ⛔ Sin usuario, sesión, IP, hash, cookie, texto de la lista, cartas ni hora. El `User-Agent` se lee para descartar robots y
 * no se guarda ni se registra. Best-effort: un fallo solo deja `warn`; sin reintento. Una sola escritura en curso por proceso;
 * lo que llega mientras tanto se acumula en memoria por día y se suma de una vez (§4).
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
  /** Listas aún sin escribir, por día CDMX (el de la lista, no el de la escritura). */
  private readonly pending = new Map<string, number>();
  /** La única escritura en curso de este proceso: una conexión como máximo, aunque la base esté atorada. */
  private writing: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Suma 1 al día CDMX de `now`, salvo robot o `User-Agent` vacío. Nunca lanza. La promesa se resuelve cuando no queda nada
   * pendiente; el controlador no la espera.
   */
  record(userAgent: unknown, now = new Date()): Promise<void> {
    if (isBotUserAgent(userAgent)) return Promise.resolve();
    const day = toMexicoCityDateKey(now);
    this.pending.set(day, (this.pending.get(day) ?? 0) + 1);
    this.writing ??= this.drain();
    return this.writing;
  }

  /** Vacía lo pendiente, un día por escritura. Un lote que falla se pierde (sin reintento); un reinicio pierde lo pendiente. */
  private async drain(): Promise<void> {
    // Cede antes de empezar: `writing` queda asignado antes de que el final de este método pueda volverlo a `null`.
    await null;
    for (let next = this.pending.entries().next(); !next.done; next = this.pending.entries().next()) {
      const [key, n] = next.value;
      this.pending.delete(key);
      try {
        const day = new Date(`${key}T00:00:00.000Z`);
        await this.prisma.listPasteDailyCount.upsert({
          where: { day },
          create: { day, count: n },
          update: { count: { increment: n } },
        });
      } catch (e) {
        this.logger.warn(`contador de listas pegadas no incrementado: se pierden ${n} (${(e as Error).message})`);
      }
    }
    // Sin `await` entre la última comprobación y esta línea: nada puede quedarse pendiente sin escritor.
    this.writing = null;
  }
}
