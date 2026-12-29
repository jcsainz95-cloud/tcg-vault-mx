import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M7View } from './M7View';
import { mockIvaReport, mockPnl } from '@/lib/mock/fixtures';
import type { PnlCardShowDTO, PnlDTO } from '@/types/contract';

/**
 * CSB-65 y CSB-66 (`API_CONTRACT_CARDSHOW_E4_FINANZAS.md` §5/§6; textos de `DECISIONES.md` §CARDSHOW-E4).
 * El Card Show en Finanzas. ⛔ La pantalla no suma ni resta: por eso las cifras de estas pruebas NO cuadran entre sí a
 * propósito — si la pantalla calculara alguna, pintaría otro número.
 */

const role = vi.hoisted(() => ({ isSuperAdmin: true }));
vi.mock('@/lib/role', () => ({ useRole: () => ({ role: role.isSuperAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: role.isSuperAdmin, canSwitchRole: false }) }));
// El bloque de IVA vive dentro de `statement`, que el servidor falso solo añade con esta marca.
beforeEach(() => window.sessionStorage.setItem('tcg.mock.pnlStatement', '1'));
afterEach(() => {
  role.isSuperAdmin = true;
  window.sessionStorage.removeItem('tcg.mock.pnlStatement');
});

const CIFRAS: PnlCardShowDTO = {
  passCents: 45_000,
  ticketsCardCents: 120_000,
  ticketsCashCents: 0,
  tablesCents: 232_000,
  sponsorshipsCents: 116_000,
  refundsCents: 5_000,
  shortfallCents: 0,
  grossCents: 999_999,
  ivaCents: 11_111,
  incomeCents: 888_888,
  expensesCents: 150_000,
  cardFeeCents: 8_200,
  cardFeeEstimatedOrders: 0,
  cardFeeEstimatedCents: 0,
  resultCents: 777_777,
};

const CEROS = Object.fromEntries(Object.keys(CIFRAS).map((k) => [k, 0])) as unknown as PnlCardShowDTO;

/** Altera el fixture compartido solo durante `fn`. `undefined` borra la clave (servidor sin E4). */
async function withPnl(patch: Partial<PnlDTO>, fn: () => Promise<void>) {
  const previo = { ...mockPnl };
  Object.assign(mockPnl, patch);
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (mockPnl as unknown as Record<string, unknown>)[k];
  try {
    await fn();
  } finally {
    Object.assign(mockPnl, previo);
  }
}

const card = (over: Partial<PnlCardShowDTO> = {}, contributionCents = 555_555) => ({
  cardShow: { ...CIFRAS, ...over },
  withCardShow: { contributionCents },
});

async function renderM7(locale: 'es' | 'en' = 'es') {
  const view = renderWithProviders(<M7View />, locale);
  await screen.findByTestId('pnl-profit');
  return view;
}

const rows = () =>
  within(screen.getByTestId('cardshow-section'))
    .getAllByTestId('cardshow-row')
    .map((r) => [
      within(r).getByTestId('cardshow-label').textContent,
      within(r).getByTestId('cardshow-amount').textContent,
      r.getAttribute('data-sign'),
    ]);

describe('CSB-65 · sección «Card Show»', () => {
  it('con cifras: renglones en orden, restas marcadas, cada cifra la del servidor; los que solo salen si no son 0, fuera', async () => {
    await withPnl(card(), async () => {
      await renderM7();
      const s = screen.getByTestId('cardshow-section');
      expect(within(s).getByRole('heading', { name: 'Card Show' })).toBeInTheDocument();
      expect(s).toHaveTextContent(
        'Boletos, pases, mesas y patrocinios, sin IVA, menos gastos del evento y comisiones. Va aparte de las ventas de la tienda.',
      );
      expect(rows()).toEqual([
        ['Boletos del día', 'MX$1,200.00', null],
        ['Pase anual', 'MX$450.00', null],
        ['Mesas', 'MX$2,320.00', null],
        ['Patrocinios', 'MX$1,160.00', null],
        ['Devuelto o reclamado al banco', 'MX$50.00', '−'],
        ['Cobrado (con IVA)', 'MX$9,999.99', null],
        ['IVA incluido en lo cobrado', 'MX$111.11', '−'],
        ['Ingreso sin IVA', 'MX$8,888.88', null],
        ['Gastos del evento pagados', 'MX$1,500.00', '−'],
        ['Comisiones Stripe', 'MX$82.00', '−'],
        ['Resultado del Card Show', 'MX$7,777.77', null],
      ]);
      expect(screen.queryByTestId('cardshow-negative')).not.toBeInTheDocument();
      expect(screen.queryByTestId('cardshow-fee-estimated')).not.toBeInTheDocument();
      expect(screen.queryByTestId('cardshow-empty')).not.toBeInTheDocument();
      // Las restas se OYEN como resta.
      expect(within(s).getAllByText('resta')).toHaveLength(4);
      // Candado de la fórmula de la tienda: ningún enganche suyo dentro de la sección.
      for (const id of ['pnl-line', 'pnl-amount', 'stmt-amount', 'pnl-subtotal']) {
        expect(within(s).queryByTestId(id)).not.toBeInTheDocument();
      }
    });
  });

  it('a la vista (fuera de todo pliegue), en la pestaña del informe y antes de las preguntas', async () => {
    await withPnl(card(), async () => {
      await renderM7();
      const s = screen.getByTestId('cardshow-section');
      expect(s.closest('details')).toBeNull();
      const panel = document.getElementById('fin-panel-report')!;
      expect(panel).toContainElement(s);
      const questions = await screen.findByTestId('finance-questions');
      expect(s.compareDocumentPosition(questions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('efectivo y faltante de caja salen solo si no valen 0, cada uno en su sitio', async () => {
    await withPnl(card({ ticketsCashCents: 30_000, shortfallCents: 700 }), async () => {
      await renderM7();
      const r = rows();
      expect(r[1]).toEqual(['Boletos del día en efectivo', 'MX$300.00', null]);
      expect(r[6]).toEqual(['Faltante de caja', 'MX$7.00', '−']);
      expect(r).toHaveLength(13);
    });
  });

  it('todo en 0: solo la frase de vacío', async () => {
    await withPnl(card(CEROS, 0), async () => {
      await renderM7();
      const s = screen.getByTestId('cardshow-section');
      expect(within(s).getByTestId('cardshow-empty')).toHaveTextContent('Sin movimientos del Card Show en este periodo.');
      expect(within(s).queryByTestId('cardshow-row')).not.toBeInTheDocument();
      expect(s.textContent).toBe('Card ShowSin movimientos del Card Show en este periodo.');
    });
  });

  it('una sola cifra distinta de 0 (un gasto) ya no es vacío', async () => {
    await withPnl(card({ ...CEROS, expensesCents: 100, resultCents: -100 }, 0), async () => {
      await renderM7();
      expect(screen.queryByTestId('cardshow-empty')).not.toBeInTheDocument();
      expect(rows().length).toBeGreaterThan(0);
    });
  });

  it('negativo: cada monto con su signo «−» y el aviso', async () => {
    await withPnl(card({ refundsCents: 5_000, grossCents: -5_000, ivaCents: -690, incomeCents: -4_310, resultCents: -4_310 }), async () => {
      await renderM7();
      const r = Object.fromEntries(rows().map(([label, amount]) => [label, amount]));
      expect(r['Cobrado (con IVA)']).toBe('−MX$50.00');
      // DECISIONES «Puntos de pantalla» (2026-12-27): el IVA negativo cambia de rótulo y va sin signo.
      expect(r['IVA de devoluciones (neto)']).toBe('MX$6.90');
      expect(r['Ingreso sin IVA']).toBe('−MX$43.10');
      expect(r['Resultado del Card Show']).toBe('−MX$43.10');
      expect(screen.getByTestId('cardshow-negative')).toHaveTextContent(
        'El Card Show va en negativo en este periodo: entre devoluciones, gastos y comisiones salió más de lo que entró.',
      );
    });
  });

  it('comisión estimada, singular: «~» y la frase con cuántas compras y cuánto', async () => {
    await withPnl(card({ cardFeeEstimatedOrders: 1, cardFeeEstimatedCents: 1_100 }), async () => {
      await renderM7();
      const r = Object.fromEntries(rows().map(([label, amount]) => [label, amount]));
      expect(r['Comisiones Stripe']).toBe('~MX$82.00');
      expect(screen.getByTestId('cardshow-fee-estimated')).toHaveTextContent(
        'Incluye 1 compra con comisión estimada (MX$11.00): Stripe aún no entrega la cifra real.',
      );
    });
  });

  it('comisión estimada, plural, en inglés', async () => {
    await withPnl(card({ cardFeeEstimatedOrders: 3, cardFeeEstimatedCents: 3_300, resultCents: -1 }), async () => {
      await renderM7('en');
      expect(screen.getByTestId('cardshow-fee-estimated')).toHaveTextContent(
        'Includes 3 purchases with an estimated fee (MX$33.00): Stripe has not sent the actual figure yet.',
      );
      expect(screen.getByTestId('cardshow-negative')).toHaveTextContent(
        'Card Show is negative for this period: refunds, expenses and fees exceeded what came in.',
      );
    });
  });

  it('sin `cardShow` en la respuesta (servidor sin E4) no pinta nada del Card Show y no falla', async () => {
    await withPnl({ cardShow: undefined, withCardShow: undefined }, async () => {
      await renderM7();
      for (const id of ['cardshow-section', 'pnl-cardshow-result', 'pnl-cardshow-total', 'pnl-cardshow-iva-note']) {
        expect(screen.queryByTestId(id)).not.toBeInTheDocument();
      }
      expect(document.body.textContent).not.toContain('Card Show');
      expect(screen.getByTestId('pnl-profit')).toBeInTheDocument();
    });
  });
});

describe('CSB-65 · solo súper-admin', () => {
  it('a quien no lo es no se le pinta nada del Card Show, aunque la respuesta lo trajera', async () => {
    role.isSuperAdmin = false;
    await withPnl(card(), async () => {
      await renderM7();
      expect(document.body.textContent).not.toContain('Card Show');
    });
  });
});

describe('CSB-66 · estado de resultados completo y notas', () => {
  it('bajo el resultado neto de la tienda: los dos renglones con su ayuda, con las cifras del servidor', async () => {
    await withPnl(card(), async () => {
      await renderM7();
      const fold = screen.getByTestId('fold-statement');
      const result = within(fold).getByTestId('pnl-cardshow-result');
      const total = within(fold).getByTestId('pnl-cardshow-total');
      expect(result).toHaveTextContent('Resultado del Card ShowMX$7,777.77');
      expect(total).toHaveTextContent('Tienda + Card ShowMX$5,555.55');
      expect(within(fold).getByTestId('pnl-cardshow-block')).toHaveTextContent('Antes de gastos fijos.');
      const profit = within(fold).getByTestId('pnl-profit');
      expect(profit.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(result.compareDocumentPosition(total) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Sin columnas de comparación ni enganches de la fórmula.
      const block = within(fold).getByTestId('pnl-cardshow-block');
      for (const id of ['pnl-line', 'pnl-amount', 'cmp-current']) expect(within(block).queryByTestId(id)).not.toBeInTheDocument();
    });
  });

  it('el «Resultado neto» de la tienda y sus renglones no cambian al llegar `cardShow`', async () => {
    const lee = async (patch: Partial<PnlDTO>) => {
      let out: unknown;
      await withPnl(patch, async () => {
        const view = await renderM7();
        out = [
          screen.getByTestId('pnl-profit').textContent,
          screen.getAllByTestId('pnl-line').map((l) => l.textContent),
          screen.queryAllByTestId('pnl-subtotal').map((l) => l.textContent),
        ];
        view.unmount();
      });
      return out;
    };
    const sin = await lee({ cardShow: undefined, withCardShow: undefined });
    const con = await lee(card({ resultCents: 90_000_000 }, 90_000_001));
    expect(con).toEqual(sin);
  });

  it('nota de IVA bajo el IVA informativo, solo si `ivaCents` no es 0', async () => {
    await withPnl(card(), async () => {
      await renderM7();
      const memo = await screen.findByTestId('pnl-iva-memo');
      expect(within(memo).getByTestId('pnl-cardshow-iva-note')).toHaveTextContent('Incluye MX$111.11 de IVA del Card Show.');
    });
  });

  it('sin IVA del Card Show no hay nota', async () => {
    await withPnl(card({ ivaCents: 0 }), async () => {
      await renderM7();
      await screen.findByTestId('pnl-iva-memo');
      expect(screen.queryByTestId('pnl-cardshow-iva-note')).not.toBeInTheDocument();
    });
  });

  it('nota de alcance al pie de la sección', async () => {
    await withPnl(card(), async () => {
      await renderM7();
      const s = screen.getByTestId('cardshow-section');
      expect(s.lastElementChild).toHaveTextContent(
        'El resultado por línea, los consolidados y el archivo descargado del estado de resultados son solo de la tienda.',
      );
    });
  });

  it('inglés: textos de DECISIONES y ninguna clave cruda', async () => {
    await withPnl(card({ ticketsCashCents: 1, shortfallCents: 1 }), async () => {
      await renderM7('en');
      expect(rows().map(([label]) => label)).toEqual([
        'Day tickets',
        'Day tickets paid in cash',
        'Annual pass',
        'Tables',
        'Sponsorships',
        'Refunded or disputed',
        'Cash shortfall',
        'Charged (VAT included)',
        'VAT included in charges',
        'Revenue without VAT',
        'Event expenses paid',
        'Stripe fees',
        'Card Show result',
      ]);
      const s = screen.getByTestId('cardshow-section');
      expect(s).toHaveTextContent('Tickets, passes, tables and sponsorships, without VAT, minus event expenses and fees. Kept apart from store sales.');
      expect(s).toHaveTextContent('Results by line, consolidated periods and the downloaded P&L file cover the store only.');
      expect(screen.getByTestId('pnl-cardshow-total')).toHaveTextContent('Store + Card Show');
      expect(screen.getByTestId('pnl-cardshow-block')).toHaveTextContent('Before fixed costs.');
      expect(await screen.findByTestId('pnl-cardshow-iva-note')).toHaveTextContent('Includes MX$111.11 of Card Show VAT.');
      expect(document.body.textContent).not.toContain('admin.m7');
    });
  });
});

describe('IVA del Card Show en negativo (DECISIONES «Puntos de pantalla», 2026-12-27)', () => {
  const ivaRow = () => within(screen.getByTestId('cardshow-section')).getAllByTestId('cardshow-row')[6];

  it.each([
    ['es', 'IVA de devoluciones (neto)', 'suma', 'Las devoluciones del Card Show restan MX$689.66 de IVA.', 'IVA incluido en lo cobrado'],
    ['en', 'VAT on refunds (net)', 'adds', 'Card Show refunds reduce VAT by MX$689.66.', 'VAT included in charges'],
  ] as const)('%s: renglón con marca «+», monto sin signo, texto nuevo y nota nueva', async (locale, label, sr, note, oldLabel) => {
    await withPnl(card({ ivaCents: -68_966 }), async () => {
      await renderM7(locale);
      const row = ivaRow();
      expect(within(row).getByTestId('cardshow-label')).toHaveTextContent(label);
      expect(within(row).getByTestId('cardshow-amount').textContent).toBe('MX$689.66');
      expect(row.getAttribute('data-sign')).toBe('+');
      expect(row.textContent).toContain('+');
      expect(row.textContent).not.toContain('−');
      expect(within(row).getByText(sr)).toHaveClass('sr-only');
      expect(screen.getByTestId('cardshow-section')).not.toHaveTextContent(oldLabel);
      expect((await screen.findByTestId('pnl-cardshow-iva-note')).textContent).toBe(note);
      expect(document.body.textContent).not.toContain('admin.m7');
    });
  });
});

describe('IVA del Card Show en 0: la frontera no cambia de rótulo', () => {
  it('con `ivaCents` 0 el renglón sigue siendo la resta de siempre', async () => {
    await withPnl(card({ ivaCents: 0 }), async () => {
      await renderM7();
      expect(rows()[6]).toEqual(['IVA incluido en lo cobrado', 'MX$0.00', '−']);
    });
  });
});

describe('Bloque «IVA cobrado»: nota del Card Show', () => {
  async function withIva(cardShow: typeof mockIvaReport.cardShow, fn: () => Promise<void>) {
    mockIvaReport.cardShow = cardShow;
    try {
      await fn();
    } finally {
      delete mockIvaReport.cardShow;
    }
  }
  // Cifras que no cuadran entre sí a propósito: la nota usa `ivaCollectedCents`, no una calculada.
  const parte = (ivaCollectedCents: number) => ({ ivaCollectedCents, ivaRefundedCents: 999, ivaNetCents: 4_321 });

  it.each([
    ['es', 'Incluye MX$123.45 de IVA del Card Show, que no está en la tabla de abajo (solo pedidos de la tienda). Su detalle sale en «Exportar IVA (CSV)».'],
    ['en', 'Includes MX$123.45 of Card Show VAT, which is not in the table below (store orders only). Its detail is in “Export VAT (CSV)”.'],
  ] as const)('%s: con IVA del Card Show sale bajo la cifra, con el monto del campo', async (locale, text) => {
    await withIva(parte(12_345), async () => {
      renderWithProviders(<M7View />, locale);
      const note = await screen.findByTestId('iva-cardshow-note');
      expect(note.textContent).toBe(text);
      expect(note.textContent).not.toContain('admin.m7');
    });
  });

  it.each([
    ['en 0', parte(0)],
    ['sin `cardShow`', undefined],
  ])('%s: no hay nota', async (_n, cardShow) => {
    await withIva(cardShow, async () => {
      renderWithProviders(<M7View />, 'es');
      expect(await screen.findByText('IVA acumulado')).toBeInTheDocument();
      expect(screen.queryByTestId('iva-cardshow-note')).not.toBeInTheDocument();
    });
  });

  it('a quien no es súper-admin no se le pinta nada del Card Show', async () => {
    role.isSuperAdmin = false;
    await withIva(parte(12_345), async () => {
      renderWithProviders(<M7View />, 'es');
      expect(await screen.findByText('IVA acumulado')).toBeInTheDocument();
      expect(screen.queryByTestId('iva-cardshow-note')).not.toBeInTheDocument();
    });
  });
});
