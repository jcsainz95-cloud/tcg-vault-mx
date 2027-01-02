import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { CatalogSyncPromos } from '@/types/contract';
import { ExpansionsPendingNotice, PromosSummary, forceAllView } from './CatalogSyncSection';
import { LinkRepairResultNotice } from './LinkRepairResultNotice';

const pending = (reason: string, days: number) => ({
  groupId: days, name: `Coleccion ${days}`, reason, releasedOn: '2027-01-01', days, alertedAt: null,
});

describe('§MOTOR-CARTAS en M2', () => {
  it('pinta una línea por colección pendiente, con el motivo en llano y sin claves crudas', () => {
    renderWithProviders(<ExpansionsPendingNotice items={[pending('too_few_cards', 5), pending('motivo_nuevo', 1)]} />);
    const rows = screen.getByTestId('expansions-pending').querySelectorAll('li');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toBe('Coleccion 5 · salió hace 5 días · la fuente aún trae menos de 20 cartas');
    expect(rows[1].textContent).toBe('Coleccion 1 · salió hace 1 día · todavía no ha podido entrar');
  });

  it.each([undefined, []])('sin pendientes (%j) no pinta nada', (items) => {
    const { container } = renderWithProviders(<ExpansionsPendingNotice items={items} />);
    expect(container.textContent).toBe('');
  });

  it('un estado de promo desconocido no sale como clave cruda', () => {
    const promos = {
      sets: [], tcgcsv: [{ groupId: 1, status: 'estado_nuevo', created: 0, updated: 0 }],
    } as unknown as CatalogSyncPromos;
    renderWithProviders(<PromosSummary promos={promos} />);
    const box = screen.getByTestId('promos-summary');
    expect(box.textContent).toContain('sin detalle');
    expect(box.textContent).not.toMatch(/promosTcgcsvStatus|estado_nuevo/);
  });

  it('con `pricesUpserted: 0` el forzado se decide por variantes, no queda a medias ni «no se hizo»', () => {
    const base = { running: false, jobId: 'j', total: 1, done: 1, startedAt: 'a', finishedAt: 'b' };
    const view = forceAllView({
      launchFailed: false, phase: null, secondHalfMissing: false, stateLost: false, started: true,
      catalogStatus: { ...base, summary: { setsFailed: 0, setsWritten: 1, cardsUpserted: 10 } as never },
      variantsStatus: {
        ...base,
        summary: { setsTotal: 1, setsFailed: 0, cardProductsUpserted: 10, pricesUpserted: 0, pending: 0, failures: [] } as never,
      },
    });
    expect(view).toMatchObject({ verdict: 'done', phraseKey: 'result.forceAll.done' });
  });

  it('tras importar cartas, sin nada que ligar, dice cuándo llega el precio en vez de «no se pudo»', () => {
    renderWithProviders(
      <LinkRepairResultNotice
        name="Coleccion"
        imported={12}
        result={{
          linked: 0, priced: 0, groupUsed: null, reason: null, nextAttemptAt: null,
          reasons: [{ key: 'alreadyLinked', count: 12 }], piecesCorrected: 0, piecesExcluded: [],
        }}
      />,
    );
    const text = screen.getByTestId('unlinked-result').textContent;
    expect(text).toContain('en menos de 12 horas');
    expect(text).not.toContain('No se pudo');
  });
});
