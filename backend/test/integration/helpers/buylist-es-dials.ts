/**
 * buylist-es-dials.ts — fija a mano los diales de §BUYLIST-ES para una suite que prueba el comportamiento EN de hoy.
 *
 * La migración `buylist_es_enable` deja `buylist_spanish_enabled` y `buylist_league_enabled` en `true` (API_CONTRACT_BUYLIST_ES §1, §8) y, con
 * el dial del español encendido, aprobar/ajustar sin versión confirmada devuelve 409 `VERSION_NOT_CONFIRMED` (§4.7). Una suite que aprueba
 * líneas EN normales sin mandar `receivedLanguage` no puede depender del valor que deje una migración: lo APAGA aquí, por fixture, y lo devuelve
 * a como estaba en `afterAll`. (Las suites que sí prueban la versión recibida —`buylist-es-f*`— fijan sus propios diales y mandan lo recibido.)
 */
import type { PrismaClient } from '@prisma/client';

export const BUYLIST_ES_DIAL_KEYS = ['buylist_spanish_enabled', 'buylist_league_enabled'] as const;

/** Apaga los dos diales y devuelve la función que deja cada clave como estaba (fila ausente ⇒ se borra). */
export async function pinBuylistEsDialsOff(prisma: PrismaClient): Promise<() => Promise<void>> {
  const prev = new Map<string, unknown>();
  for (const key of BUYLIST_ES_DIAL_KEYS) {
    prev.set(key, (await prisma.configSetting.findUnique({ where: { key } }))?.valueJson);
    await prisma.configSetting.upsert({ where: { key }, update: { valueJson: false }, create: { key, valueJson: false } });
  }
  return async () => {
    for (const key of BUYLIST_ES_DIAL_KEYS) {
      const v = prev.get(key);
      if (v === undefined) await prisma.configSetting.deleteMany({ where: { key } });
      else await prisma.configSetting.upsert({ where: { key }, update: { valueJson: v as never }, create: { key, valueJson: v as never } });
    }
  };
}
