// Navegación por teclado entre países: orden alfabético (parada inicial,
// Inicio y Fin) y vecino más cercano en la dirección de una flecha.
import type { CountryEl, LoadedMap } from './geo';
import { countryClusters, mainCluster } from './flags';

const collator = new Intl.Collator('es');
const orderCache = new WeakMap<LoadedMap, CountryEl[]>();

/** Países del mapa por nombre, en orden alfabético español. */
export function alphabetical(map: LoadedMap): CountryEl[] {
  let order = orderCache.get(map);
  if (!order) {
    order = [...map.countries.values()].sort((a, b) => collator.compare(a.name, b.name));
    orderCache.set(map, order);
  }
  return order;
}

/** Centro del clúster principal (Francia → el hexágono), en unidades del mapa. */
export function countryCenter(map: LoadedMap, c: CountryEl): { x: number; y: number } | undefined {
  const main = mainCluster(countryClusters(map.svg, c));
  return main && { x: main.box.x + main.box.w / 2, y: main.box.y + main.box.h / 2 };
}

const DIRECTIONS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
// Solo cuentan los países dentro de un cono de ~63° a cada lado de la flecha
// (desvío lateral ≤ 2 × avance), y el desvío penaliza el doble que el avance:
// «abajo» desde España es Argelia, no Marruecos (más cerca, pero más ladeado).
// Comprobado en el mapamundi: los 236 países son alcanzables solo con flechas.
const CONE = 2;
const SIDE_COST = 2;

/** País más cercano a `from` en la dirección de la flecha `key`. */
export function neighbour(map: LoadedMap, from: CountryEl, key: string): CountryEl | undefined {
  const dir = DIRECTIONS[key];
  const origin = countryCenter(map, from);
  if (!dir || !origin) return undefined;
  let best: CountryEl | undefined;
  let bestCost = Infinity;
  for (const c of map.countries.values()) {
    if (c === from) continue;
    const p = countryCenter(map, c);
    if (!p) continue;
    const dx = p.x - origin.x;
    const dy = p.y - origin.y;
    const along = dx * dir[0] + dy * dir[1];
    const side = Math.abs(dx * dir[1] - dy * dir[0]);
    if (along <= 0 || side > along * CONE) continue;
    const cost = along + side * SIDE_COST;
    if (cost < bestCost) {
      bestCost = cost;
      best = c;
    }
  }
  return best;
}
