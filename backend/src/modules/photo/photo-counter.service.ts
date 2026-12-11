import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * photo-counter.service.ts — §FOTO FT-28/38/39. Contadores atómicos con tope: `UPDATE … SET n = n + 1 WHERE n < tope` (aquí como
 * `INSERT … ON CONFLICT DO UPDATE … WHERE`), de modo que N solicitudes paralelas con tope T dejan pasar EXACTAMENTE T.
 * Llaves: `user:<id>:<día MX>`, `global:<día MX>`, `psa:<día MX>`, `rate:<id>:<minuto>`.
 */
@Injectable()
export class PhotoCounterService {
  constructor(private readonly prisma: PrismaService) {}

  /** Toma un lugar. `true` ⇒ dentro del tope. Con tope ≤ 0 nunca pasa. */
  async take(key: string, cap: number): Promise<boolean> {
    if (!(cap > 0)) return false;
    const rows = await this.prisma.$queryRaw<{ n: number }[]>`
      INSERT INTO "PhotoCounter" ("key", "n", "updatedAt") VALUES (${key}, 1, now())
      ON CONFLICT ("key") DO UPDATE SET "n" = "PhotoCounter"."n" + 1, "updatedAt" = now()
      WHERE "PhotoCounter"."n" < ${cap}
      RETURNING "n"`;
    return rows.length === 1;
  }

  /** Devuelve un lugar (la llamada no llegó a gastar: 503 del proveedor, reclamo perdido). Nunca baja de 0. */
  async release(key: string): Promise<void> {
    await this.prisma.$executeRaw`UPDATE "PhotoCounter" SET "n" = GREATEST("n" - 1, 0), "updatedAt" = now() WHERE "key" = ${key}`;
  }

  async count(key: string): Promise<number> {
    const r = await this.prisma.photoCounter.findUnique({ where: { key } });
    return r?.n ?? 0;
  }

  /** Limpieza barata de contadores viejos (los de minuto en 10 min; los del día en 3 días). Best-effort. */
  async sweep(): Promise<void> {
    await this.prisma.$executeRaw`DELETE FROM "PhotoCounter" WHERE ("key" LIKE 'rate:%' AND "updatedAt" < now() - interval '10 minutes') OR "updatedAt" < now() - interval '3 days'`;
  }
}
