# PROJECT.md — TCG HUNT (marketplace Pokémon TCG con bóveda, México)

> **Estado vigente, no bitácora** (anterior: `docs/archive/PROJECT.md`). **Decisiones literales del dueño:** `HECHOS.md`
> (no se re-preguntan; **manda HECHOS**); historia: `docs/DECISIONES.md`. Marca **TCG HUNT** (`tcghunt.mx`); razón social pendiente.

## 1. Idea y problema
Cartas y sellado de Pokémon en México con **precio derivado del mercado** y **bóveda de custodia** (se envía solo
cuando el cliente lo pide); también **compramos cartas** (buylist). Texto largo: `docs/archive/PROJECT_HISTORICO.md`.

## 2. Roles
| Rol | Puede | No puede |
|---|---|---|
| **Invitado** | Comprar con correo + dirección, **solo envío a domicilio**; seguir su pedido por enlace tokenizado; luego crear cuenta y reclamar el pedido | Bóveda, buylist, portafolio |
| **Cliente** (`customer`) | Registro con correo/contraseña o Google; celular obligatorio para todos al entrar (10 dígitos MX, no se borra; §CELULAR); comprar a bóveda o domicilio; bóveda y portafolio con gráfica; retiros; vender (buylist); lista de deseos | Back-office, dinero de la plataforma |
| **Operador de bóveda** (`vault_operator`) | M1 inventario, M4 «Pedidos por preparar» (envíos, colocaciones, «Por reponer»), M5 buylist hasta verificación; ofertas de buylist **hasta su tope** (dial M10); comprar/cancelar guías Skydropx; reembolsar **solo** la carta faltante/dañada de un ENVÍO en preparación, **tope MX$5,000 por 24 h**; M6: lista y ficha de clientes con totales y notas | Diales, finanzas, SPEI, reembolso total, KYC, altas, staff, bloquear, editar celular |
| **Súper-admin** (`super_admin`, el dueño; **una sola cuenta**, sin 2FA por ahora) | Todo M1–M11; único que saca dinero (SPEI buylist, reembolsos), edita diales, ve finanzas, verifica KYC, autoriza ofertas sobre tope | — |
| **Staff sin correo** | Operadores/admins entran con **usuario + contraseña**; el dueño restablece su contraseña; contraseña temporal **obliga** a cambiarla | KYC (no aplica) |

## 3. Reglas de negocio críticas (vigentes)
**Condición e identidad**
- Raw solo **Near Mint (NM)**. Gradeadas (PSA/CGC): el slab es la garantía (empresa + grado + `certNumber` verificable).
  Sellado: condición propia (Mint / «Detalle menor en caja»).
- Cartas: imagen de catálogo (pokemontcg.io), sin fotos propias. Accesorios sí llevan foto.
- **Acabado/versión** (Normal, Reverse Holo, Holofoil, 1st Edition) se captura y se valúa por separado.
- **Master Set / sets multi-parte**: subsets con set-id propio (p. ej. `cel25` + `cel25c`) se **agrupan solo en
  presentación** (tienda, M1 Master Set, bóveda); no cambian identidad ni precio de la carta.
- Folio de inventario legible `INV-000123`; folio propio de pedido en cada guía.

**Precio (venta)**
- Precio **puro por valor de mercado** (§N): una curva por eje de dinero; rareza y acabado ya no fijan precio.
- **Piso MX$25**; publicar al piso cuando el mercado cae debajo aplica **solo a ex y Double Rare** (resto se retiene).
- Precio exhibido **con IVA dentro** (dial de traslación, arranca 100 %); **ninguna pantalla apila IVA** encima y
  **no se rotula** «IVA incluido» junto al precio.
- El precio exhibido se calcula **una vez al día**; **se cobra el precio que el cliente vio**.
- Sellado: precio automático (mercado + margen) de respaldo; si el dueño escribe precio final, manda el suyo.
- Precios robustos multi-fuente con candado anti-inflado (§PRE). Mercado de carta en español = inglés × 75 % (dial).
- Dinero siempre en **centavos enteros MXN**; markup y gross-up de comisión de Stripe calculados en servidor.

**Compra, pago y custodia**
- Checkout con **Stripe** (modo real desde 2026-10-16, según el dueño). Webhook firmado e idempotente.
- Destino **bóveda** (requiere cuenta) o **domicilio**. Titularidad `pending` → `settled` al liquidar; solo se retira lo `settled`.
- Retiro sin mínimo de cartas; envío nacional; retiro con tarifa fija configurable (M10) hasta ENV3-b; **todo paquete va asegurado** (costo nuestro). **§RETIRO-SALIDA:** cartas fuera de bóveda al `enviado` (DECISIONES).
- **§ENV3 (HECHOS 2026-11-19; `docs/DECISIONES.md`; gates qa + seg.):** domicilio cobra **costo real de la guía FedEx con seguro y zona extendida + MX$20**, según CP y contenido; **gratis desde MX$4,000** (tras descuento). Mostrado = cobrado, congelado en el pedido; respaldo en tabla por CP; guía más cara ⇒ AG-26. Retiro: ENV3-b.
- Guías con **Skydropx** desde «Capturar guía»: el operador elige paquetería (preferida preseleccionada) y puede corregir toda la dirección (queda auditado). Correo «Entregado» y «en sucursal» automáticos.
- **§PERSONA (HECHOS 2026-11-18; `docs/DECISIONES.md`; gates qa + seg.):** «Entregado en persona» solo con envío preparado y sin guía: `entregado` con los mismos efectos de inventario, paquetería 0 y un correo. **No reembolsa envío** (AG-25). Sin «deshacer».
- Accesorios y energías: solo con envío a domicilio (cross-sell), precio final del dueño con IVA. Descuentos (§DSC, alcance B).

**Buylist (compramos cartas)**
- Cotizador público: carta + acabado, NM fija; muestra **valor de mercado junto a «Te pagamos»**.
  Curva de fábrica: 30 % hasta MX$25, 40 % en MX$100, 50 % desde MX$500 (`backend/src/common/pricing-curve.ts`).
- Ciclo: solicitud (celular + dirección + KYC con INE cifrada) → oferta por correo → acepta/rechaza → guía Skydropx **de entrada** pagada por nosotros y **descontada del pago** → recepción y verificación → pago **SPEI** (solo súper-admin) → publicar.
- Sin oferta en 7 días hábiles ⇒ correo «no procederemos». Aceptada sin guía en 7 días ⇒ se cancela sola.
  Aceptada no se cancela: se rechazan cartas malas con motivo. El operador puede declinar (auditado).
- **§BUYLIST-ES** (HECHOS 2026-11-27; `docs/API_CONTRACT_BUYLIST_ES.md`): el vendedor marca por carta Inglés/Español (y «De liga»); español = mercado −15 % y luego el % de la curva (1,000→850→425), desglosado en mesa y correos. Detalle: DECISIONES. **§BUYLIST-PERSONA** (HECHOS 2026-11-30; `API_CONTRACT_BUYLIST_PERSONA.md`): el dueño marca «en persona»: sin guía ni descuento.
- **Bounties**: nunca pagan arriba del mercado (`min(bounty, mercado)`); se pueden eliminar.
- Topes AML/mensuales por vendedor según dial; KYC lo verifica **solo el dueño**.

**Disputas y reembolsos**
- **No hay disputas en la tienda.** Tras la entrega el cliente escribe a soporte («Escríbenos») o reclama a su banco
  vía Stripe (contracargo). Sin plazo escrito en términos.
- Reembolso de **solo la carta** que llegó mal (desde Ventas, con motivo). Retiro de bóveda entregado: devolución por SPEI.
- Faltante/dañada al preparar: se reembolsa esa carta (carta + su parte de comisión); el pedido sigue.
- Reembolsos manuales SPEI: «pagado + quién»; topes contra errores de dedo; el dueño los ve en el panel.

**Control de gasto y legal**
- Avisos y topes sobre lo que cuesta dinero (p. ej. MX$2,500 en guías por persona en 24 h). Todo AUTO; lo manual es excepción con costo.
- Aviso de privacidad y términos mínimos; en vivo sin datos fiscales (se regulariza). PII (INE, CLABE, RFC) cifrada y enmascarada; INE con retención acotada.

**Specs en `docs/specs/` (HECHOS 2026-11-06/10):** **P-PROMOS** import TCGCSV todo-o-nada, sin precio ⇒ PRICE_PENDING. **§PSA-ACABADO** estimado «si se gradea» por acabado; sin separación ⇒ «sin estimado». **§PROMOS-MASTERSET** promos bajo cada Master Set, sin sumar. **§AUTO** sync diario con reintento, duda ⇒ cuarentena; manual solo KYC, SPEI, empaque.
**§REPORTES-CEO (HECHOS 2026-11-22/23; `API_CONTRACT_REPORTES.md`; gates qa + seg.; solo `super_admin` ve dinero):** «junta de dirección» por áreas, cada cifra en UNA pantalla; R5 **pendiente:** spread de envíos (default: fuera del ingreso).
**§D9 · comisión DENTRO del precio (HECHOS 2026-11-09; `docs/specs/D9_COMISION.md`):** el precio exhibido ya incluye la comisión (≈4.4 %), sin decir «comisión»; Stripe es solo gasto; precio final del dueño no se toca.
**§WSH (HECHOS 2026-11-08):** lista de deseos siempre activa. **§PROV (HECHOS 2026-11-12; `docs/DECISIONES.md`; `API_CONTRACT_PROVEEDORES.md`; gates qa + seg.):** mayoreo con tiendas aliadas (mín. 1 case); rol `supplier` aislado; **tope duro 100 % del mercado**; automatismos APAGADOS al arrancar. **§MARKETPLACE-PROV (HECHOS 2026-11-22; `API_CONTRACT_MARKETPLACE.md`):** por invitación, ≥15 proveedores, margen neto ≥3 %.

**§PISO-COSTO (HECHOS 2026-11-28; `API_CONTRACT_PISO_COSTO.md` + anexo `_CRITERIOS`, PC-1..38, `GET /count`, interruptor en Configuración; gates qa + seg.):** SKU con costo neto promedio ≥ MX$50 que perdería al precio de mercado se OCULTA solo (A); el dueño puede liberarlo con un precio MÍNIMO hasta que el mercado se recupere (B). Nace en `shadow`; `on` tras medir.
## 4. Fuera de alcance hoy
Envío internacional · japonés (después) · fotos propias de cartas · pentest externo (riesgo aceptado por el dueño) · Meta Ads / bots en redes · disputas dentro de la tienda.

## 5. Restricciones técnicas
Repo **público**: ningún secreto en el árbol. Solo producción (no hay staging); blanco de seguridad = local.
Publica **solo la rama `production`** (Vercel + Railway despliegan al recibir push). ES por defecto, EN a un clic.
Stack y estructura en `docs/ARCHITECTURE.md`; endpoints en `docs/API_CONTRACT.md`.

## 6. Criterios de aceptación vigentes (resumen por área)
1. **Tienda**: catálogo con filtros, ficha con IVA incluido, sellado y accesorios.
2. **Checkout**: invitado o cuenta; bóveda/domicilio; desglose; Stripe real; correo.
3. **Bóveda/portafolio**: cartas en custodia, pestaña Sellado, valuación y gráfica.
4. **Retiro/envío**: solicitud, cobro, guía Skydropx, rastreo y correos. **§ENV3**: solo con CP; cotización caducada ⇒ 409; ≥ MX$4,000 o código gratis ⇒ 0.
5. **Buylist**: cotizador público; ciclo completo hasta SPEI y publicación; KYC con INE.
6. **Back-office M1–M11**: inventario, precios, ventas, pedidos, buylist, usuarios, finanzas, analítica, configuración.
7. **Cuentas**: verificación de correo, recuperación, Google, cuenta solo con correo.
8. **Seguridad**: sin críticos/altos abiertos; dinero idempotente sin carreras; authz por rol sin IDOR.
9. **§PERSONA**: botón solo con `preparedAt` y sin guía; 2 pulsaciones ⇒ 1 entrega y 1 correo; P&L sin «costo faltante».
10. **§ORIGEN-VISITA** (HECHOS 2026-11-26; `API_CONTRACT_ORIGEN.md`): origen del pedido sin cookies; ≥ 90 % con origen (con N).
11. **§AUTO-ENLACE** (HECHOS 2026-11-27; `API_CONTRACT_AUTOENLACE.md`; gates qa + seg.): cada día se ligan y precian solas cartas sin precio (primero las a la venta); lo irresoluble sale en UNA lista; solo por nombre IGUAL.
12. **§SEO-AGOTADA** (HECHOS 2026-12-02): agotada ⇒ indexable, «Agotado» visible, `Product` sin `offers`; sin `price` ⇒ sin `Offer`.
13. **§PEDIDOS-FALLIDOS** (HECHOS 2026-12-06 B; `API_CONTRACT_PEDIDOS_FALLIDOS.md`, PF-1..14; gates qa + seg.): el pedido fallido guarda su motivo; vencido o rechazado ⇒ UN correo automático «reintenta» (sin precios; default ON).
14. **§BUSCADOR** (HECHOS 2026-12-07; `API_CONTRACT_BUSCADOR.md`, BUS-1..31; gates qa + seg.): error de dedo ⇒ «¿Quisiste decir [nombre]?» con resultados; sin stock ⇒ sin precio ni «disponible» + «Avísame»; Demanda no lista lo ya a la venta.
15. **§CARDSHOW-EVENTOS** (HECHOS 2026-12-07/08; `API_CONTRACT_CARDSHOW_EVENTOS.md` + `…_CRITERIOS.md`, 6 entregas; gates qa + seg.): todo se paga con precios del panel: Entrada general + torneos opcionales; QR al correo de quien paga; sin «Estado»; cancelar solo antes de empezar (reembolso total automático).
16. **§NOMBRE-APELLIDO** (HECHOS 2026-12-09; `API_CONTRACT_NOMBRE_APELLIDO.md`, NA-1..12; gates qa + seg.): nombre y apellidos reales en casillas separadas; incompleto o username ⇒ se pide al entrar.
17. **§CS-RECUPERA** (HECHOS 2026-12-09; `API_CONTRACT_CARDSHOW_RECUPERA.md`, CSR-1..22; gates qa + seg.): «Avísame del próximo» pide tipo (Asistente / Vendedor / Patrocinador) en todas las etapas y se guarda en Contactos con su tipo; mapa embebido desde la dirección del lugar; lockup «TCG HUNT × Jakomi» y hero oscuro, con interruptor de Jakomi (default ON); privacidad 0.8 por el celular y negocio.

## 7. Métrica de «lanzado»
Tienda en vivo cobrando en real, con compra, bóveda, retiro, buylist y reembolso recorridos de punta a punta en producción.

## 8. Preguntas abiertas
En `PENDIENTES.md`; las respondidas pasan a `HECHOS.md`.
