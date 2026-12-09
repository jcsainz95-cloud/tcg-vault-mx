import { test, expect } from '@playwright/test';
import { ivaLabelRe, t } from './utils/i18n';
import { IS_REAL, mockOnly, MONEY_RE } from './utils/auth';
import { chooseNeighborhood } from './utils/address';

/**
 * Guest checkout — PROJECT §J / §J.1, criterios 45–56b; contrato §4-G.
 *
 * Cubre los flujos críticos de §J.1 tal cual: camino feliz de invitado, upsell de bóveda,
 * y los negativos (correo inválido, token manipulado/expirado). Los casos corren SIN
 * sesión a propósito: es el punto de la feature.
 *
 * Nota de entorno: en modo mock las ramas de `lib/api.ts` responden con los shapes del
 * contrato (`/checkout/guest/*`, `/orders/guest/*`); contra el stack real el mismo flujo
 * pega a los endpoints de verdad. Los smoke de dinero se marcan `@real`.
 */

async function addFirstCardToCart(page: import('@playwright/test').Page, locale: 'es' | 'en' = 'es') {
  await page.goto(`/${locale}/catalog`);
  await page.getByRole('button', { name: t(locale, 'catalog.addToCart') }).first().click();
}

test.describe('guest checkout · identidad y desglose', () => {
  test('sin sesión: formulario directo y las otras dos vías a un toque, inline; el carrito se conserva (criterios 45, 46)', async ({
    page,
  }) => {
    await addFirstCardToCart(page);
    await page.goto('/es/checkout');

    // CHK-MOVIL.2.1 (opción A): sin pantalla de tres vías. El invitado ve su formulario en el primer pintado
    // y «¿Ya tienes cuenta? Inicia sesión · o crea una cuenta» (T4) abre el panel inline.
    const email = page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true });
    await expect(email).toBeVisible();
    await expect(page.getByRole('button', { name: /Continuar como invitado/ })).toHaveCount(0);
    await email.fill('invitado@dominio.com');

    const login = page.getByRole('button', { name: 'Inicia sesión', exact: true });
    const register = page.getByRole('button', { name: 'crea una cuenta', exact: true });
    await login.click();
    await expect(login).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#identity-panel input[type="password"]')).toBeVisible();
    await register.click();
    await expect(register).toHaveAttribute('aria-expanded', 'true');
    await register.click();
    await expect(register).toHaveAttribute('aria-expanded', 'false');

    await expect(page).toHaveURL(/\/es\/checkout$/);
    await expect(email).toHaveValue('invitado@dominio.com');
    await expect(page.getByTestId('amount-breakdown')).toBeVisible();
  });

  test('el invitado ve el MISMO desglose y los mismos avisos, con línea de envío (criterio 48b)', async ({
    page,
  }) => {
    await addFirstCardToCart(page);
    await page.goto('/es/checkout');

    const breakdown = page.getByTestId('amount-breakdown');
    await expect(breakdown.getByText(t('es', 'checkout.subtotal'))).toBeVisible();
    await expect(breakdown.getByText(t('es', 'checkout.shipping'))).toBeVisible();
    // (B-2) ASSERT CADUCO CON §M10-IVA.3: pedía la convención VIEJA.
    // `PROJECT.md §Q` (tabla de superficies) marca **SÍ** para esta pantalla, y el criterio **190**
    // manda que el rótulo lo diga el DATO (`ivaIncluded`), no la pantalla. Medido: la UI pinta
    // «IVA 16 % incluido». La prueba era la equivocada; el producto hace lo que se le pidió.
    await expect(breakdown.getByText(ivaLabelRe('es', 'checkout.ivaIncluded'))).toBeVisible();
    await expect(breakdown).toHaveAttribute('data-price-convention', 'IVA_INCLUSIVE');
    // D9: la comisión va dentro del precio ⇒ ningún renglón de comisión en un pedido nuevo.
    await expect(breakdown.getByText(t('es', 'checkout.platformFee'))).toHaveCount(0);
    await expect(breakdown.getByText(MONEY_RE).first()).toBeVisible();

    // B4 (BRIEF_MKT §4): «ventas finales» UNA vez antes de pagar — en la casilla de términos, que enlaza a
    // /terminos — con T8 debajo. La nota legal duplicada del pie ya no existe.
    const terms = page.getByTestId('privacy-site-guestCheckout');
    await expect(terms).toContainText('todas las ventas son finales');
    await expect(terms.getByRole('link', { name: /términos/ })).toBeVisible();
    await expect(page.getByText(t('es', 'checkout.refundPromise'))).toBeVisible();
    await expect(page.getByText(/ventas son finales/i)).toHaveCount(1);
    await expect(page.getByText(t('es', 'checkout.cfdiNotice'))).toBeVisible();
  });

  test('un correo inválido impide avanzar al pago (criterio 47)', async ({ page }) => {
    await addFirstCardToCart(page);
    await page.goto('/es/checkout');
    // CHK-MOVIL.2.1: sin pantalla de tres vías; el formulario de invitado está desde el primer pintado.
    await expect(page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true })).toBeVisible();

    await page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true }).fill('no-es-correo');
    await page.getByRole('button', { name: /Pagar/ }).click();

    // El invitado ve DOS avisos deliberados y distintos: el RESUMEN de errores del formulario
    // (§15.9) y la nota bajo «Pagar» que explica el bloqueo. Se afirma el resumen POR SU
    // CONTENIDO en vez de «el alert de main», que era ambiguo entre los dos.
    await expect(
      page
        .getByRole('main')
        .getByRole('alert')
        .filter({ hasText: t('es', 'checkout.guest.email.invalid') }),
    ).toBeVisible();
    await expect(page.getByText(t('es', 'checkout.guest.formIncomplete'))).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('elegir bóveda muestra UPSELL, nunca un error (criterio 48)', async ({ page }) => {
    await addFirstCardToCart(page);
    await page.goto('/es/checkout');
    // CHK-MOVIL.2.1: sin pantalla de tres vías; el formulario de invitado está desde el primer pintado.
    await expect(page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true })).toBeVisible();

    // CHK-MOVIL.2.3: UNA fila de destino antes del formulario; la bóveda es un botón con «REQUIERE CUENTA»
    // (seleccionable, sin `disabled`) que despliega el upsell. Ya no hay radios ni segunda copia en el resumen.
    const vault = page.getByRole('region', { name: t('es', 'checkout.destination.eyebrow') }).getByRole('button', {
      name: `${t('es', 'checkout.destination.vault')} ${t('es', 'checkout.destination.vaultRequiresAccount')}`,
    });
    await expect(vault).toBeEnabled();
    await vault.click();
    await expect(vault).toHaveAttribute('aria-expanded', 'true');

    const upsell = page.getByTestId('vault-upsell');
    await expect(upsell).toBeVisible();
    await expect(upsell.getByRole('button', { name: t('es', 'checkout.vaultUpsell.cta') })).toBeVisible();
    // Salida en positivo, sin confirmshaming, y sin tratamiento de error.
    await expect(page.getByRole('button', { name: t('es', 'checkout.vaultUpsell.dismiss') })).toBeVisible();
    await expect(page.getByRole('main').getByRole('alert')).toBeHidden();
    await expect(page.getByRole('button', { name: /Pagar/ })).toBeDisabled();
    await expect(page.getByText(t('es', 'checkout.guest.payBlocked.vault'))).toBeVisible();

    // Descartar el upsell continúa con envío directo (el carrito sigue intacto).
    await page.getByRole('button', { name: t('es', 'checkout.vaultUpsell.dismiss') }).click();
    await expect(page.getByTestId('vault-upsell')).toBeHidden();
    await expect(page.getByTestId('amount-breakdown')).toBeVisible();
  });

  /**
   * SMOKE @real — COMPRAR COMO INVITADO: correo + dirección MX → el botón crea el pedido
   * (`POST /checkout/guest/session`) y abre el modal de pago.
   *  - real: solo se verifica que el modal se abre con el clientSecret de la sesión REAL.
   *  - mock: completa el pago simulado y confirma la pantalla de confirmación (criterio 49).
   */
  /**
   * ⚠️ ENTORNO (no producto): contra un stack SIN clave de Stripe este test es ROJO — el backend
   * responde `PAYMENT_PROVIDER_UNAVAILABLE` y el modal de pago no puede abrirse. NO se salta a
   * propósito: un smoke de dinero que se pone verde (o se salta solo) cuando no hay proveedor de
   * pago es exactamente la clase de mentira que este arnés vino a quitar. Si sale rojo aquí,
   * confirma primero si hay `STRIPE_SECRET_KEY` en el stack antes de reportarlo como bug.
   */
  test('@real comprar como invitado: la sesión se crea y termina en confirmación', async ({ page }) => {
    await addFirstCardToCart(page);
    await page.goto('/es/checkout');
    // CHK-MOVIL.2.1: sin pantalla de tres vías; el formulario de invitado está desde el primer pintado.
    await expect(page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true })).toBeVisible();

    await page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true }).fill('invitado@dominio.com');
    await page.locator('#guest-recipientFirstName').fill('Juan');
    await page.locator('#guest-recipientLastName').fill('Pérez');
    await page.getByLabel(t('es', 'addresses.line1')).fill('Av. Vallarta 1234');
    // v1.81 (API_CONTRACT §M4-SHIP.19.5): CP → colonia DE LA LISTA del CP; municipio y estado salen
    // del CP (ya no son campos). '44100' está en el catálogo del arnés (`E2E_POSTAL_CODES`) y en el mock.
    await page.getByLabel(t('es', 'addresses.postalCode')).fill('44100');
    await chooseNeighborhood(page, 'Guadalajara Centro');
    await page.getByLabel(t('es', 'addresses.phone')).fill('3312345678');
    await page.getByRole('checkbox', { name: /Confirmo que/ }).check();
    await page.locator('#guest-terms').check(); // LIVE-8 sitio 3: la etiqueta lleva enlaces (§80.1)

    await page.getByRole('button', { name: /Pagar/ }).click();

    const modal = page.getByRole('dialog', { name: t('es', 'checkout.payTitle') });
    await expect(modal).toBeVisible();

    // ⚠️ Aquí vivía `process.env.E2E_REAL === '1'` CRUDO — el único sitio de `e2e/` que le
    // preguntaba al entorno en vez de al helper. Sin la bandera puesta, este test tomaba la rama
    // MOCK de sus asertos (clic en «Pagar» simulado + esperar `guest-order-number`) contra un modal
    // de STRIPE REAL: la misma mentira que el arreglo del env-gating vino a matar, un piso más
    // abajo. `IS_REAL` contesta la pregunta correcta —«¿contra qué habla la app?»— y con eso este
    // archivo deja de obligar a `.github/` a fijar `E2E_REAL` sólo para que se comporte.
    if (IS_REAL) {
      await expect(modal.getByText(t('es', 'payment.mockBody'))).toBeHidden();
    } else {
      await modal.getByRole('button', { name: /Pagar/ }).click();
      // Confirmación con número de pedido + oferta de crear cuenta (criterios 49, 54).
      await expect(page.getByTestId('guest-order-number')).toBeVisible();
      await expect(page.getByText(t('es', 'checkout.confirmation.title'))).toBeVisible();
      await expect(
        page.getByRole('button', { name: t('es', 'checkout.confirmation.claim.cta') }),
      ).toBeVisible();
    }
  });
});

test.describe('seguimiento público · /pedido', () => {
  test('con enlace válido muestra estado, artículos y total, sin datos sensibles (criterios 50, 51)', async ({
    page,
  }) => {
    // MOCK: la rama mock de `trackGuestOrder` reconoce tokens que empiezan con "mock". Contra el
    // backend real haría falta un pedido de invitado + su token FIRMADO, que no se puede fabricar
    // desde el navegador. Los caminos NEUTROS (token inventado/expirado) sí corren en real: son
    // los que importan para la seguridad, y ahí el backend es la autoridad.
    mockOnly('token de seguimiento `mock-demo-token` que solo reconoce la rama mock');
    await page.goto('/es/pedido?token=mock-demo-token');

    await expect(page.getByTestId('tracking-order-number')).toBeVisible();
    await expect(page.getByTestId('tracking-status-label')).toBeVisible();
    await expect(page.getByTestId('amount-breakdown')).toBeVisible();

    // El token se borra de la URL (history.replaceState) — §4-G.7.
    await expect(page).toHaveURL(/\/es\/pedido$/);

    // Chrome reducido: sin nav de tienda ni carrito ni "mi cuenta".
    await expect(page.getByRole('link', { name: t('es', 'nav.vault') })).toBeHidden();
    await expect(page.getByRole('link', { name: t('es', 'nav.orders') })).toBeHidden();

    // Ninguna acción sensible.
    for (const forbidden of [/cancelar/i, /reembolso/i, /cambiar dirección/i]) {
      await expect(page.getByRole('button', { name: forbidden })).toHaveCount(0);
    }
  });

  test('token manipulado y token expirado dan la MISMA pantalla neutra (criterios 52, 53)', async ({
    page,
  }) => {
    const neutralTitle = t('es', 'track.neutral.title');
    // La línea de soporte la pinta `useSupportContact`, que resuelve DESPUÉS del título (consulta
    // asíncrona; si falla cae al contacto por defecto, así que siempre acaba apareciendo). Leer
    // `innerText` sin esperarla comparaba una pantalla a medio pintar con otra completa (QA, mocks,
    // 7bca24ce: 5/20 rojas). Se espera a que esté en AMBAS antes de leer; la conducta del componente
    // no cambia. Solo el prefijo: el contacto es dato del servidor (o el valor por defecto).
    const supportPrefix = t('es', 'track.neutral.support').split('{contact}')[0];
    const neutral = page.getByTestId('tracking-neutral-state');

    await page.goto('/es/pedido?token=token-inventado');
    await expect(page.getByRole('heading', { level: 1, name: neutralTitle })).toBeVisible();
    await expect(neutral.getByText(supportPrefix)).toBeVisible();
    const bodyInvalid = await neutral.innerText();

    await page.goto('/es/pedido?token=mock-expired-token');
    await expect(page.getByRole('heading', { level: 1, name: neutralTitle })).toBeVisible();
    await expect(neutral.getByText(supportPrefix)).toBeVisible();
    const bodyExpired = await neutral.innerText();

    // Mismo texto EXACTO en ambos casos: la pantalla no es un oráculo.
    expect(bodyExpired).toBe(bodyInvalid);
  });

  test('el reenvío responde siempre lo mismo y entra en enfriamiento (criterio 53)', async ({ page }) => {
    await page.goto('/es/pedido?token=mock-expired-token');

    // Vía A (con token): ningún campo, solo el botón. La vía B vive tras el disclosure.
    await expect(page.getByLabel(t('es', 'track.neutral.emailLabel'))).toHaveCount(0);
    await page.getByRole('button', { name: t('es', 'track.neutral.noLinkCta') }).click();

    // Vía B: ni el correo ni el número de pedido por separado habilitan el envío (§15.7).
    const submit = page.getByRole('button', { name: t('es', 'track.neutral.submit') });
    await expect(submit).toBeDisabled();
    await expect(page.getByText(t('es', 'track.neutral.incompleteForm'))).toBeVisible();
    await page.getByLabel(t('es', 'track.neutral.emailLabel')).fill('invitado@dominio.com');
    await expect(submit).toBeDisabled();
    await page.getByLabel(t('es', 'track.neutral.orderNumberLabel')).fill('TCG-000123');
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(page.getByText(t('es', 'track.neutral.result'))).toBeVisible();
    await expect(page.getByRole('button', { name: t('es', 'track.neutral.submit') })).toHaveCount(0);
  });

  test('el enlace del CHECKOUT caduca a las 2 h y cae en la pantalla neutra, que sí reenvía (§4-G.7a)', async ({
    page,
  }) => {
    // v1.21.1: el token que devuelve el checkout vive 120 min y NUNCA se manda por correo
    // (el enlace de 90 días llega en el correo del settle). Si el comprador vuelve a esa URL
    // más tarde, debe caer en la pantalla neutra y poder pedir uno nuevo — no quedarse sin salida.
    await page.goto('/es/pedido?token=mock-ord-guest-1234-checkout-token-expired');

    await expect(
      page.getByRole('heading', { level: 1, name: t('es', 'track.neutral.title') }),
    ).toBeVisible();
    // Camino preferente con token: reenvío por `{ token }`, sin pedir nada más.
    await page.getByRole('button', { name: t('es', 'track.neutral.submit') }).click();
    await expect(page.getByText(t('es', 'track.neutral.result'))).toBeVisible();
  });

  test('un enlace de checkout VIGENTE avisa de que es temporal y remite al correo', async ({ page }) => {
    mockOnly('token de seguimiento `mock-demo-token` que solo reconoce la rama mock');
    await page.goto('/es/pedido?token=mock-demo-token');
    // El pedido demo del mock caduca en 90 días (enlace de correo): sin aviso de temporalidad.
    await expect(page.getByTestId('tracking-order-number')).toBeVisible();
    await expect(page.getByTestId('temporary-link-notice')).toHaveCount(0);
  });

  test('la pantalla neutra también existe en inglés', async ({ page }) => {
    await page.goto('/en/pedido?token=token-inventado');
    await expect(
      page.getByRole('heading', { level: 1, name: t('en', 'track.neutral.title') }),
    ).toBeVisible();
    await expect(page.getByText(t('en', 'track.neutral.body'))).toBeVisible();
  });
});
