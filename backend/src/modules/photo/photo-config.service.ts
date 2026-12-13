import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { BUYLIST_MAX_OPEN_DEFAULT, BUYLIST_MAX_OPEN_MAX, BUYLIST_MAX_OPEN_MIN } from '../buylist/buylist-open-limit';
import { PHOTO_MAX_COPIES_DEFAULT, PHOTO_MAX_COPIES_MAX, PHOTO_MAX_COPIES_MIN } from '../inventory/photo-stock';

/**
 * photo-config.service.ts — §FOTO FT-15/28/29/31: umbrales, topes y precios viven en `ConfigSetting` (no en código). Se leen directo de la
 * tabla (sin pasar por el registro `SettingKey` de la tienda: son diales propios de §FOTO y se editan por `PATCH /admin/photo/settings`).
 */
export const PHOTO_SETTING_DEFAULTS = {
  photo_match_confidence: 80,
  /** FT-17(b): bajo este valor la lectura se rechaza como `retake`. */
  photo_retake_confidence: 40,
  photo_daily_cap_user: 300,
  photo_daily_cap_global: 1000,
  /** FT-31: MX$100 en centavos. */
  photo_cost_alert_cents: 10_000,
  /** USD por millón de tokens (precio publicado del modelo por defecto; se edita sin código). */
  photo_price_in_usd_per_mtok: 0.1,
  photo_price_out_usd_per_mtok: 0.5,
  /** FT-18: cuota diaria de la API de PSA (~100). */
  photo_psa_daily_cap: 100,
  /** §FOTO-STOCK: tope de copias por carta (todas sus versiones) antes de avisar/pedir confirmación. */
  photo_max_copies_per_card: PHOTO_MAX_COPIES_DEFAULT,
  /** §FOTO-STOCK §8: máximo de solicitudes de venta abiertas por persona (1..20). */
  buylist_max_open_requests: BUYLIST_MAX_OPEN_DEFAULT,
} as const;
export type PhotoSettingKey = keyof typeof PHOTO_SETTING_DEFAULTS;
export const PHOTO_SETTING_KEYS = Object.keys(PHOTO_SETTING_DEFAULTS) as PhotoSettingKey[];
export type PhotoSettings = { [K in PhotoSettingKey]: number };

/** Rangos válidos por dial (entero salvo los dos precios, decimales ≥ 0). */
export const PHOTO_SETTING_RANGES: Record<PhotoSettingKey, { min: number; max: number; int: boolean }> = {
  photo_match_confidence: { min: 1, max: 100, int: true },
  photo_retake_confidence: { min: 0, max: 100, int: true },
  photo_daily_cap_user: { min: 1, max: 100_000, int: true },
  photo_daily_cap_global: { min: 1, max: 1_000_000, int: true },
  photo_cost_alert_cents: { min: 0, max: 100_000_000, int: true },
  photo_price_in_usd_per_mtok: { min: 0, max: 1000, int: false },
  photo_price_out_usd_per_mtok: { min: 0, max: 1000, int: false },
  photo_psa_daily_cap: { min: 0, max: 10_000, int: true },
  photo_max_copies_per_card: { min: PHOTO_MAX_COPIES_MIN, max: PHOTO_MAX_COPIES_MAX, int: true },
  buylist_max_open_requests: { min: BUYLIST_MAX_OPEN_MIN, max: BUYLIST_MAX_OPEN_MAX, int: true },
};

@Injectable()
export class PhotoConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<PhotoSettings> {
    const rows = await this.prisma.configSetting.findMany({ where: { key: { in: PHOTO_SETTING_KEYS } } });
    const out: PhotoSettings = { ...PHOTO_SETTING_DEFAULTS };
    for (const r of rows) {
      const k = r.key as PhotoSettingKey;
      const v = r.valueJson;
      const range = PHOTO_SETTING_RANGES[k];
      // Un valor corrupto o fuera de rango en BD NO se usa: vale el default (nunca un tope 0 por accidente).
      if (typeof v === 'number' && Number.isFinite(v) && v >= range.min && v <= range.max && (!range.int || Number.isInteger(v))) out[k] = v;
    }
    return out;
  }

  async set(patch: Partial<PhotoSettings>, actorUserId: string): Promise<PhotoSettings> {
    for (const [k, v] of Object.entries(patch) as [PhotoSettingKey, number][]) {
      await this.prisma.configSetting.upsert({
        where: { key: k },
        create: { key: k, valueJson: v, updatedBy: actorUserId },
        update: { valueJson: v, updatedBy: actorUserId },
      });
    }
    return this.get();
  }
}
