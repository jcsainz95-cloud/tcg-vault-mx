// @vitest-environment node
/** Crédito en tienda en el aviso de privacidad: textos exactos aprobados por el dueño (2027-01-02). */
import { describe, expect, it } from 'vitest';
import { privacyNoticeEs } from './privacidad.es';

function items(sectionId: string): string[] {
  const sec = privacyNoticeEs.sections.find((s) => s.id === sectionId);
  return sec?.blocks.flatMap((b) => (b.type === 'list' ? b.items : [])) ?? [];
}

describe('aviso de privacidad · crédito en tienda', () => {
  it('§2: la CLABE se pide aunque se cobre en crédito, y le sigue la viñeta del saldo y sus movimientos', () => {
    const list = items('datos');
    const i = list.indexOf(
      '**Si nos vendes cartas:** tu **CLABE** interbancaria y tu **nombre legal** (para pagarte a tu nombre; la CLABE se pide aunque elijas cobrar en crédito en tienda) y, cuando el monto lo requiere, **imagen de tu INE por ambos lados**.',
    );
    expect(i).toBeGreaterThan(-1);
    expect(list[i + 1]).toBe(
      '**Si eliges cobrar en crédito en tienda:** tu **saldo de crédito** y el **historial de sus movimientos** (abonos, usos, devoluciones y ajustes, con su fecha, monto y el pedido o la solicitud de venta relacionados).',
    );
  });

  it('§3: b) cobro con crédito y d) pago por SPEI o en crédito', () => {
    const list = items('finalidades-primarias');
    expect(list).toContain(
      'b) Procesar tus compras, cobrarlas a través de Stripe o con tu crédito en tienda y enviarte confirmaciones.',
    );
    expect(list).toContain(
      'd) Cotizar, recibir, verificar y **pagarte** las cartas que nos vendes (por SPEI o en crédito en tienda, según elijas), y administrar tu saldo de crédito y sus movimientos.',
    );
  });

  it('§6: los movimientos del crédito se conservan por el plazo fiscal', () => {
    expect(items('conservacion').join('\n')).toContain(
      'la CLABE cifrada de esas operaciones) y los movimientos de tu crédito en tienda **por el plazo que exigen las disposiciones fiscales aplicables**.',
    );
  });
});
