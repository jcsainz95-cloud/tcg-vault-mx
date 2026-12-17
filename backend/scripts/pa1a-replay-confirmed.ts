/**
 * PA-1a (§PRECIOS-AUTO) — réplica de SOLO LECTURA: para cada set que el dueño ya confirmó (`cardGroupVia='confirmed'`), ¿la regla G-1…G-5 elige SU grupo?
 *
 * ```bash
 * cd backend && npx ts-node scripts/pa1a-replay-confirmed.ts --fx=18.5
 * ```
 * No escribe NADA (ni bitácora). Llama a TCGCSV (lectura pública, sin costo) con tope de 1000 llamadas. `--fx` = tipo de cambio USD→MXN para C3 (default 18).
 * Base: `DATABASE_URL` (nunca se imprime). Salida: una línea JSON `{n,k,evaluated,errors,differ[]}`. Criterio para pasar a PA-2: k = N y 0 vetos C1-C3 sobre confirmados.
 */
import 'reflect-metadata';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { TcgcsvCatalogClient } from '../src/modules/pricing/providers/tcgcsv-singles.provider';
import { AutoConfirmShadowService } from '../src/modules/catalog/auto-confirm-shadow.service';

async function main(): Promise<void> {
  const fxArg = process.argv.find((a) => a.startsWith('--fx='));
  const rate = fxArg ? Number(fxArg.slice(5)) : 18;
  if (!Number.isFinite(rate) || rate <= 0) {
    process.stderr.write('uso: --fx=<número > 0>\n');
    process.exit(64);
  }
  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const client = new TcgcsvCatalogClient();
    const svc = new AutoConfirmShadowService(prisma, new AuditService(prisma), client, { getCurrent: async () => ({ rate, bufferPct: 0 }) } as never);
    const groups = await client.listGroups();
    process.stdout.write(`${JSON.stringify(await svc.replayConfirmed(groups))}\n`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => {
  process.stderr.write(`error: ${(e as Error).message}\n`);
  process.exit(1);
});
