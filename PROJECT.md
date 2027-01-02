# PROJECT.md — TCG HUNT (marketplace Pokémon TCG con bóveda, México)

> **Estado vigente** (anterior: `docs/archive/PROJECT.md`). **Manda `HECHOS.md`** (no se re-pregunta); historia: `docs/DECISIONES.md`.
> Marca **TCG HUNT** (`tcghunt.mx`); razón social pendiente.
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
- Checkout con **Stripe** (modo real). Webhook firmado e idempotente.
- Destino: con cuenta, **bóveda**; invitado, **domicilio**. Titularidad `pending` → `settled` al liquidar; solo se retira lo `settled`. **§BOVEDA-DIRECCION** (`…_BOVEDA_DIRECCION.md`): comprar en línea a bóveda exige dirección completa guardada; no retroactivo.
- Retiro sin mínimo de cartas; envío nacional; retiro con tarifa fija configurable (M10) hasta ENV3-b; **todo paquete va asegurado por su valor real** (costo nuestro). **§RETIRO-SALIDA:** cartas fuera de bóveda al `enviado` (DECISIONES).
- **§ENV3 (HECHOS 2026-11-19; DECISIONES; qa + seg.):** domicilio cobra **costo real de la guía FedEx (seguro, zona extendida) + MX$20**, según CP; **gratis desde MX$4,000**. Mostrado = cobrado, congelado; guía más cara ⇒ AG-26.
- **§SEGURO-DIN** (`…_SEGURO_DINAMICO.md`): pasos de MX$500, mín. MX$500, tope MX$10,000; costo cotizado.
- Guías con **Skydropx** desde «Capturar guía»: operador elige paquetería y corrige dirección (auditado). Correos «Entregado» y «en sucursal» automáticos.
- **§PERSONA (HECHOS 2026-11-18; DECISIONES; qa + seg.):** «Entregado en persona» solo con envío preparado y sin guía: `entregado`, paquetería 0, un correo. **No reembolsa envío** (AG-25).
- Accesorios y energías: con cuenta, a bóveda; invitado, solo domicilio. Precio final del dueño con IVA. Descuentos (§DSC, alcance B).

**Buylist (compramos cartas)**
- Cotizador público: carta + acabado, NM fija; muestra **valor de mercado junto a «Te pagamos»**.
  Curva de fábrica: 30 % hasta MX$25, 40 % en MX$100, 50 % desde MX$500.
- Ciclo: solicitud (celular + dirección + KYC con INE cifrada) → oferta por correo → acepta/rechaza → guía Skydropx **de entrada** pagada por nosotros y **descontada del pago** → recepción y verificación → pago **SPEI** (solo súper-admin) → publicar.
- Sin oferta en 7 días hábiles ⇒ correo «no procederemos». Aceptada sin guía en 7 días ⇒ se cancela sola.
  Aceptada no se cancela: se rechazan cartas malas con motivo. El operador puede declinar (auditado).
- **§BUYLIST-ES** (HECHOS 2026-11-27; `…_BUYLIST_ES.md`): el vendedor marca Inglés/Español (y «De liga»); español = mercado −15 % y luego la curva. **§BUYLIST-PERSONA** (HECHOS 2026-11-30): «en persona»: sin guía ni descuento.
- **Bounties**: nunca pagan arriba del mercado (`min(bounty, mercado)`); se pueden eliminar.
- Topes AML/mensuales por vendedor según dial; KYC lo verifica **solo el dueño**.
- **§CREDITO-TIENDA** (dueño 2026-12-31; `…_CREDITO_TIENDA.md`, 1..36; qa + seg.): SPEI o crédito en tienda (+10 %); nace apagado.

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
**§REPORTES-CEO (HECHOS 2026-11-22/23; `…_REPORTES.md`; gates qa + seg.; solo `super_admin` ve dinero):** junta por áreas. Tablero BI (**aprobado** 2027-01-01, los 7 juntos): `…_REPORTES_TABLERO{,_2}.md`, TB-1..30; todo exportable a Excel.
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
4. **Retiro/envío** (§3). **§ENV3**: solo con CP; cotización caducada ⇒ 409; ≥ MX$4,000 o código gratis ⇒ 0.
5. **Buylist** (§3): ciclo completo hasta SPEI y publicación.
6. **Back-office M1–M11**.
7. **Cuentas**: verificación de correo, recuperación, Google, cuenta solo con correo.
8. **Seguridad**: sin críticos/altos abiertos; dinero idempotente sin carreras; authz por rol sin IDOR.
Del 9 en adelante: fecha en HECHOS, anexo `docs/API_CONTRACT_*.md` y gates qa + seg.
9. **§PERSONA**: 2 pulsaciones ⇒ 1 entrega y 1 correo. 10. **§ORIGEN-VISITA**: origen del pedido sin cookies.
11. **§AUTO-ENLACE**: a diario se ligan y precian solas las cartas sin precio; lo irresoluble, en UNA lista.
12. **§SEO-AGOTADA**: indexable, «Agotado» visible, sin `offers`.
13. **§PEDIDOS-FALLIDOS** (PF-1..14): guarda motivo; vencido/rechazado ⇒ UN correo «reintenta».
14. **§BUSCADOR** (BUS-1..31): error de dedo ⇒ «¿Quisiste decir…?»; **§BUSCADOR-COLECCION** (`DECISIONES.md`, BCOL-1..12): buscar por colección. 15. **§CARDSHOW-EVENTOS**.
16-17. **§NOMBRE-APELLIDO** NA-1..12, **§CS-RECUPERA** CSR-1..22, **§BOVEDA-REMEDIAR** BR-1..12, **§REPORTES-A** RA-1..13.
18. **§FOTO** (FT-1..41, FT-A1..A11): alta por foto; sin guardar fotos.
19. **§LAK + §SPEI** (LAK-1..12, SPEI-1..22): recoger con cita; SPEI, reserva 72 h. Sin nombre y celular no hay pedido ni trámite.
20. **§BALL** (BALL-1..33): todo patrón = versión propia con SU precio; el dueño reclasifica.
21. **§LECTURA** (LEC-1..18, LMCP-1..16): API y MCP solo lectura; agregados, 0 PII.
22. **§PPT-MEMORIA-TECHO**: PPT no cuenta como mercado aparte. **§PRECIO-EVIDENCIA**: precio automático solo con evidencia; sin ella, referencia = lo listado; nada se libera solo por tiempo.
23. **§BUSCAR-CARTA** (BC-1..13, BCA-1..7): el buscador de Compra busca sets y cartas, con precio.
24. **§PRECIOS-RETENCION** (`DECISIONES.md`): 14 días; empate: gana tcgdex. 25. **§BALL-ASC** (dueño 2026-12-29; `…_BALL.md` 1..9): M1: patrón sin reverse normal, alta y visible; baja rápida pregunta versión, nunca otra.
26. **§MKT-MEDIR-ACC** (dueño 2026-12-30; `DECISIONES.md`): en `/accesorios`, `/decks-meta` y lo que abren: aviso de cookies al entrar directo; sin aceptar no sale nada; aceptando, ver y agregar se miden en Meta y GA4, también desde un mazo o «¿Te falta algo?»; el aviso de privacidad nombra accesorios y mazos.
27. **§MKT-PAGADOS** (dueño 2026-12-30): por semana o mes cerrado y `utm_content`, solo `utm_medium=paid`: pedidos y MX$ EXACTOS (aun 1), sin datos de personas ni productos (teléfono/CURP ⇒ «(oculto)»); lo demás igual. Prueba: `utm_medium=paid&utm_content=prueba` ⇒ «1» y su monto al cerrar la semana. También por día CDMX (`?day=`; hoy, con cortes cada 6 h): 7 días suman la semana; futuro ⇒ 400. Panel del analista por día (`aggregates?day=`, §MKT.I): solo días cerrados y solo totales de su lista blanca; hoy ⇒ 400. **Atribución** (dueño 2027-01-01): si la visita que compró llegó por anuncio pagado, la venta es del anuncio aunque hubiera otro primer origen; igual en panel y lectura, también en semanas pasadas. Primer origen `ig/bio` + visita `ig/paid/prueba` ⇒ «prueba».
28. **§SURTIDO** (dueño 2026-12-30/31; `DECISIONES.md`; cambia 718 y 749): «¿Te falta algo?» surte solo: uno por categoría antes de repetir; «Sugerido» es opcional; ventas no influyen. SUR-1: sleeves, toploaders y binders, N=3 ⇒ uno de cada. SUR-2: rota entre visitas; dentro de una no salta. SUR-3: también con sesión, y lo agregado va a bóveda.
## 7. Métrica de «lanzado»
Tienda en vivo cobrando en real, con compra, bóveda, retiro, buylist y reembolso recorridos de punta a punta en producción.
## 8. Preguntas abiertas
En `PENDIENTES.md`; las respondidas pasan a `HECHOS.md`.
