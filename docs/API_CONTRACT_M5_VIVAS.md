# §M5-VIVAS — Compras a clientes enseña todas las solicitudes vivas

Urgencia de dinero: hoy las pestañas operativas filtran solo la página 1 (20, de todos los estados); una solicitud aprobada y sin pagar puede no verse. **Solo pantalla: sin cambio de servidor, contrato de API ni esquema.** Va antes que §BITACORA.

## 1. Reglas
1. Por pagar, Por ofertar, Con el vendedor y Verificando salen de **todas** las solicitudes vivas: `GET /admin/buylist?live=true&page=N&pageSize=100`, desde `page=1`, en orden, hasta reunir `total`. Sin tope de páginas.
2. Igual con el filtro de cliente (`userId`) y con el de alerta de guía (`inboundLabelAlert`): `live=true` y todas las páginas.
3. **Contadores y buscador** usan ese conjunto completo; el buscador sigue en pantalla (id, vendedor: id, nombre, correo). Orden: el del servidor.
4. **Nunca una lista parcial presentada como completa.** Si falla una página, estado de error con los reintentos de la consulta; sin pestañas ni contadores a medias.
5. **Cambios durante la carga:** se quitan repetidos por `id`. Si `total` cambia entre páginas o los únicos no lo igualan, se relee todo una vez, solo. Si persiste, se muestra lo leído con el aviso `La lista cambió mientras se cargaba. Actualiza la página.` / `The list changed while loading. Refresh the page.`
6. Tras una acción se recarga todo el conjunto. Una solicitud que pasa a estado final sale de él: el cierre se confirma con la respuesta del servidor (`requestClosed`) o porque ya no está en una lista recargada completa.
7. «Cerradas» (`live=false`, paginada) y «Piezas rechazadas» no cambian.
8. **Detalle bajo demanda (MV-S2):** pintar «Con el vendedor» no pide `GET /admin/buylist/:id`. Toda `aceptada` con `labelAlert`, o sin guía, compra en curso ni envío declarado, lleva `Opciones de guía` / `Label options`, que lo pide. Una sola ficha abierta a la vez; al cerrarla no se guarda (`gcTime: 0`). Del detalle solo se usan `inboundLabelOptions` y `labelAlert.canRelease`; lo demás sale de la fila de la lista.

## 2. Criterios de aceptación
- **MV-1** Con 25 solicitudes, la más antigua en `aprobada` aparece en «Por pagar».
- **MV-2** El buscador la encuentra por su id completo, y por nombre del vendedor.
- **MV-3** Con 230 vivas se piden 3 páginas y están las 230.
- **MV-4** La suma de los cuatro contadores es el `total` de `live=true`.
- **MV-5** Cerradas más nuevas que una viva no la desplazan.
- **MV-6** Si falla la página 2, hay error y no se pintan contadores.
- **MV-7** Un alta o cierre entre páginas no deja duplicados ni omisiones sin aviso.
- **MV-8** Con filtro de cliente o de alerta, también salen las que pasan de la fila 100.
- **MV-9** «Cerradas» pide y muestra lo mismo que hoy.
- **MV-10** Con 130 `aceptada`: abrir la pestaña pide 0 detalles; abrir una ficha, 1; abrir otra, 1 más y cierra la anterior; cada acción, como mucho 1.
- **MV-11** Con ficha abierta, si la lista recargada trae otra guía o estado, se pinta lo de la lista, no lo del detalle.

## 3. Tareas
- **frontend:** lectura paginada completa (con `live=true` también en los mocks), reglas 1-6 y 8, MV-1 a MV-11 con pruebas, y las dos de MV-S4 (regla 6).
- **backend / devops:** nada.
- **qa + seguridad-lead:** obligatorios (zona `buylist`); MV-1, MV-2 y MV-4 contra el servidor real con datos sembrados.

## 4. Fuera
Buscador o contadores en servidor; rediseño de pestañas; aviso de pagos atrasados.
Deuda, caduca 2027-01-31: MV-S1 y MV-S3 (`backend`, lote aparte `buylist`: orden estable y altas/bajas entre páginas); MV-S5 (`frontend`: `signal`).
