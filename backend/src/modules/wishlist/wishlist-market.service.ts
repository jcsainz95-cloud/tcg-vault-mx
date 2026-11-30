/**
 * wishlist-market.service.ts — rev v1.87⟨wishlist⟩ (API_CONTRACT §WSH.3). **UNA lectura del mercado `M` y del precio
 * normal** para las cuatro superficies que los usan (lista, preview, aviso y lista de compra): *dos fuentes para un precio*
 * es la clase de defecto que este proyecto más repite.
 *
 * - `M` = la referencia vigente `raw:NM` + acabado, set_base, por `SaleDecisionService.loadReferences` (la MISMA entrada del cuerpo
 *   único de venta, con la retención del candado). `pending` ⇒ `null` (807).
 * - Precio normal = el cuerpo único `decide` en modo `previewLive` (`ListingPriceService.previewLive`): misma fórmula que catálogo y
 *   carrito (IVA y comisión dentro), sin fila ni cola; `null` si la decisión es `pending`. ⛔ Ningún cálculo de precio propio
 *   (§PISO-COSTO F0, MP-2/MP-3: ni `decideSalePrice` ni `getReferencesBatch` aquí).
 */
import { Injectable } from '@nestjs/common';
import { Card, CardSet, Finish } from '@prisma/client';
import { SettingsService } from '../settings/settings.service';
import { SaleDecisionService, hypotheticalRawSaleItem } from '../pricing/sale-decision.service';
import { ListingPriceService } from '../pricing/listing-price.service';
import { variantKey } from '../../common/variant-key';
import { IvaDials } from '../../common/money';

export interface VariantRef {
  cardId: string;
  finish: Finish;
}

export const keyOf = (k: VariantRef) => `${k.cardId}|${k.finish}`;
const RAW_NM = 'raw:NM';

/** La pieza hipotética raw NM inglesa de plataforma de (carta, acabado): lo que el cuerpo único precia sin tocar inventario. */
const hypotheticalOf = (card: Card & { set?: CardSet | null }, finish: Finish) =>
  hypotheticalRawSaleItem({ id: `wishlist:${card.id}:${finish}`, folio: `wishlist:${card.id}`, card, finish, language: 'en', cardProductId: null });

@Injectable()
export class WishlistMarketService {
  constructor(
    private readonly settings: SettingsService,
    private readonly decider: SaleDecisionService,
    private readonly listingPrices: ListingPriceService,
  ) {}

  ivaDials(): Promise<IvaDials> {
    return this.settings.getIvaDials();
  }

  /** `M` por (carta, acabado); `null` ⇔ precio pendiente. */
  async marketOf(keys: VariantRef[]): Promise<Map<string, number | null>> {
    const uniq = [...new Map(keys.map((k) => [keyOf(k), k])).values()];
    const refs = await this.decider.loadReferences(
      uniq.map((k) => ({
        cardId: k.cardId,
        productType: 'raw' as const,
        finish: k.finish,
        rawCondition: 'NM' as const,
        gradingCompany: null,
        gradeValue: null,
        tcgplayerProductId: null,
        language: 'en' as const,
        cardProductId: null,
      })),
    );
    const out = new Map<string, number | null>();
    for (const k of uniq) {
      const r = refs.get(variantKey({ cardId: k.cardId, productType: 'raw', gradeKey: RAW_NM, finish: k.finish }));
      out.set(keyOf(k), r?.status === 'priced' && r.referenceMxnCents != null ? r.referenceMxnCents : null);
    }
    return out;
  }

  /**
   * Precio normal de hoy (`L` sin IVA, `P` con IVA y comisión) por (carta, acabado), por el cuerpo único de venta en `previewLive`.
   * `null` sin mercado o con decisión `pending` (guardarraíl). `market` se conserva en la firma por los llamadores.
   */
  async normalPriceOf(
    keys: (VariantRef & { card: Card & { set?: CardSet | null } })[],
    _market: Map<string, number | null>,
    dials: IvaDials,
  ): Promise<Map<string, { listCents: number; displayCents: number } | null>> {
    const out = new Map<string, { listCents: number; displayCents: number } | null>();
    if (keys.length === 0) return out;
    const items = keys.map((k) => ({ k, item: hypotheticalOf(k.card, k.finish) }));
    const sales = await this.listingPrices.previewLive(
      items.map((i) => i.item),
      dials,
    );
    for (const { k, item } of items) {
      const s = sales.get(item.id);
      out.set(
        keyOf(k),
        s?.kind === 'priced' ? { listCents: s.decision.listPriceCents, displayCents: s.decision.unitPriceCents } : null,
      );
    }
    return out;
  }
}
