<!-- BORRADOR (27-dic). No abrir la PR sin sustituir cada «AL ABRIR» por lo medido. Estado al escribirlo: servidor construido y subido (`claude/proveedores-ancla`, código `2eb3caf2`; ratificación del diseño `f5af47d4`); corre un ajuste chico del servidor; FALTAN la pantalla, el censo y las dos compuertas. Lo que dice «Qué entra» sale del diseño (`docs/API_CONTRACT_PROVEEDORES_ANCLA.md`, 80 líneas, leído entero) y del código del servidor, que leí entero; los textos entre «» son los de la tabla del diseño y hay que releerlos en el archivo de textos cuando la pantalla esté hecha. Título previsto: «Proveedores: con "Precios con evidencia" en "Activa", el tope es el precio comprobado». -->

## De dónde sale esto

No es un pedido tuyo. Al revisar los precios con evidencia, seguridad encontró que «Proveedores» (la compra a tiendas aliadas) seguía calculando y topando contra el precio de mercado sin comprobar, aunque «Precios con evidencia» estuviera en «Activa». Es una de las condiciones que te anoté para poder pasar «Precios con evidencia» a «Activa». Lo que ya decidiste rige aquí: «No, no voy a pagar más de mercado» y «Tope de oferta = 100 % de mercado».

## El problema

Con «Precios con evidencia» en «Activa», una carta cuyo precio de mercado está inflado tiene un **precio comprobado** más bajo. La compra a tus clientes ya usa ese precio; «Proveedores» no. Medido por el constructor con datos de prueba, antes del arreglo: una carta con mercado de MX$741.60 y precio comprobado de MX$148.32 salía en «Proveedores» a MX$519.00 por pieza (70 % del mercado) en vez de MX$103.00 (70 % del precio comprobado).

## Lo que te toca a ti

1. Publicar con tu botón.
2. Si quieres cambiar alguna de las cuatro respuestas del final, dímelo; si no contestas, rige lo que está entre paréntesis.
3. Hoy tienes «Precios con evidencia» apagada: **mientras siga en «Apagada» o «Vigilando», «Proveedores» se comporta igual que hoy.** Esto se nota el día que la pases a «Activa».

## Qué entra

Solo con «Precios con evidencia» en «Activa»:

- **Si el precio comprobado de una carta es menor que el mercado del día, ese es el número que manda:** el porcentaje se calcula sobre él y nadie puede pasar de él, tampoco tú escribiendo un precio fijo. Si el comprobado no es menor, manda el mercado, como hoy. Este cambio solo puede bajar lo que pagas; nunca lo sube.
- **Carta sin precio comprobado:** lo automático espera (las sugeridas quedan en pausa con «Sin precio comprobado; se revisa solo mañana» y se levantan solas cuando aparece el precio). Tú sí puedes publicar esa carta a mano con un precio fijo en pesos, hasta el mercado del día (pregunta 2).
- **Si la evidencia no se puede leer** (o falta el tipo de cambio), se trata como «sin precio comprobado»: nada automático sale y se registra la falla.
- **Al aceptar una oferta** se revisan las dos cifras, la que ofreció la tienda y la que resulta hoy: si alguna pasa del tope, no se acepta y no se guarda nada.
- **Lo que ya estaba en curso cuando el número cambia:**
  - Solicitudes por porcentaje: se recalculan solas cada vez que se leen.
  - Solicitudes con precio fijo por encima del nuevo tope: siguen abiertas pero ocultas a las tiendas, con aviso en rojo, y vencen solas a los 14 días.
  - Ofertas ya hechas por encima del tope: «Aceptar» queda apagado; vencen solas a las 72 horas y la tienda puede volver a ofertar (pregunta 4).
  - Compras ya acordadas y sin pagar: se paga lo acordado. Tú ves el aviso «Hoy el tope de esta carta sería (el tope) por pieza. Se paga lo acordado.» (pregunta 3).
- **Sugeridas:** si el acabado más barato de una carta está en pausa, la sugerencia no salta a otro acabado que cueste más; espera.
- **La pantalla dice «precio comprobado» cuando lo es** y ya no le llama «mercado». AL ABRIR: los textos tal como quedaron, releídos en el archivo de textos.
- **El portal de las tiendas aliadas no cambia** ni recibe ningún dato nuevo: siguen viendo solo pesos por pieza.

## Qué no cambia

Con «Apagada» y «Vigilando», nada. El portal de la tienda aliada, la compra a clientes, los porcentajes, los plazos, el cupo abierto, el interruptor de publicación sola y el mayoreo quedan igual. «Precios con evidencia» no se toca.

## Base de datos

Sin cambios de estructura ni migración: la carpeta de la base de datos de la rama no tiene diferencias (medido el 27 de diciembre). AL ABRIR: volver a medirlo contra lo publicado ese día.

## Dinero

- Todo en centavos enteros. El cambio solo baja lo que se paga a una tienda aliada; no abre ningún camino para pagar más.
- Una solicitud por porcentaje en pausa sigue ocupando cupo abierto al tope (nunca cuenta cero).
- AL ABRIR: lo que atacó seguridad y con qué resultado (dicho por él).

## Cómo se revierte

Revirtiendo esta publicación. No hay datos que deshacer: las sugeridas marcadas «sin precio comprobado» las reescribe la corrida diaria siguiente.

## Qué revisar en la tienda después de publicar

Con «Precios con evidencia» en «Apagada» (como la tienes), abre «Proveedores»: todo debe verse como hoy. AL ABRIR: el camino que haya recorrido calidad en navegador.

## Límites conocidos

- **Tu tienda real no la pudimos ver:** no sabemos cuántas solicitudes, ofertas o compras abiertas tienes ni cuántas cartas quedarían «sin precio comprobado» el día que actives.
- **Carta sin precio de mercado:** el precio fijo que escribas no tiene tope, igual que antes de este cambio, aunque exista un precio comprobado. Lo automático no publica esas cartas.
- **Sellado y gradeadas:** no aplica; «Proveedores» solo maneja cartas sueltas.
- **Contraofertas:** siguen apagadas.
- AL ABRIR: las observaciones de calidad y de seguridad.

## Preguntas para ti (no frenan; rige lo que está entre paréntesis)

1. Si el precio comprobado es menor que el de mercado, ¿ese es tu tope con las tiendas, también cuando escribes el precio a mano? (Sí)
2. Sin precio comprobado, ¿puedes poner tú un precio fijo hasta el mercado de hoy? (Sí; lo automático espera. Riesgo: ese mercado no está respaldado)
3. Lo que ya aceptaste a una tienda, ¿se paga como se acordó? (Sí, con aviso)
4. Una oferta anterior por encima del nuevo tope, ¿se deja vencer en vez de aceptarla más barata sin avisar a la tienda? (Sí)

## Orden

Es el turno 11 (AL ABRIR: los números de las anteriores). Es una de las condiciones para pasar «Precios con evidencia» a «Activa»; con esta sola todavía no se cumplen todas.

## Revisiones

- **Calidad (qa):** AL ABRIR.
- **Seguridad y calidad de código (seguridad-lead):** AL ABRIR.
- **Revisiones automáticas:** AL ABRIR: las de la cabeza de la PR.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R
