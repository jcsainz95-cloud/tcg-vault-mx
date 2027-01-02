import * as fs from 'fs';
import * as path from 'path';
import { CatalogSyncService } from '../src/modules/catalog/catalog-sync.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PokemonTcgIoClient } from '../src/modules/catalog/pokemontcg-io.client';
import { SettingsService } from '../src/modules/settings/settings.service';
import { CatalogPriceSyncJobService } from '../src/jobs/catalog-price-sync.service';

/**
 * §IMAGENES-REPARA 1 (CA-1/CA-2) — `upsertCards` es NO-DEGRADANTE con las imágenes: la clave solo viaja si el valor no está vacío
 * (update no pisa con null; create sin imagen nace null y lo rellena `image-repair`). Una URL nueva y válida SÍ reemplaza.
 */
describe('CatalogSyncService.upsertCards — no-degradación de imágenes (§IMAGENES-REPARA 1)', () => {
  const prismaMock = () =>
    ({
      cardSet: { upsert: jest.fn(async () => ({ id: 'local-sv8', externalId: 'sv8' })), findMany: jest.fn(async () => []) },
      card: {
        findMany: jest.fn(async () => []),
        upsert: jest.fn(async ({ where }: any) => ({ id: where.externalId, availableFinishes: ['normal'] })),
        count: jest.fn(async () => 0),
      },
    }) as any;
  const settings = () => ({ getString: jest.fn(async (k?: string) => (k === 'catalog_source' ? 'pokemontcg_first' : '2024/01/01')) }) as unknown as SettingsService;
  const card = (images: any) => ({ id: 'sv8-x', name: 'X', number: '1', rarity: 'Rare', supertype: 'Pokémon', subtypes: [], images, set: { id: 'sv8', name: 'S', releaseDate: '2024/11/08' } });
  async function sync(images: any) {
    const prisma = prismaMock();
    const client = { getCardsBySet: jest.fn(async () => ({ data: [card(images)], page: 1, pageSize: 250, count: 1, totalCount: 1 })), getSets: jest.fn() } as unknown as PokemonTcgIoClient;
    const svc = new CatalogSyncService(prisma as PrismaService, client, settings(), { reconcile: jest.fn(async () => 0) } as any);
    await svc.sync('sv8');
    return prisma.card.upsert.mock.calls[0][0];
  }

  it.each([['ausente', undefined], ['vacío {}', {}], ['small vacío', { small: '', large: '' }], ['solo espacios', { small: '  ', large: ' ' }]])(
    'CA-1: payload con imagen %s ⇒ update NO escribe imageSmallUrl/imageLargeUrl (la existente queda intacta)',
    async (_n, images) => {
      const call = await sync(images);
      expect(call.update).not.toHaveProperty('imageSmallUrl');
      expect(call.update).not.toHaveProperty('imageLargeUrl');
      // CA-2: create sin imagen ⇒ columnas sin escribir (nacen null), sin error.
      expect(call.create).not.toHaveProperty('imageSmallUrl');
    },
  );

  it('CA-2: URL nueva válida ⇒ la escribe en update y en create', async () => {
    const call = await sync({ small: 'https://images.pokemontcg.io/sv8/1.png', large: 'https://images.pokemontcg.io/sv8/1_hires.png' });
    expect(call.update).toMatchObject({ imageSmallUrl: 'https://images.pokemontcg.io/sv8/1.png', imageLargeUrl: 'https://images.pokemontcg.io/sv8/1_hires.png' });
    expect(call.create).toMatchObject({ imageSmallUrl: 'https://images.pokemontcg.io/sv8/1.png' });
  });

  // IR-1: misma allowlist que el job (https + *.pokemontcg.io); si no pasa, la clave NO viaja (no-degradación) y queda registro.
  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['http:', 'http://images.pokemontcg.io/sv8/1.png'],
    ['host ajeno', 'https://evil.example.com/1.png'],
    ['host que solo termina igual', 'https://evilpokemontcg.io/1.png'],
    ['con credenciales', 'https://u:p@images.pokemontcg.io/1.png'],
  ])('IR-1: imagen con %s ⇒ NO se escribe en update ni en create', async (_n, bad) => {
    const call = await sync({ small: bad, large: bad });
    expect(call.update).not.toHaveProperty('imageSmallUrl');
    expect(call.update).not.toHaveProperty('imageLargeUrl');
    expect(call.create).not.toHaveProperty('imageSmallUrl');
    expect(call.create).not.toHaveProperty('imageLargeUrl');
  });

  it('IR-1: small válida y large ajena ⇒ solo se escribe la válida', async () => {
    const call = await sync({ small: 'https://images.pokemontcg.io/sv8/1.png', large: 'https://evil.example.com/x.png' });
    expect(call.update).toMatchObject({ imageSmallUrl: 'https://images.pokemontcg.io/sv8/1.png' });
    expect(call.update).not.toHaveProperty('imageLargeUrl');
  });
});

describe('contrato §IMAGENES-REPARA (M-1): ninguna escritura de Card pone imágenes en null', () => {
  it('en src/ (sin specs) `imageSmallUrl|imageLargeUrl: null|\'\'` solo aparece en cláusulas where de image-repair', () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (f.endsWith('.ts') && !f.endsWith('.spec.ts')) {
          fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
            if (/image(Small|Large)Url['"]?\s*:\s*(null|''|"")\s*[,}]/.test(l) && !/^\s*(\*|\/\/)/.test(l) || /SET\s+"image(Small|Large)Url"\s*=\s*(NULL|'')/i.test(l)) hits.push(`${path.relative(process.cwd(), f)}:${i + 1}:${l.trim()}`);
          });
        }
      }
    };
    walk(path.join(__dirname, '..', 'src'));
    const bad = hits.filter((h) => !(h.includes('catalog-image-repair.service.ts') && /(missingWhere|where:)/.test(h)));
    expect(bad).toEqual([]);
  });
});

describe('CatalogPriceSyncJobService.runMetadataImport — encadena image-repair (§IMAGENES-REPARA 2)', () => {
  const mkSync = () => ({ syncAll: jest.fn(async () => ({ jobId: 'j', setsQueued: 0, remaining: 0 })), awaitSyncAll: jest.fn(async () => undefined) }) as any;

  it('tras el import corre image-repair una vez; si image-repair lanza, el job NO falla', async () => {
    const repair = { run: jest.fn(async () => { throw new Error('boom'); }) } as any;
    const job = new CatalogPriceSyncJobService(mkSync(), undefined, undefined, repair);
    await expect(job.runMetadataImport({ attempt: 1 })).resolves.toMatchObject({ jobId: 'j' });
    expect(repair.run).toHaveBeenCalledWith('daily');
  });

  it('si el import falla, image-repair no corre', async () => {
    const sync = mkSync();
    sync.awaitSyncAll.mockRejectedValue(new Error('sync mal'));
    const repair = { run: jest.fn() } as any;
    const job = new CatalogPriceSyncJobService(sync, undefined, undefined, repair);
    await expect(job.runMetadataImport({ attempt: 1 })).rejects.toThrow('sync mal');
    expect(repair.run).not.toHaveBeenCalled();
  });
});
