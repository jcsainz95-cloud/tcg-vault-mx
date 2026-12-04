/**
 * admin-order-sealed-image.e2e-spec.ts — el detalle admin del pedido pinta la foto del SELLADO (no la de la carta ancla)
 * y marca `isSealed` para que el front no rotule «#1 · Normal». Una línea de carta conserva `imageLargeUrl`.
 */
import { E2EHarness } from './helpers/e2e-app';
import { VaultOrphansDb } from './helpers/vault-orphans-db';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const RUN = Date.now().toString(36);

describe('admin order detail — imagen de sellado vs carta', () => {
  let h: E2EHarness;
  let fx: VaultOrphansDb;
  let admin: string;

  beforeAll(async () => {
    h = await E2EHarness.create();
    fx = new VaultOrphansDb(h, RUN);
    await fx.init();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
  });
  afterAll(async () => {
    if (h) {
      await fx.cleanup();
      await h.close();
    }
  });

  it('sellado ⇒ sealedImageUrl (subida a 1000x1000) e isSealed; carta ⇒ imagen grande', async () => {
    const card = await fx.card('img');
    await h.prisma.card.update({ where: { id: card.id }, data: { imageSmallUrl: 'https://images.pokemontcg.io/x/1.png', imageLargeUrl: 'https://images.pokemontcg.io/x/1_hires.png' } });
    const sealed = await fx.piece(card.id, { productType: 'sealed', sealedSubtype: 'etb', sealedCondition: 'mint' });
    await h.prisma.inventoryItem.update({
      where: { id: sealed.id },
      data: { sealedProductName: 'Caja de prueba', sealedImageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/123_200w.jpg' },
    });
    const single = await fx.piece(card.id);
    const { order } = await fx.order({ userId: null, pieces: [sealed, single], status: 'settled', mode: 'direct_ship', pi: null });

    const res = await h.api('GET', `/admin/orders/${order.id}`, { token: admin });
    expect(res.status).toBe(200);
    const by = (id: string) => res.body.items.find((i: { inventoryItemId: string }) => i.inventoryItemId === id);
    expect(by(sealed.id)).toMatchObject({ isSealed: true, productType: 'sealed', imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/123_in_1000x1000.jpg' });
    expect(by(single.id)).toMatchObject({ isSealed: false, imageUrl: 'https://images.pokemontcg.io/x/1_hires.png' });
  });
});
