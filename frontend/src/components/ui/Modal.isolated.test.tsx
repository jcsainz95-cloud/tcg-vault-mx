import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Modal } from './Modal';

/** §FOLIO-FICHA FF-13/FF-14: ventana aislada, opción apagada por defecto. jsdom no tabula solo: se mide la vuelta. */
const tree = (open: boolean, isolated?: boolean) => (
  <div>
    <button type="button">detrás</button>
    <aside {...({ inert: '' } as object)}>ya inerte</aside>
    <section>
      <Modal open={open} isolated={isolated} onClose={() => {}} title="Ventana" footer={<button type="button">último</button>}>
        <button type="button">medio</button>
      </Modal>
    </section>
  </div>
);
const behind = () => screen.getByText('detrás');
const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });

describe('Modal · aislada', () => {
  it('por defecto no toca el fondo ni el tabulador', () => {
    render(tree(true));
    expect(behind()).not.toHaveAttribute('inert');
    screen.getByText('último').focus();
    expect(tab()).toBe(true);
    expect(screen.getByText('último')).toHaveFocus();
  });

  it('abierta: el fondo queda inerte y Tab / Shift+Tab dan la vuelta; al cerrar se restaura solo lo suyo', () => {
    const view = render(tree(true, true));
    expect(behind()).toHaveAttribute('inert');
    expect(screen.getByRole('dialog').closest('[inert]')).toBeNull();
    const first = screen.getByRole('button', { name: 'Close' });
    const last = screen.getByText('último');
    expect(screen.getByRole('dialog')).toHaveFocus();
    tab(true);
    expect(last).toHaveFocus();
    tab();
    expect(first).toHaveFocus();
    tab(true);
    expect(last).toHaveFocus();
    // Foco perdido (p. ej. un botón que se deshabilita): vuelve adentro.
    last.blur();
    tab();
    expect(first).toHaveFocus();
    // En medio, el navegador tabula solo.
    screen.getByText('medio').focus();
    expect(tab()).toBe(true);

    view.rerender(tree(false, true));
    expect(behind()).not.toHaveAttribute('inert');
    expect(screen.getByText('ya inerte')).toHaveAttribute('inert');
  });
});
