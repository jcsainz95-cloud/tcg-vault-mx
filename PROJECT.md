# PROJECT.md — TCG HUNT (marketplace Pokémon TCG con bóveda, México)

> **Estado vigente, no bitácora** (anterior: `docs/archive/PROJECT.md`). **Decisiones literales del dueño:** `HECHOS.md`
> (no se re-preguntan; **manda HECHOS**); historia: `docs/DECISIONES.md`. Marca **TCG HUNT** (`tcghunt.mx`); razón social pendiente.

## 1. Idea y problema
Cartas y sellado de Pokémon en México con **precio derivado del mercado** y **bóveda de custodia**; también **compramos cartas** (buylist).

## 2. Roles
| Rol | Puede | No puede |
|---|---|---|
| **Invitado** | Comprar con correo, nombre, celular y dirección (envío o recoger); seguir su pedido por enlace tokenizado; luego crear cuenta y reclamar el pedido | Bóveda, buylist, portafolio |
| **Cliente** (`customer`) | Registro con correo/contraseña o Google; celular obligatorio para todos al entrar (10 dígitos MX, no se borra; §CELULAR); comprar solo a bóveda; bóveda y portafolio con gráfica; retiros; vender (buylist); lista de deseos | Back-office, dinero de la plataforma |
| **Operador de bóveda** (`vault_operator`) | M1 inventario, M4 «Pedidos por preparar» (envíos, colocaciones, «Por reponer»), M5 buylist hasta verificación; ofertas de buylist **hasta su tope** (dial M10); comprar/cancelar guías Skydropx; reembolsar **solo** la carta faltante/dañada de un ENVÍO en preparación, **tope MX$5,000 por 24 h**; M6: clientes (totales y notas) | Diales, finanzas, SPEI, reembolso total, KYC, altas, staff, bloquear, editar celular |
| **Súper-admin** (`super_admin`, el dueño; **una sola cuenta**, sin 2FA por ahora) | Todo M1–M11; único que saca dinero (SPEI buylist, reembolsos), edita diales, ve finanzas, verifica KYC, autoriza ofertas sobre tope | — |
| **Staff sin correo** | Operadores/admins entran con **usuario + contraseña**; contraseña temporal **obliga** a cambiarla | KYC |

## 3. Reglas de negocio críticas (vigentes)
**Condición e identidad**
- Raw solo **Near Mint (NM)**. Gradeadas (PSA/CGC): el slab es la garantía (empresa + grado + `certNumber` verificable).
  Sellado: condición propia (Mint / «Detalle menor en caja»).
- Cartas: imagen de catálogo, sin fotos propias. Accesorios sí llevan foto.
- **Acabado/versión** (Normal, Reverse Holo, Holofoil, 1st Edition) se captura y se valúa por separado; el **patrón** (§BALL) es versión propia con su precio.
- **Master Set / sets multi-parte**: subsets con set-id propio se **agrupan solo en
  presentación** (tienda, M1 Master Set, bóveda); no cambian identidad ni precio de la carta.
- Folio de inventario `INV-000123`; folio propio de pedido en cada guía.

**Precio (venta)**
- Precio **puro por valor de mercado** (§N): una curva por eje de dinero; rareza y acabado ya no fijan precio.
- **Piso MX$25**; publicar al piso cuando el mercado cae debajo aplica **solo a ex y Double Rare** (resto se retiene). **§PISO-DECKS** (`…_PISO_DECKS.md`; qa + seg.): decks publicados, mín. MX$23 visibles; precio a mano manda.
- Precio exhibido **con IVA dentro** (dial de traslación, arranca 100 %); **ninguna pantalla apila IVA** encima y
  **no se rotula** «IVA incluido» junto al precio.
- El precio exhibido se calcula **una vez al día**; **se cobra el precio que el cliente vio**.
- Sellado: precio automático (mercado + margen) de respaldo; si el dueño escribe precio final, manda el suyo.
- Precios robustos multi-fuente con candado anti-inflado (§PRE). Mercado de carta en español = inglés × 75 % (dial).
- Dinero siempre en **centavos enteros MXN**; markup y gross-up de comisión de Stripe calculados en servidor.

**Compra, pago y custodia**
- Checkout con **Stripe** (modo real desde 2026-10-16, según el dueño). Webhook firmado e idempotente.
- Destino: con cuenta, **bóveda**; invitado, **domicilio**. Titularidad `pending` → `settled` al liquidar; solo se retira lo `settled`. **§BOVEDA-DIRECCION** (HECHOS 2026-12-21; `…_BOVEDA_DIRECCION.md`, BD-1..10; qa + seg.): comprar en línea a bóveda exige una dirección completa guardada (la valida el servidor); mismo dinero; no retroactivo; lo del operador, exento.
- Retiro sin mínimo de cartas; envío nacional; retiro con tarifa fija configurable (M10) hasta ENV3-b; **todo paquete va asegurado por su valor real** (costo nuestro). **§RETIRO-SALIDA:** cartas fuera de bóveda al `enviado` (DECISIONES).
- **§ENV3 (HECHOS 2026-11-19; DECISIONES; qa + seg.):** domicilio cobra **costo real de la guía FedEx (seguro, zona extendida) + MX$20**, según CP; **gratis desde MX$4,000**. Mostrado = cobrado, congelado; guía más cara ⇒ AG-26.
- **§SEGURO-DIN (HECHOS 2026-12-20; `…_SEGURO_DINAMICO.md`, SD-1..24; qa + seg.):** seguro por valor real, no escalones: pasos de MX$500, mín. MX$500, tope MX$10,000; costo = el que cotiza la paquetería.
- Guías con **Skydropx** desde «Capturar guía»: operador elige paquetería y corrige dirección (auditado). Correos «Entregado» y «en sucursal» automáticos.
- **§PERSONA (HECHOS 2026-11-18; DECISIONES; qa + seg.):** «Entregado en persona» solo con envío preparado y sin guía: `entregado`, paquetería 0, un correo. **No reembolsa envío** (AG-25).
- Accesorios y energías: solo con envío a domicilio (cross-sell), precio final del dueño con IVA. Descuentos (§DSC, alcance B).

**Buylist (compramos cartas)**
- Cotizador público: carta + acabado, NM fija; muestra **valor de mercado junto a «Te pagamos»**.
  Curva de fábrica: 30 % hasta MX$25, 40 % en MX$100, 50 % desde MX$500.
- Ciclo: solicitud (celular + dirección + KYC con INE cifrada) → oferta por correo → acepta/rechaza → guía Skydropx **de entrada** pagada por nosotros y **descontada del pago** → recepción y verificación → pago **SPEI** (solo súper-admin) → publicar.
- Sin oferta en 7 días hábiles ⇒ correo «no procederemos». Aceptada sin guía en 7 días ⇒ se cancela sola.
  Aceptada no se cancela: se rechazan cartas malas con motivo. El operador puede declinar (auditado).
- **§BUYLIST-ES** (HECHOS 2026-11-27; `…_BUYLIST_ES.md`): el vendedor marca Inglés/Español (y «De liga»); español = mercado −15 % y luego la curva. **§BUYLIST-PERSONA** (HECHOS 2026-11-30): «en persona»: sin guía ni descuento.
- **Bounties**: nunca pagan arriba del mercado (`min(bounty, mercado)`); se pueden eliminar.
- Topes AML/mensuales por vendedor según dial; KYC lo verifica **solo el dueño**.

**Disputas y reembolsos**
- **No hay disputas en la tienda.** Tras la entrega el cliente escribe a soporte («Escríbenos») o reclama a su banco
  vía Stripe (contracargo).
- Reembolso de **solo la carta** que llegó mal (desde Ventas, con motivo). Retiro de bóveda entregado: devolución por SPEI.
- Faltante/dañada al preparar: se reembolsa esa carta (carta + su parte de comisión); el pedido sigue.
- Reembolsos manuales SPEI: «pagado + quién»; topes contra errores de dedo; el dueño los ve en el panel.

**Control de gasto y legal**
- Avisos y topes sobre lo que cuesta dinero. Todo AUTO; lo manual es excepción con costo. **Excepción (`…_FRENO_RETENCION.md` §5):** un cambio grande sin retener lo revisa el dueño (correo 8:00).
- Aviso de privacidad y términos mínimos; en vivo sin datos fiscales (se regulariza). PII (INE, CLABE, RFC) cifrada y enmascarada; INE con retención acotada.
**Specs `docs/specs/` (HECHOS 2026-11-06/10):** P-PROMOS, §PSA-ACABADO, §PROMOS-MASTERSET, §AUTO (sync diario con reintento, duda ⇒ cuarentena; manual solo KYC, SPEI, empaque, guías sin rastreo).
**§REPORTES-CEO (HECHOS 2026-11-22/23; `…_REPORTES.md`; gates qa + seg.; solo `super_admin` ve dinero):** junta por áreas.
**§D9** (HECHOS 2026-11-09; `docs/specs/D9_COMISION.md`): el precio exhibido ya incluye la comisión (≈4.4 %), sin decirlo; el precio final del dueño no se toca.
**§WSH (HECHOS 2026-11-08):** lista de deseos siempre activa. **§PROV (HECHOS 2026-11-12; `…_PROVEEDORES.md`; qa + seg.):** mayoreo con tiendas aliadas (mín. 1 case); rol `supplier` aislado; **tope duro 100 % del mercado**; automatismos APAGADOS al arrancar. **§MARKETPLACE-PROV** (2026-11-22): por invitación, ≥15 proveedores, margen neto ≥3 %.
**§PISO-COSTO** (HECHOS 2026-11-28; `…_PISO_COSTO.md`, PC-1..38; qa + seg.): SKU con costo neto promedio ≥ MX$50 que perdería al precio de mercado se OCULTA solo; el dueño lo libera con precio MÍNIMO; `shadow`, `on` tras medir.
## 4. Fuera de alcance hoy
Envío internacional · japonés (después) · fotos propias de cartas · pentest externo (riesgo aceptado por el dueño) · Meta Ads / bots en redes · disputas dentro de la tienda.

## 5. Restricciones técnicas
Repo **público**: ningún secreto en el árbol. Solo producción (no hay staging); blanco de seguridad = local.
Publica **solo la rama `production`** (Vercel + Railway despliegan al recibir push). ES por defecto, EN a un clic.

## 6. Criterios de aceptación vigentes (resumen por área)
1-3. **Tienda** (filtros, ficha con IVA incluido, sellado, accesorios) · **Checkout** (invitado o cuenta, bóveda/domicilio, Stripe real, correo) · **Bóveda/portafolio** (custodia, Sellado, valuación, gráfica).
4. **Retiro/envío**: solicitud, cobro, guía Skydropx, rastreo y correos. **§ENV3**: solo con CP; cotización caducada ⇒ 409; ≥ MX$4,000 o código gratis ⇒ 0.
5. **Buylist**: cotizador público; ciclo completo hasta SPEI y publicación; KYC con INE.
6. **Back-office M1–M11**: inventario, precios, ventas, pedidos, buylist, usuarios, finanzas, analítica, configuración.
7. **Cuentas**: verificación de correo, recuperación, Google, cuenta solo con correo.
8. **Seguridad**: sin críticos/altos abiertos; dinero idempotente sin carreras; authz por rol sin IDOR.
9. **§PERSONA**: botón solo con `preparedAt` y sin guía; 2 pulsaciones ⇒ 1 entrega y 1 correo; P&L sin «costo faltante».
10. **§ORIGEN-VISITA** (HECHOS 2026-11-26; `…_ORIGEN.md`): origen del pedido sin cookies.
11. **§AUTO-ENLACE** (HECHOS 2026-11-27; `…_AUTOENLACE.md`; qa + seg.): cada día se ligan y precian solas las cartas sin precio; lo irresoluble sale en UNA lista.
12. **§SEO-AGOTADA** (HECHOS 2026-12-02): agotada ⇒ indexable, «Agotado» visible, sin `offers`.
13. **§PEDIDOS-FALLIDOS** (HECHOS 2026-12-06 B; `…_PEDIDOS_FALLIDOS.md`, PF-1..14; qa + seg.): pedido fallido guarda su motivo; vencido/rechazado ⇒ UN correo «reintenta».
14. **§BUSCADOR** (HECHOS 2026-12-07; `…_BUSCADOR.md`, BUS-1..31; qa + seg.): error de dedo ⇒ «¿Quisiste decir…?». **§BUSCADOR-COLECCION** (`DECISIONES.md`, BCOL-1..12): buscar por colección.
15. **§CARDSHOW-EVENTOS** (HECHOS 2026-12-07/08; `…_CARDSHOW_EVENTOS.md` + `_CRITERIOS`; qa + seg.).
16-17. **§NOMBRE-APELLIDO** NA-1..12, **§CS-RECUPERA** CSR-1..22, **§BOVEDA-REMEDIAR** BR-1..12, **§REPORTES-A** RA-1..13 (anexos `docs/API_CONTRACT_*.md`; qa + seg.).
18. **§FOTO** (HECHOS 2026-12-09/10; `…_FOTO.md`, FT-1..41, FT-A1..A11; qa + seg.): alta por foto; sin guardar fotos.
19. **§LAK + §SPEI** (HECHOS 2026-12-11; `API_CONTRACT_LAK_SPEI.md`, LAK-1..12, SPEI-1..22; qa + seg.): recoger en persona con cita; SPEI, reserva 72 h. Sin nombre y celular no hay pedido ni trámite (`…_CONTACTO.md`).
20. **§BALL** (HECHOS 2026-12-11; `…_BALL.md`, BALL-1..33; qa + seg.): todo patrón = versión propia con SU precio de TCGCSV; el dueño reclasifica.
21. **§LECTURA** (HECHOS 2026-12-12; `API_CONTRACT_LECTURA*.md`, LEC-1..18, LMCP-1..16; qa + seg.): API y MCP solo lectura, token `finance-reader`; agregados, 0 PII.
22. **§PPT-MEMORIA-TECHO** (HECHOS 2026-12-16; `…_PPT_MEMORIA_TECHO.md`): PPT no cuenta como mercado aparte. **§PRECIO-EVIDENCIA** (HECHOS 2026-12-19; `…_PRECIO_EVIDENCIA.md`; qa + seg.; L1 autorizado): el precio automático solo existe con evidencia; sin ella, referencia = lo listado y nada se libera solo por tiempo.
23. **§BUSCAR-CARTA** (HECHOS 2026-12-18; `…_BUYLIST_BUSCAR_CARTA.md`, BC-1..13, BCA-1..7; qa + seg.): el buscador de Compra busca sets y cartas, con su precio.
24. **§PRECIOS-RETENCION** (`DECISIONES.md`): 14 días; empate: gana tcgdex. 25. **§BALL-ASC** (dueño 2026-12-29; `…_BALL.md` 1..9; qa + seg.): M1: patrón sin reverse normal, alta y visible; baja rápida pregunta versión, nunca otra.
## 7. Métrica de «lanzado»
Tienda en vivo cobrando en real, con compra, bóveda, retiro, buylist y reembolso recorridos de punta a punta en producción.

## 8. Preguntas abiertas
En `PENDIENTES.md`; las respondidas pasan a `HECHOS.md`.
