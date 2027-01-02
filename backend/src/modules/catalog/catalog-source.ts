/**
 * §MOTOR-CARTAS lote 1 · B2 — de dónde sale el CATÁLOGO y cuándo se apaga pokemontcg.io.
 *
 * Modo efectivo: `hoy >= apagón ? 'tcgcsv' : dial catalog_source` (default `tcgcsv`). Desde el apagón los dos clientes de
 * pokemontcg.io responden «retirado» SIN abrir red; nadie tiene que hacer nada.
 */
import { SettingKey } from '../settings/settings.constants';

export type CatalogSourceMode = 'tcgcsv' | 'pokemontcg_first';

/** Fecha de apagón de pokemontcg.io (00:00 UTC). La env `POKEMONTCG_SUNSET_DATE` la sobrescribe (pruebas). */
export const POKEMONTCG_SUNSET_DATE = '2027-03-01';

export function pokemontcgSunsetDate(): Date {
  const fromEnv = new Date(process.env.POKEMONTCG_SUNSET_DATE ?? '');
  return Number.isFinite(fromEnv.getTime()) ? fromEnv : new Date(`${POKEMONTCG_SUNSET_DATE}T00:00:00Z`);
}

export function isPokemonTcgRetired(now: Date = new Date()): boolean {
  return now.getTime() >= pokemontcgSunsetDate().getTime();
}

export class PokemonTcgRetiredError extends Error {
  constructor() {
    super(`pokemontcg.io retirado desde ${pokemontcgSunsetDate().toISOString().slice(0, 10)}: no se abre red`);
    this.name = 'PokemonTcgRetiredError';
  }
}

/** Dial `catalog_source` + apagón. Solo el literal `pokemontcg_first` revierte; cualquier otro valor (o sin ajustes) ⇒ `tcgcsv`. */
export async function effectiveCatalogSource(
  settings: { getString(key: typeof SettingKey.CATALOG_SOURCE): Promise<string> } | undefined,
  now: Date = new Date(),
): Promise<CatalogSourceMode> {
  if (isPokemonTcgRetired(now)) return 'tcgcsv';
  const dial = await settings?.getString(SettingKey.CATALOG_SOURCE);
  return dial === 'pokemontcg_first' ? 'pokemontcg_first' : 'tcgcsv';
}
