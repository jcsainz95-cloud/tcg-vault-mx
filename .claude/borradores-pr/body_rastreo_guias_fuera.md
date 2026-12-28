<!-- claude-projects-attribution: {"github_login":"jcsainz95-cloud"} -->
_Requested by **JC** · [project thread](https://claude.ai/code/project/chan_01VqXeNijUGrpMGtGZvBrsUD?thread=cmsg_01VqXeNijUGrpMGtGZvBrsUDRxD14d7FscWG7QBP4xCRcA)_

## De dónde sale esto

De tu pedido del 27 de diciembre: «No marcamos como entregado, solo skydropx debería de decirnos solo» y «aunque las hagamos fuera debería de trackearlas».

Hasta hoy la tienda solo seguía sola las guías **compradas dentro de «Capturar guía»**. Las que se hacían fuera y se escribían a mano no se consultaban nunca, y por eso había que marcarlas a mano.

## Lo que te toca a ti

1. **Publicar esta PR** cuando quieras. No hay que encender nada: el seguimiento empieza solo.
2. **Con la primera guía hecha fuera que captures después de publicar**, abre su tarjeta en «Envíos» unos minutos después y dime qué dice. Esto no se pudo probar contra Skydropx de verdad (no había una guía real a la mano); se probó contra una copia local hecha con su documentación.
3. **No enciendas todavía** el interruptor nuevo «Registrar en Skydropx las guías hechas fuera» (Ajustes › Envíos). Nace apagado; ver la pregunta 1.

## Qué entra

- **Las guías escritas a mano se siguen solas.** Si la paquetería se reconoce, la tienda le pregunta a Skydropx por paquetería y número, y el envío pasa solo a «enviado» y a «entregado», con los mismos correos al cliente que una guía comprada en el panel.
- **Paqueterías que se reconocen:** FedEx, DHL, Estafeta, UPS, Paquetexpress, 99 Minutos, AM PM, J&T, Sendex, y cualquiera con la que ya hayas comprado una guía en el panel. Se aceptan las formas comunes de escribirlas.
- **Las guías a mano que hoy ya están en «guía» o «enviado» entran solas** en la primera revisión después de publicar.
- **La tarjeta del envío dice qué está pasando**, por ejemplo: «Seguimiento automático activo. El envío se actualiza solo con lo que reporte la paquetería.» y debajo «Último movimiento: …».
- **Si no se puede seguir, lo dice al guardar la guía:** «No podemos seguir esta guía: no reconocemos la paquetería «…». Revisa el nombre; si es correcto, actualiza el envío a mano con sus botones.»
- **Protección contra un número mal escrito:** si el mismo número de guía está en dos envíos, ninguno se mueve ni avisa al cliente, y la tarjeta dice en cuál otro envío está. Tampoco se aceptan movimientos de la paquetería demasiado antiguos para ese envío.
- **Paquetería y número de guía tienen tope de largo** al capturarlos (60 y 64 caracteres).

## Qué no cambia

- **«En sucursal» sigue sin contar como entregado** (tu decisión del 29 de septiembre): manda su correo aparte y el envío queda en «enviado».
- Las guías compradas dentro del panel, las guías de entrada de compras a clientes, «Entregado en persona» y los pedidos que se recogen.
- Los botones «Marcar enviado» y «Marcar entregado» siguen ahí para todo lo que no se pueda seguir.
- No se compra ni se cancela ninguna guía, y no se toca ningún cobro.

## Base de datos

Una migración nueva (`20270119000000_external_guide_tracking`): agrega cinco columnas vacías al envío y afloja dos reglas internas para permitir el correo «Entregado» en una guía a mano con paquetería reconocida. No borra ni cambia ningún dato existente. Las revisiones comprobaron que la versión anterior de la tienda sigue funcionando sobre la base ya migrada.

## Dinero

Nada cuesta por publicar: seguir una guía es solo consultar. Lo único que podría costar es el interruptor «Registrar en Skydropx las guías hechas fuera», que da de alta la guía en tu cuenta de Skydropx; no sabemos si Skydropx lo cobra y por eso nace apagado.

## Cómo se revierte

Revirtiendo esta fusión en GitHub. La base de datos puede quedarse como está. Los envíos que ya pasaron a «entregado» se quedan así.

## Qué revisar en la tienda

1. En «Envíos», una guía a mano con paquetería conocida debe decir «Seguimiento automático: esperando el primer movimiento de la paquetería.» o «Seguimiento automático activo…».
2. En «Capturar guía», escribe una paquetería inventada: al guardar debe salir el aviso de que no se puede seguir.
3. Cuando una de esas guías se entregue, el pedido debe verse «Entregado» sin que nadie lo marque (cada guía se consulta como mucho una vez por hora).

## Preguntas (si solo publicas, rige el valor por defecto)

1. ¿Permites que la tienda dé de alta en tu cuenta de Skydropx las guías hechas fuera que no se puedan seguir de otra forma? Puede tener costo. **Por defecto: no (apagado).**
2. Guías que en realidad se entregaron hace más de una semana: ¿quieres que el cliente reciba ahora el correo «Entregado»? **Por defecto: no**; se marcan entregadas sin correo. Las de una semana o menos sí avisan.
3. Dos pedidos del mismo cliente y la misma dirección en una sola caja, capturados con menos de 24 horas de diferencia: se siguen los dos con el mismo número. **Por defecto: sí.**

## Límites conocidos

- **No probado contra Skydropx real.** Los nombres de paquetería, las fechas y las respuestas salen de su documentación pública. Si Skydropx no encuentra por número una guía hecha fuera de tu cuenta, la tarjeta dirá «Skydropx no encuentra esta guía todavía…» y esa guía seguirá marcándose a mano hasta decidir la pregunta 1.
- **No se pudo comprobar que Skydropx esté conectado en tu tienda en vivo.** Si en Ajustes está desconectado, no se sigue ninguna guía y la tarjeta lo dice.
- Se siguen marcando a mano: paquetería que no se reconoce o que Skydropx no maneja (por ejemplo Redpack, sin confirmar), número repetido en dos envíos, y guías con 60 días sin entrega.
- Si tu cuenta de Skydropx tiene más de 60 envíos recientes, una guía antigua hecha en su página puede no encontrarse.
- Hallazgos bajos que quedan anotados para después: RGF-Q5, Q7, Q8, Q9, Q10, RGF-S6 y RGF-T3 (detalle en `docs/STATUS.md`). El más visible: el aviso de número repetido dice «ni avisamos al cliente», pero el correo «Tu guía de envío» de cuando se capturó ya había salido.

## Revisiones

- Calidad (`qa`): aprobado con observaciones, en dos rondas; nada condiciona publicar. 57 casos en navegador contra la tienda completa en local.
- Seguridad y calidad de código (`seguridad-lead`): aprobado con observaciones, en dos rondas; 0 hallazgos críticos, altos o medios abiertos. Los dos medios de la primera ronda (nombre de paquetería muy largo y número de guía repetido) se arreglaron y se volvieron a medir.
- Comprobaciones automáticas del código final (`af7fcef7`): 51 de 51 en verde.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxcwH3Yn1xePiBQcUY
