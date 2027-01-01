/**
 * SUR-QA-2: mientras se crea la sesión de pago o está abierta la ventana de pago, ningún control de dentro cambia el
 * carrito. `fieldset disabled` apaga botones y campos sin tocar cada componente.
 */
export function CartLock({ locked, children }: { locked: boolean; children: React.ReactNode }) {
  return (
    <fieldset disabled={locked} className="min-w-0">
      {children}
    </fieldset>
  );
}
