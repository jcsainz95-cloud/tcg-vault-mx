/**
 * «Escenario de foto» de la tienda (sellado y accesorios, DESIGN_SYSTEM §4 «Foto de producto»): cuadro de papel
 * hundido SIN marco y la foto con margen fijo y `mix-blend-multiply`. El blanco de la foto de proveedor se vuelve
 * papel (el producto queda «impreso» en la página) y una foto oscura de ambiente queda como lámina montada en
 * paspartú. No detecta nada ni procesa la imagen: el mismo tratamiento sirve para las dos.
 * `isolate` fija el fondo contra el que mezcla la foto.
 */
export const STAGE_CLASS = 'relative isolate aspect-square overflow-hidden bg-surface-2';

/** `object-scale-down`: como `contain`, pero nunca agranda una foto chica. */
export const STAGE_IMG_CLASS = 'absolute left-[7%] top-[7%] h-[86%] w-[86%] object-scale-down mix-blend-multiply';
