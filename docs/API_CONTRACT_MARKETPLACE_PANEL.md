# API_CONTRACT_MARKETPLACE_PANEL · Catálogo de pantallas y correos del vendedor (§MARKETPLACE-PROV; 2026-12-20)

Especificación para la maqueta (HECHOS:584 «ver todo los correos las pantallas que ven»). Solo diseño: rige «Todavía no arranques». Ids: **P##** = pantalla, **E##** = correo. Columna D/P: **D** = decidido por el dueño (fila de HECHOS); **P** = propuesta a confirmar; **P\*** = diseño firme (DECISIONES) sin fila propia del dueño. Base: INVENTARIO §3-§5, DECISIONES §MARKETPLACE-PROV «Diseño funcional», contrato §1b y §2. Rutas bajo `/supplier/market`. Mobile-first (D, HECHOS:342-344).

**Reglas de texto (HECHOS:577):** nada dice ni sugiere que TCG HUNT revise, verifique, inspeccione o autentique piezas del vendedor; el estado `pending_review` se rotula **«En espera»** con su motivo (P: no «en revisión», para que no suene a revisión física); el precio nunca lleva «IVA incluido»; el vendedor no muestra teléfono, enlaces ni WhatsApp (se rechazan al guardar). Ninguna pantalla ni correo muestra nombre, correo, teléfono o pedido del cliente (la guía PDF es la excepción inevitable, HECHOS:346). Todo dinero lleva el desglose comisión / costo de cobro / neto (D, HECHOS:340; contrato §0).

## 1. Pantallas (25)
| Id | Pantalla · ruta | Lote | Enseña | Puede hacer | Estados | D/P |
|---|---|---|---|---|---|---|
| P00 | Entrar · `/login` | L1 | Correo y contraseña | Entrar, recuperar contraseña | error de datos; cuenta suspendida (403 con texto y contacto de la tienda); **dada de baja por la tienda** (403, contrato §4b); **baja por 8 faltas** (solo lectura de estado de cuenta) | P |
| P01 | Aceptar invitación · `/invite/:token` | L1 | Su comisión pactada (default 10 %, mínimo 7.4 %), términos | Crear contraseña, aceptar términos | válida; **vencida (14 d)**; usada; error de red | D :339 |
| P02 | Datos de pago · `/invite/:token/pago` | L1 | Titular y CLABE de 18 dígitos | Guardar | CLABE inválida (dígito verificador) y titular que no coincide: error en el campo, no avanza | P* |
| P03 | Inicio · `/` | L1 | Aviso principal según el caso y accesos; **bloque «Avisos» (últimos 3 y cuántos faltan por atender, → P07)** | Ir a publicar, ventas, ofertas, avisos | **vacío** «Tu cuenta está lista; falta publicar»; con avisos (términos nuevos, CLABE en espera, pausa, vitrina); venta apagada (`marketSalesEnabled=false`): «Tus piezas se mostrarán cuando abramos» | P |
| P04 | Aceptar términos nuevos · `/terms` | L1 | Qué cambió y texto completo | Aceptar | **bloquea** todo el panel hasta aceptar (403 `TERMS_REACCEPT`) | D :349 |
| P05 | Cómo trabajamos · `/como-trabajamos` | L1 | Versión vigente y la que aceptó (siempre disponible, sin importar estado) | Leer, descargar | sin estados | D :349 |
| P06 | Mi cuenta · `/account` | L1 | Comisión efectiva, últimos 4 dígitos de CLABE, titular | Cambiar CLABE | **CLABE en espera 72 h** (aviso al correo anterior; pagos pasan al siguiente lote); error de validación | P* |
| P07 | Avisos · `/inbox` (campana con contador en la cabecera de todo el panel; bloque en P03) | L1 | Lista, lo nuevo primero: asunto (el de E##), una línea de resumen, fecha; los **por atender** arriba con su plazo («te quedan 3 h») | Abrir un aviso (va a la pantalla de su botón y queda leído), «Marcar todo como leído»; filtro Todos / Por atender. **Solo avisos de la tienda: sin chat ni respuesta** (D, dueño 2026-12-28) | **vacía** «Aquí verás lo que pase con tus piezas, ventas y pagos»; **por atender** (plazo vivo; pasa sola a «atendido» al cumplirse la acción o vencer); no leído (punto y negrita) / leído; **todo leído** «Estás al día»; sin avisos de más de 90 d (se archivan solos). Nunca bloquea: P04 sigue mandando | D :590; detalle P |
| P10 | Mis piezas · `/listings` | L2 | Lista con estado, precio, mercado, neto y vista | Publicar, pausar, cambiar precio, retirar; filtros | **vacío**; **En espera** (motivo); en vivo; pausada; **No se pudo publicar** (motivo); vendida; apartada (cliente pagando); **pausa/bloqueo por faltas** (publicar desactivado con causa y fecha) | D :585 |
| P11 | Publicar pieza · `/listings/new` | L2 | Pasos: tipo (slab o suelta NM) → carta → versión (patrón, sello) y acabado → cert → 2 fotos (slab) o imagen de catálogo (suelta) → **precio** con comisión, «Tú recibes» y mercado de referencia (contrato §1b) | Guardar y publicar | **cert repetido**; foto ausente o mala; suelta: casilla «Es Near Mint» obligatoria; precio bajo el mínimo (slab MX$1,500; suelta NM MX$150); error de red | D :344,345,585; mínimos P |
| P12 | Confirmar precio · ventana en P11/P14 | L2 | «Tu precio está N % arriba/abajo del mercado» o «sin referencia de mercado» | Confirmar o corregir | arriba del doble; abajo de la mitad; sin referencia. **No bloquea** | P |
| P13 | Detalle de pieza · `/listings/:id` | L2 | Estado, motivo, fotos, precio, cambios de precio restantes hoy, oferta vigente | Cambiar precio, pausar, retirar | En espera (a 7 días se rechaza sola); apartada (precio bloqueado); con oferta vigente | P |
| P14 | Cambiar precio · ventana en P10/P13 | L2 | Precio actual, nuevo neto, mercado | Guardar | límite de 3 cambios al día; pieza apartada o vendida (409) | P |
| P20 | Ventas por enviar · `/sales` | L5 | Piezas vendidas sin datos del cliente, cuenta regresiva (12 h confirmar, 2 días hábiles enviar) | Abrir venta | **vacío**; urgentes (< 3 h); pausa/retención por faltas (aviso fijo) | D :340 |
| P21 | Detalle de venta · `/sales/:id` | L5 | El paquete: sus piezas, neto, plazos, estado | Confirmar (marcar la que no tiene); descargar guía PDF; subir 1 a 3 fotos del paquete con la guía pegada; marcar enviado | por confirmar; por enviar; enviada; entregada y en ventana de 7 días; liberable; **cancelada** (sin confirmar / sin enviar / paquetería retrasada sin falta); reclamo abierto | D :340,346 |
| P22 | Reclamo · `/claims/:id` | L5 | Motivo, texto y fotos de la pieza del cliente (sin sus datos), plazo de 72 h | Responder con texto y hasta 5 fotos (contrato §6c) | abierto; **sin respuesta 72 h ⇒ reembolso y falta**; resuelto a favor; reembolsado; pieza de regreso con guía nueva | D :340,346 |
| P23 | Faltas · `/strikes` | L5 | Puntos vigentes, causa, fecha, caducidad (180 d), consecuencia | Leer | **0 faltas**; **3 pausa**; **5 retención de pago**; **8 baja**; falta marcada «fuerza mayor» | D :339 |
| P30 | Estado de cuenta · `/statement` | L6 | Retenido, disponible, liquidado; por venta: precio, comisión, costo de cobro, neto | Filtrar fechas, descargar | **vacío**; pago retenido por CLABE nueva; descuento por contracargo (P*) o por guía de regreso (renglón aparte, contrato §5b) | D :340 |
| P31 | Lote de pago · `/statement/:batch` | L6 | Quincena (15 y último), referencia SPEI, fecha, desglose | Leer | pendiente; pagado; fallido | D :340,341 |
| P40 | Ofertas · `/offers` | L7 | Oferta de la tienda contra lo que ganaría vendiendo a su precio, vigencia 72 h | Aceptar o rechazar (opcional, sin falta) | **vacío**; vigente; vencida; vendida antes; retirada por la tienda; compra garantizada (tipo auto) | D :340,348 |
| P41 | Enviar a la tienda · `/offers/:id` | L7 | Guía pagada por la tienda, plazo de 5 días hábiles, pago SPEI | Descargar guía, subir foto del paquete | aceptada; enviada; **cancelada por no enviar (falta de 1 punto)**; pagada | D :341 |
| P50 | Esto buscan tus clientes · `/demand` | L8 | Cartas con búsquedas y listas de deseos (agregados) | Ir a publicar esa carta | **vacío** (menos de 5 personas por carta, no se muestra) | D :344 |
| P51 | Modo evento · botón fijo en P10 | L8 | Interruptor y fecha de reanudación | Pausar todo / reanudar | encendido (se reanuda solo a 7 días); ventas apartadas siguen | D :342 |
| P52 | Invitación a evento · `/events/:id` | L8 | Pack de información del evento | «Me interesa esta edición» | sin responder; registrado. Nada más (sin cupos ni pagos) | D :343 |
| P60 | Mi vitrina · `/brand` | L9 | Nombre, texto corto, logo, **estilo (20)**, **foto de encabezado opcional** (PNG/JPG ≤ 4 MB, ≥ 1200 × 400; recorte arriba/centro/abajo; aviso «sin teléfonos, redes ni QR»), color, tipo de letra, enlace público y vista previa (INVENTARIO §5) | Encender/apagar, guardar, subir/cambiar/quitar foto | **apagada** (comisión normal); encendida (11.5 %); sin indexar / indexable (≥ 5 piezas y 0 reportes); **devuelta al tema neutro por 3 reportes**; **bloqueada por faltas graves**; error: texto con enlace o teléfono se rechaza; foto con formato, peso o medidas inválidas (se queda la anterior); foto quitada por la tienda | D :573; detalles P |

## 2. Correos al vendedor (43; todos con la cola de correo existente y reintento)
Pie fijo: «Cómo trabajamos» (P05). Botón = ruta de §1.

**Canal (D :590 la bandeja; reparto P):** todo aviso nace en la misma acción que su correo y queda en P07 (una entrada por hecho, aunque el correo salga a dos direcciones o recuerde un plazo). **Ambos** = correo al momento + bandeja, solo si (a) un plazo vencido le cuesta venta, dinero o una falta, (b) es dinero pagado, retenido o descontado, o (c) es acceso, seguridad o términos. **Bandeja** = lo demás, sin correo propio; si sigue sin leer, entra al resumen E39. **Correo** = no hay sesión a la que entrar (E00, E01, E40-E42) o es el resumen. Totales: Ambos 21 · Bandeja 16 · Correo 6.
| Id | Asunto | Lo dispara | Dice | Botón → | Lote | Canal | D/P |
|---|---|---|---|---|---|---|---|
| E00 | Restablece tu contraseña | pide recuperarla | enlace de un uso; caduca | P00 | L1 | Correo | existente |
| E01 | Te invitamos a vender en TCG HUNT | el dueño invita (único acto humano) | comisión pactada; enlace válido 14 días; términos | P01 | L1 | Correo | D :339 |
| E02 | Tu cuenta ya está lista | termina P02 | ya puedes publicar; mínimos por tipo; Cómo trabajamos | P03 | L1 | Bandeja | P |
| E03 | Actualizamos las condiciones: acéptalas para seguir vendiendo | versión nueva de términos | qué cambió; tus piezas quedan en pausa hasta aceptar | P04 | L1 | Ambos | D :349 |
| E04 | Se cambió la cuenta de pago de tu tienda (al correo anterior) | cambio de CLABE | cuenta terminada en NNNN; aplica en 72 h; si no fuiste tú, avísanos | P06 | L1 | Ambos | P* |
| E05 | Tu nueva cuenta de pago se activa en 72 horas | cambio de CLABE (al correo nuevo) | fecha de activación; tus pagos de esa quincena pasan al siguiente lote | P06 | L1 | Ambos | P* |
| E06 | Tu pieza está en espera: falta un dato | duda que no es de precio (cert repetido, fotos, NM) | motivo; corrígelo y se publica sola; a los 7 días se cierra | P13 | L2 | Bandeja | P |
| E07 | Tu pieza ya está publicada | pasa a en vivo | precio, neto, enlace; «Sale en ≤ N días» | P13 | L2 | Bandeja | P |
| E08 | No pudimos publicar tu pieza | rechazada o vencida la espera | motivo; puedes volver a subirla | P11 | L2 | Bandeja | P |
| E09 | Tus piezas volvieron a publicarse | modo evento termina (7 días) | se reanudó solo; ventas apartadas siguieron | P10 | L8 | Bandeja | P |
| E10 | Vendiste una pieza: confírmala en 12 horas | venta pagada | pieza y neto; sin confirmar se cancela y cuenta como falta | P21 | L5 | Ambos | D :340 |
| E11 | Te quedan 3 horas para confirmar tu venta | faltan 3 h | única señal; después se cancela | P21 | L5 | Ambos | P |
| E12 | Tu guía está lista: envía en 2 días hábiles | confirma | descarga la guía; foto del paquete con la guía pegada; plazo | P21 | L5 | Bandeja | P (era D :340,346; HECHOS:590: ya está en el panel al confirmar) |
| E13 | Te quedan 4 horas para enviar tu venta | faltan 4 h para el plazo de envío | descarga, empaca, sube foto | P21 | L5 | Ambos | P |
| E14 | Venta cancelada: no se confirmó a tiempo | 12 h sin confirmar | reembolso al cliente; falta de 1 punto; tus puntos | P23 | L5 | Ambos | D :339,340 |
| E15 | Venta cancelada: no se envió a tiempo | 2 días hábiles sin envío | reembolso; falta de 1 punto | P23 | L5 | Ambos | D :339,340 |
| E16 | Venta cancelada sin falta | paquetería retrasada, o cancelación nuestra | no suma falta; pieza vuelve a en vivo o se retira | P20 | L5 | Ambos | P |
| E17 | Entregamos tu venta: el pago queda liberable en 7 días | entrega por rastreo | ventana de reclamo; luego entra a la quincena | P21 | L5 | Bandeja | P (era D :340; HECHOS:590) |
| E18 | El cliente abrió un reclamo: responde en 72 horas | reclamo | motivo y fotos; sin respuesta se reembolsa y cuenta falta | P22 | L5 | Ambos | D :340,346 |
| E19 | Resolvimos el reclamo de tu venta | resolución | a favor (pago sigue) o reembolso y falta; pieza regresa con guía nueva, cuyo costo (MX$ X) se descuenta de tu siguiente pago | P22 | L5 | Ambos | D :346 |
| E20 | Contracargo en una venta: se descuenta de tu próximo pago | contracargo pagado ya al vendedor | monto, venta, ventas en pausa hasta saldar | P30 | L5-L6 | Ambos | P (INVENTARIO §7-6) |
| E21 | Registramos una falta en tu cuenta | falta **sin correo propio** (E14, E15, E19, E32, E38 ya la dicen: no se duplica) | causa, puntos, caduca a 180 días | P23 | L5 | Bandeja | P (era D :339; HECHOS:590: quita el doble correo) |
| E22 | Tus publicaciones nuevas están en pausa 14 días | llega a 3 puntos | por qué; qué se reanuda y cuándo | P23 | L5 | Ambos | D :339 |
| E23 | Retuvimos tus pagos 21 días | llega a 5 puntos | pausa de 30 días; fecha de liberación | P23 | L5 | Ambos | D :339 |
| E24 | Cerramos tu cuenta de vendedor | llega a 8 puntos | piezas retiradas; ventas abiertas se cumplen o cancelan; estado de cuenta sigue disponible | P23 | L5 | Ambos | D :339 |
| E25 | Tu pausa terminó | caduca pausa o falta | ya puedes publicar | P10 | L5 | Bandeja | P |
| E26 | Te pagamos tu quincena: MX$ X | marca pagado el lote | por venta: precio, comisión, costo de cobro, neto; referencia SPEI | P31 | L6 | Ambos | D :340,341 |
| E27 | Tu pago pasa al siguiente lote | CLABE en espera de 72 h al corte | por qué y cuándo | P30 | L6 | Bandeja | P* |
| E28 | La tienda te ofrece MX$ X por tu pieza | oferta manual | 72 h; opcional; contra lo que ganas vendiendo a tu precio; rechazar no tiene consecuencia | P40 | L7 | Ambos | D :340,341 |
| E29 | Tu pieza se vendió antes de tu respuesta | oferta cancelada por venta | se vendió a tu precio; sin falta | P40 | L7 | Bandeja | P |
| E30 | La tienda retiró su oferta | admin retira | sin efecto en tu cuenta | P40 | L7 | Bandeja | P |
| E31 | Aceptaste la oferta: envía tu pieza en 5 días hábiles | acepta | guía pagada por la tienda; plazo; pago por SPEI | P41 | L7 | Bandeja | P (era D :341; HECHOS:590: ya está en el panel al aceptar) |
| E32 | Oferta cancelada: no se envió a tiempo | 5 días hábiles | falta de 1 punto; pieza vuelve a en vivo | P41 | L7 | Ambos | D :340 |
| E33 | Te pagamos MX$ X por tu pieza | pago SPEI de la oferta | monto y referencia | P41 | L7 | Ambos | D :341 |
| E34 | Compra garantizada: te compramos tu pieza | lleva N días en vivo sin vender (60, a confirmar) | monto (tope 100 % del mercado), 72 h, opcional | P40 | L7 | Ambos | D :348 |
| E35 | Evento: reserva tu lugar en la próxima edición | el admin invita | pack de información; botón de interés | P52 | L8 | Bandeja | P (era D :343; HECHOS:590) |
| E36 | Tu vitrina está encendida | enciende | enlace, 11.5 % en todas tus ventas nuevas, sin teléfono ni enlaces | P60 | L9 | Bandeja | D :573 (canal P; texto P) |
| E37 | Tu vitrina se apagó | tú o por falta grave | tus ventas nuevas vuelven a tu comisión normal; las anteriores no cambian | P60 | L9 | Bandeja | P |
| E38 | Tu vitrina volvió al estilo neutro | 3 reportes distintos, o la tienda quitó tu foto (entonces solo cambia la foto) | motivo; queda como evidencia de falta; cómo corregirlo | P60 | L9 | Ambos | P |
| E39 | Tienes avisos nuevos en tu panel | cron diario 9:00 (México), una vez por vendedor y día, solo si hay avisos **sin leer de canal Bandeja**; sin humano; reintento de la cola | lista de asuntos (máx. 10, «y N más»), sin montos ni datos del cliente; nunca repite uno ya listado | P07 | L1 | Correo | P (absorbe «E07 en resumen diario») |
| E40 | Suspendimos tu cuenta de vendedor | botón Suspender | motivo; piezas ocultas, ventas sin enviar canceladas, lo que te toca se paga en su fecha (con montos) | sin botón | L1 | Correo | D (dueño 2026-12-28; texto P) |
| E41 | Dimos de baja tu cuenta de vendedor | botón Eliminar | motivo; definitivo; piezas retiradas; pagos pendientes y descuentos con su desglose | sin botón | L1 | Correo | D (dueño 2026-12-28; texto P) |
| E42 | Tu cuenta volvió a estar activa | botón Reactivar | tus piezas publicadas volvieron; lo cancelado no revive | P00 | L1 | Correo | P |

Sin correo ni aviso a propósito (P, contrato §2): oferta vencida (solo estado en P40), cambio de precio, interés en evento registrado. Corrige INVENTARIO §3 L7 («vencida»).

## 3. Apéndice: correos que cambian para otros por una pieza de vendedor (solo nombrarlos)
- **Cliente (agrupados por paquete; rótulo y texto neutro de cancelación según contrato §6d):** confirmación de pedido con sus paquetes, envío y fecha de cada uno; guía y rastreo por paquete (remitente TCG HUNT); paquete entregado; cancelación y reembolso por paquete o pieza (causas internas: sin confirmar, sin enviar o suspensión; al cliente no se le dice cuál); reclamo recibido y resuelto, con guía de regreso; aviso de lista de deseos al pasar a en vivo (sin vendedor).
- **Dueño:** sección de marketplace dentro de su resumen diario de las 8:00 (`marketDigestEnabled`; contrato §4); alertas de reclamo urgente y de lote de la quincena (recordatorio a 3 días); aviso de venta de tercero (ingreso = comisión, con desglose); oferta aceptada y recibida; contracargo de pieza de vendedor.

## 4. Preguntas al dueño sobre la bandeja (HECHOS:590)
En la lista única: `API_CONTRACT_MARKETPLACE_INVENTARIO.md` §7-10b/c. 10a decidida: solo avisos, sin chat (D, dueño 2026-12-28).

## 5. Pantallas del cliente: un envío por tienda (D, dueño 2026-12-28; detalle P; L4 compra, L5 pedido y reclamo)
Como Uber Eats: **una tarjeta por paquete** («Paquete 1 de N»), con su rótulo («TCG HUNT» o el nombre del mini sitio) y, si `otherLocation`, «Sale de otra ubicación» (contrato §6d), sus piezas, su envío, su fecha y su rastreo. A diferencia de Uber Eats, se paga todo junto. Siempre visible: «Tu pedido llega en N paquetes».

| Id | Pantalla | Muestra | Estados y acciones |
|---|---|---|---|
| C01 | Carrito | Tarjeta por paquete: piezas, subtotal, envío de ese paquete, «Sale en ≤ N días»; abajo suma de envíos y total; envío gratis solo en el que no es de otra ubicación (§7-17) | Quitar pieza (si era la única, se va la tarjeta y su envío); pieza ya no disponible |
| C02 | Checkout | Una dirección; las mismas tarjetas con envío y fecha; un cobro; nota «cada paquete se envía por separado»; sin bóveda, Lak ni transferencia (§7-15/16) | Cambió un precio o salió una pieza: se avisa antes de cobrar |
| C03 | Confirmación | Número de pedido y «N paquetes», cada uno con piezas, envío pagado y fecha límite de salida | Enlace a C04 |
| C04 | Pedido | Total pagado y una tarjeta por paquete con su estado propio | Preparando, enviado, entregado, cancelado y reembolsado (con monto); uno puede ir entregado y otro cancelado |
| C05 | Rastreo de un paquete | Paquetería, número, línea de tiempo y las piezas de ese paquete | Sin guía aún («aún no sale»); en camino; entregado; con problema |
| C06 | Abrir reclamo (con cuenta o desde el enlace de invitado) | La pieza, motivo, texto, fotos de la pieza (obligatorias salvo «no llegó») y del empaque (opcionales), «no fotografíes tus datos» | Ventana de 7 días tras entrega y cuántos quedan; ventana cerrada; subida fallida (reintentar sin perder lo escrito) |
| C07 | Estado del reclamo | Recibido, en revisión, resuelto; sus fotos; guía de regreso y plazo; reembolso y monto | Sin mensajes ni fotos del vendedor; momento del reembolso según §7-31 |
