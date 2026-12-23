'use strict';
/**
 * E2E-MED-LOAD · lo único de una URL que entra al registro: la ruta, sin query ni fragmento, con los
 * segmentos que puedan ser una credencial recortados (EML-S1). Los nombres de `/_next/static/` son del
 * build y son la evidencia: ahí solo se recorta lo que tiene forma conocida de secreto.
 * ⚠️ Un secreto corto y sin forma reconocible puesto en la ruta NO se distingue de un nombre.
 */
const FORMA = /eyJ|(sk|rk|pk)[-_]|whsec_|gh[pousr]_|github_pat_|AKIA|tcghr_|[@:=]/;

module.exports = function limpiaRuta(url) {
  const ruta = String(url).split(/[?#]/)[0];
  const estatico = ruta.startsWith('/_next/static/');
  return ruta
    .split('/')
    .map((seg) => {
      let s = seg;
      try {
        s = decodeURIComponent(seg);
      } catch {
        return `<recortado:${seg.length}>`;
      }
      const largo = !estatico && (s.length > 40 || (s.length >= 16 && /\d/.test(s) && /[A-Za-z]/.test(s)));
      return largo || FORMA.test(s) ? `<recortado:${seg.length}>` : seg;
    })
    .join('/');
};
