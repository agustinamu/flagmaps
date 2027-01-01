// País que se quería tocar. Con el dedo el error es de varios píxeles y en un móvil la
// mayoría de los países mide menos de 10: se admite un toque cercano, no solo exacto.
import type { CountryEl, LoadedMap } from './geo';
import { countryClusters, mainCluster } from './flags';

// Radio de la yema alrededor del punto tocado en el mar.
const REACH_PX = 10;
// Diminuto: a esta escala no se acierta a propósito.
const TINY_PX = 12;
// Sobre otro país, un diminuto solo se lleva el toque si cae muy cerca y el tocado es
// grande (Lesoto en Sudáfrica sí; San Marino en una Italia de 14 px no).
const TINY_OVER_LAND_PX = 6;
const BIG_PX = 40;

function countryAt(map: LoadedMap, x: number, y: number): CountryEl | undefined {
  const g = document.elementFromPoint(x, y)?.closest('.country');
  return g && map.svg.contains(g) ? map.countries.get(g.id) : undefined;
}

/** (x, y): punto del pointerdown. No sirven ni el target ni el click: Chrome los desvía
 *  hacia el elemento pulsable que le parece (tocando Malta salía Grecia). */
export function countryNear(map: LoadedMap, x: number, y: number): CountryEl | undefined {
  const hit = countryAt(map, x, y);
  const ctm = map.svg.getScreenCTM();
  if (!ctm) return hit;
  const box = (c: CountryEl) => mainCluster(countryClusters(map.svg, c))?.box;

  if (hit) {
    const b = box(hit);
    if (!b || Math.min(b.w, b.h) * ctm.a < BIG_PX) return hit;
  }

  let tiny: CountryEl | undefined;
  let best = hit ? TINY_OVER_LAND_PX : REACH_PX;
  for (const c of map.countries.values()) {
    const b = box(c);
    if (!b || Math.max(b.w, b.h) * ctm.a >= TINY_PX) continue;
    const at = new DOMPoint(b.x + b.w / 2, b.y + b.h / 2).matrixTransform(ctm);
    const d = Math.hypot(at.x - x, at.y - y);
    if (d <= best) {
      best = d;
      tiny = c;
    }
  }
  if (tiny || hit) return tiny ?? hit;

  // Mar: la costa más cercana, tanteando en círculos cada vez mayores.
  for (let r = 2; r <= REACH_PX; r += 2) {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const c = countryAt(map, x + r * Math.cos(a), y + r * Math.sin(a));
      if (c) return c;
    }
  }
  return undefined;
}
