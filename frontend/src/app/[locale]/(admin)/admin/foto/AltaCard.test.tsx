import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../messages/es.json';

vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { AltaCard } from './AltaCard';
import { statusKey } from './ShotParts';
import { editsFor, shotErrorReason } from '@/lib/photo/use-photo-shots';

const single = {
  rank: 1, kind: 'single', cardId: 'c1', name: 'Umbreon', setName: 'PRE', setCode: 'PRE', number: '1', language: 'en', finish: 'holofoil', stampType: null, imageUrl: null, confidence: 90,
  versions: [
    { language: 'en', stampType: null, finish: 'holofoil', marketCents: 100000, buySuggestedCents: 70000 },
    { language: 'es', stampType: 'league', finish: 'holofoil', cardProductId: 9, marketCents: 75000, buySuggestedCents: 52500 },
  ],
};

function Wrap({ onEdits = vi.fn(), chosen, isSuperAdmin = true, over = {} }: { onEdits?: (e: never) => void; chosen: Record<string, unknown>; isSuperAdmin?: boolean; over?: Record<string, unknown> }) {
  const [edits, setEdits] = useState(() => editsFor(chosen as never));
  const shot = { id: 's1', mode: 'alta', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen, edits, retakeStreak: 0, showManual: false, confirm: { state: 'idle' }, ...over };
  return (
    <NextIntlClientProvider locale="es" messages={es}>
      <AltaCard shot={shot as never} isSuperAdmin={isSuperAdmin} online onRetake={() => {}} onChoose={() => {}} onEdits={(e) => { onEdits(e as never); setEdits((p) => ({ ...p, ...e })); }} onToggleManual={() => {}} onConfirm={() => {}} onRemove={() => {}} />
    </NextIntlClientProvider>
  );
}

describe('§FOTO · AltaCard', () => {
  it('ES→Liga: idioma y liga son controles distintos; 750 / 525 y se queda en español con cardProductId 9', () => {
    const onEdits = vi.fn();
    render(<Wrap chosen={single} onEdits={onEdits} />);
    fireEvent.change(screen.getByLabelText('Idioma'), { target: { value: 'es' } });
    fireEvent.change(screen.getByLabelText('Liga'), { target: { value: 'league' } });
    expect(onEdits).toHaveBeenLastCalledWith({ cardProductId: 9 });
    expect((screen.getByLabelText('Idioma') as HTMLSelectElement).value).toBe('es');
    expect(screen.getByTestId('market').textContent).toContain('750');
    expect((screen.getByLabelText('Costo de compra') as HTMLInputElement).value).toBe('525.00');
  });

  it('sin fila de liga no hay selector «Liga»', () => {
    render(<Wrap chosen={{ ...single, versions: [single.versions[0]] }} />);
    expect(screen.queryByLabelText('Liga')).toBeNull();
  });

  it('el operador ve el selector de versiones (liga incluida) y ninguna cifra', () => {
    const ops = single.versions.map(({ marketCents: _m, buySuggestedCents: _b, ...r }) => r);
    render(<Wrap chosen={{ ...single, versions: ops }} isSuperAdmin={false} />);
    fireEvent.change(screen.getByLabelText('Idioma'), { target: { value: 'es' } });
    expect(screen.getByRole('option', { name: 'Liga' })).toBeTruthy();
    expect(screen.queryByTestId('market')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\d{3},?\d{3}|750|525/);
  });

  const slab = { ...single, kind: 'slab', cardId: undefined, versions: undefined, cert: '12345678', gradingCompany: 'PSA', gradeValue: '10', prefill: { marketCents: 1, buySuggestedCents: 1 } };

  it('slab: certificado prellenado y editable; inválido ⇒ mensaje en el campo y Confirmar deshabilitado; vacío es válido', () => {
    const onEdits = vi.fn();
    render(<Wrap chosen={slab} onEdits={onEdits} />);
    const input = screen.getByLabelText('Número de certificado') as HTMLInputElement;
    expect(input.value).toBe('12345678');
    for (const bad of ['12AB', '123', '12-34-5678', '1234567890123']) {
      fireEvent.change(input, { target: { value: bad } });
      expect(screen.getByText(/de 6 a 12 dígitos/)).toBeTruthy();
      expect((screen.getByTestId('confirm') as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.queryByText(/de 6 a 12 dígitos/)).toBeNull();
    expect((screen.getByTestId('confirm') as HTMLButtonElement).disabled).toBe(false);
  });

  it('slab: 400 por certNumber ⇒ motivo traducido junto al campo (no el message del servidor)', () => {
    render(<Wrap chosen={slab} over={{ confirm: { state: 'error', reason: 'cert' } }} />);
    expect(screen.getByText(/no aceptó el certificado/)).toBeTruthy();
    expect(screen.queryByTestId('confirm-error')).toBeNull();
  });

  it('error genérico: texto traducido, jamás el message del servidor', () => {
    render(<Wrap chosen={single} over={{ confirm: { state: 'error', reason: 'generic', message: 'Server boom' } }} />);
    expect(screen.getByTestId('confirm-error').textContent).toBe('No se pudo confirmar. Intenta de nuevo.');
  });

  it('slab sin certificado confirmado: «sin certificado», no «falta el precio»', () => {
    render(<Wrap chosen={{ ...slab, cert: undefined }} over={{ status: 'confirmed', confirm: { state: 'done', folios: ['F1'], published: false, alreadyApplied: false } }} />);
    expect(screen.getByText('Creada sin publicar: sin certificado.')).toBeTruthy();
    expect(screen.queryByText(/falta el precio/)).toBeNull();
  });

  it('M10: el estado no listo muestra la etiqueta del motivo (statusKey), no un texto fijo', () => {
    expect(statusKey({ status: 'queued', queuedWhy: 'cap' })).toBe('queuedCap');
    expect(statusKey({ status: 'queued', queuedWhy: 'rate' })).toBe('queuedRate');
    expect(statusKey({ status: 'queued', queuedWhy: 'conflict' })).toBe('queuedConflict');
    expect(statusKey({ status: 'queued' })).toBe('queued');
    expect(statusKey({ status: 'ready' })).toBe('ready');
    render(<Wrap chosen={single} over={{ status: 'queued', queuedWhy: 'cap', response: null }} />);
    expect(document.body.textContent).toContain((es as unknown as { admin: { photo: { status: Record<string, string> } } }).admin.photo.status.queuedCap);
  });
});

/** §CONSOLAS-ANCLA (criterio 16): con mercado y `buy:null`, el súper-admin no confirma sin teclear el costo. */
describe('§CONSOLAS-ANCLA · AltaCard', () => {
  const noAnchor = { ...single, versions: single.versions.map((v) => ({ ...v, buySuggestedCents: null })) };
  const confirmButton = () => screen.getByTestId('confirm') as HTMLButtonElement;
  const cost = () => screen.getByLabelText('Costo de compra') as HTMLInputElement;

  it('súper-admin sin precio comprobado: campo vacío, su frase, y confirmar solo con costo escrito', () => {
    render(<Wrap chosen={noAnchor} />);
    expect(screen.getByTestId('market').textContent).toContain('1,000');
    expect(cost().value).toBe('');
    expect(screen.getByText('Sin precio comprobado: teclea el costo.')).toBeTruthy();
    expect(confirmButton().disabled).toBe(true);
    fireEvent.change(cost(), { target: { value: '400' } });
    expect(confirmButton().disabled).toBe(false);
    fireEvent.change(cost(), { target: { value: '' } });
    expect(confirmButton().disabled).toBe(true);
  });

  it('con sugerido: como hoy', () => {
    render(<Wrap chosen={single} />);
    expect(screen.queryByText(/Sin precio comprobado/)).toBeNull();
    expect(confirmButton().disabled).toBe(false);
  });

  it('operador: el rechazo del servidor manda a «Alta por lote», sin cifras', () => {
    const ops = single.versions.map(({ marketCents: _m, buySuggestedCents: _b, ...r }) => r);
    render(<Wrap chosen={{ ...single, versions: ops }} isSuperAdmin={false} over={{ confirm: { state: 'error', reason: 'noVerified' } }} />);
    expect(screen.getByTestId('confirm-error').textContent).toBe('Sin precio comprobado: súbela con «Alta por lote» y escribe lo que pagaste.');
    expect(screen.queryByRole('button', { name: 'Confirmar de todos modos' })).toBeNull();
  });

  it('súper-admin: rechazo al confirmar por falta de precio comprobado ⇒ pide el costo una sola vez', () => {
    render(<Wrap chosen={{ ...single, versions: undefined, prefill: { marketCents: 100000, buySuggestedCents: 70000 } }} over={{ confirm: { state: 'error', reason: 'noVerified' } }} />);
    expect(screen.getAllByText('Sin precio comprobado: teclea el costo.')).toHaveLength(1);
    expect(screen.queryByTestId('confirm-error')).toBeNull();
  });

  it('costo por encima del precio comprobado: su aviso y «confirmar de todos modos»', () => {
    render(<Wrap chosen={single} over={{ confirm: { state: 'error', reason: 'aboveVerified' } }} />);
    expect(screen.getByTestId('confirm-error').textContent).toBe('El costo está por encima del precio comprobado.');
    expect(screen.getByRole('button', { name: (es as unknown as { admin: { photo: { card: { confirmAnyway: string } } } }).admin.photo.card.confirmAnyway })).toBeTruthy();
  });

  it('el motivo sale de `details.reason`, no del código solo', () => {
    expect(shotErrorReason('PHOTO_MARKET_UNAVAILABLE', { reason: 'no_verified_price' })).toBe('noVerified');
    expect(shotErrorReason('PHOTO_MARKET_UNAVAILABLE', {})).toBe('noMarket');
    expect(shotErrorReason('COST_ABOVE_MARKET', { reason: 'above_verified_price' })).toBe('aboveVerified');
    expect(shotErrorReason('COST_ABOVE_MARKET', { marketCents: 1 })).toBe('aboveMarket');
  });
});
