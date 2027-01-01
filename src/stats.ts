// Estadísticas por país (población, superficie, densidad) generadas por
// scripts/build-stats.mjs: Banco Mundial con respaldo Natural Earth.
export interface CountryStats {
  pop: number;
  popYear: number | null; // null = respaldo Natural Earth, no Banco Mundial
  area: number;
  areaYear: number | null;
}

export interface StatsFile {
  meta: { sources: string; updated: string };
  countries: Record<string, CountryStats>;
}

export type Metric = 'area' | 'pop' | 'density';

export const METRICS: Record<Metric, { name: string; unit: string; value: (s: CountryStats) => number }> = {
  area: { name: 'Superficie', unit: 'km²', value: (s) => s.area },
  pop: { name: 'Población', unit: 'hab.', value: (s) => s.pop },
  density: { name: 'Densidad', unit: 'hab/km²', value: (s) => (s.area > 0 ? s.pop / s.area : 0) },
};

export function isMetric(v: string): v is Metric {
  return Object.hasOwn(METRICS, v);
}

let cached: Promise<StatsFile> | undefined;

export function loadStats(): Promise<StatsFile> {
  cached ??= fetch('data/stats.json')
    .then((r) => {
      if (!r.ok) throw new Error('No se pudo cargar data/stats.json (ejecuta npm run build:stats)');
      return r.json() as Promise<StatsFile>;
    })
    .catch((err: unknown) => {
      cached = undefined; // no cachear el fallo: el siguiente intento vuelve a pedirlos
      throw err;
    });
  return cached;
}

const whole = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
// useGrouping explícito: sin él, «1463,9 M» (el español compacto no separa los miles de cuatro cifras).
const compact = new Intl.NumberFormat('es-ES', {
  notation: 'compact',
  maximumFractionDigits: 1,
  useGrouping: true,
});

// Groenlandia tiene 0,03 hab/km²: redondeado a «0» parecería deshabitada.
const tooSmall = (v: number): string | undefined => (v > 0 && v < 0.05 ? '<0,1' : undefined);

export function formatValue(metric: Metric, v: number): string {
  const num =
    tooSmall(v) ?? (metric === 'density' && v < 100 ? decimal.format(v) : whole.format(v));
  return `${num} ${METRICS[metric].unit}`;
}

export function formatCompact(metric: Metric, v: number): string {
  return `${tooSmall(v) ?? compact.format(v)} ${METRICS[metric].unit}`;
}

/** Fuente de los datos de estos países, con el año del dato (no el de su descarga). */
export function sourceLabel(metric: Metric, rows: CountryStats[]): string {
  const years = rows
    .flatMap((s) =>
      metric === 'area' ? [s.areaYear] : metric === 'pop' ? [s.popYear] : [s.areaYear, s.popYear],
    )
    .filter((y) => y !== null);
  const min = Math.min(...years);
  const max = Math.max(...years);
  const parts = years.length ? [`Banco Mundial ${min === max ? min : `${min}–${max}`}`] : [];
  if (rows.some((s) => !s.popYear || !s.areaYear)) parts.push('Natural Earth donde falta');
  return `fuente: ${parts.join(' · ')}`;
}

/** Año del dato para la métrica ("2025") o su origen si no es del BM. */
export function yearLabel(metric: Metric, s: CountryStats): string {
  const year = metric === 'area' ? s.areaYear : s.popYear;
  return year ? String(year) : 'est. Natural Earth';
}
