# Encargo: compuertas del lote URGENTE «Fechas 2027 en la página del Card Show» — página pública y vista previa del enlace

Eres un agente nuevo. Mides y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (28 reglas). Tu rol (`qa` o `seguridad-lead`), tu carpeta, tus puertos y la cabeza exacta te los da el mensaje de lanzamiento. Sois dos a la vez (una `qa` y una `seguridad-lead`): lee el alcance de la otra para no repetir su trabajo.

## Qué se revisa y por qué corre prisa
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/cs-fechas`, rama `claude/cardshow-fechas-2027`, contra lo publicado `704fc4ef227f998c80302bcae8023f1459eb6269`. Lote chico: solo `frontend/` (contenido de la página, etiquetas de compartir, imágenes y pruebas) y una entrada de `docs/DECISIONES.md`. Sin `backend/`, sin base de datos, sin contrato, sin dinero.
- El dueño (no es programador) anuncia el Card Show en redes el lunes 28-dic a las 8:30 AM de CDMX y miles de personas van a abrir y compartir esa liga. Su pedido, literal (`/home/user/tcg-vault-mx/HECHOS.md` fila 694): «1. En la página, cambiar «Fechas: por anunciar» por las tres fechas de 2027: 17 y 18 de abril, 21 y 22 de agosto, 27 y 28 de noviembre. 2. En la vista previa que sale al compartir el enlace, quitar «5 y 6 de diciembre de 2026» y «Entrada libre», y poner las tres fechas de 2027. En 2027 habrá boletos. No anunciar todavía precios ni venta de boletos.»
- Lo que manda: `docs/DECISIONES.md`, ÚLTIMA sección «§CARDSHOW-FECHAS-2027» (textos literales, regla de caducidad, nombres de las imágenes, palabras vetadas, lo que queda FUERA del lote y los criterios CSF-1 a CSF-6). Lo que la decisión deja fuera (el archivo de calendario viejo, los correos del formulario viejo, los textos viejos de `content/card-show.ts`) no es una falta del lote: si sigue a la vista desde la página nueva, dilo en una línea.
- La tienda real responde hoy en su API pública: `stage: "before"`, `event: null`, `brand.jakomi: false`, `sections: []`, `notifyOpen: true`. Tu pila no apunta a la tienda real: sirve esa respuesta desde un sustituto local en tus puertos (datos de contacto inventados).
- Lo que dijo el constructor está en su sección de `docs/STATUS.md`: no es medida tuya.

## Lo que nadie puede medir aquí (dilo como NO MEDIDO)
Cómo guardan WhatsApp, Facebook, Instagram o X la vista previa de un enlace ya compartido, y la tienda publicada.

## `qa`
1. Con la tienda COMPILADA y tu sustituto, a 390×844 y 1280×800: la página antes de anunciar sin Jakomi (como hoy) y con Jakomi; la etapa posterior a un evento; y un evento anunciado sin imagen propia. En cada una: lo que se ve y el `<head>` completo (título, descripción, `og:*`, `twitter:*`). Y la página de hoy abierta como `/card-show?v=2027` (al dueño se le va a sugerir compartir esa liga para que las aplicaciones pidan la vista previa de nuevo): que se vea igual, con las mismas etiquetas y la misma dirección canónica.
2. Cada texto contra la decisión, letra por letra. Los tres renglones enteros y sin desplazamiento horizontal a 390. ¿Quien llega desde el anuncio ve las fechas sin desplazarse?
3. Caducidad (CSF-5): los cuatro instantes que nombra la decisión, y el borde exacto de medianoche de Ciudad de México con el servidor en UTC. Di cómo moviste el reloj.
4. Las cuatro imágenes servidas por la tienda compilada: 200, `image/png`, 1200×630. MÍRALAS: que digan solo lo permitido, que se lean en miniatura (como se ven en un chat) y que sean de la misma familia.
5. Palabras vetadas y contradicciones: ¿queda algún texto a la vista que choque con «ya hay fechas» (por ejemplo «se anuncia pronto» o el mensaje al dejar el correo)? Júzgalo como lo leería un cliente.
6. Regresión: vitest de `card-show`, `tsc`, lint, la suite Playwright `frontend/e2e/card-show.spec.ts`; que las otras etapas (venta abierta, en vivo) y la vista previa del resto de la tienda no cambiaron.
7. Rojo demostrado con 2 o 3 mutaciones en tu copia.

## `seguridad-lead`
1. El diff entero contra lo publicado: que solo trae lo del lote (ninguna dependencia, ruta ni llamada nueva). Las imágenes: que sean PNG de verdad, su peso, y que no lleven dentro datos de personas ni de la máquina (autor, rutas, programa). Si quedó un guion generador: qué ejecuta.
2. Que las fechas se calculan EN CADA PETICIÓN y no al compilar: si la página o sus etiquetas quedaran prerenderizadas, una fecha pasada no se quitaría nunca. Mídelo contra la tienda compilada, y mira las cabeceras de caché de la página y de las imágenes.
3. Las direcciones de las imágenes en las etiquetas: absolutas y del dominio de la tienda (nunca `localhost` ni un dominio de prueba). Zona horaria con el servidor en UTC. Canónica, `robots` y mapa del sitio sin cambios. Política de contenido (CSP) sin huecos nuevos.
4. Qué entra en las etiquetas desde la API (nombre del evento, marca): ¿algo llega sin escapar?
5. Veredicto de calidad: una sola lista de fechas (que texto, etiquetas e imágenes no puedan decir cosas distintas), reloj inyectable, calidad de las pruebas (¿se pondrían rojas si alguien deja una fecha vieja?).

## Tablero e informe
- Hallazgos con id propio: `CSF-Q-n` (calidad) y `CSF-S-n` (seguridad); cada uno con severidad, rol dueño, `fichero:línea` y si es DEL LOTE o ANTERIOR.
- Tu sección de `docs/STATUS.md`: máximo 4 renglones para este lote. El tablero mide 150 de 150: sustituye, no añadas; CONSERVA, compactos, los abiertos que ya traía (regla 21). Antes de editar: `git status` limpio y relee la sección. Commit propio `[skip ci]` solo de esa ruta.
- Capturas en la carpeta que te dé el lanzamiento: no se borra.
- Informe (≤ 12 líneas): veredicto (APROBADO / CON OBSERVACIONES / RECHAZADO) y qué CONDICIONA publicar; cada punto con su k/N; hallazgos; NO MEDIDO; limpieza con `ps` y `lsof` resumidos. Si vas a RECHAZAR, dilo en cuanto lo sepas.
