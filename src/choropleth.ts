// Coloreado del mapa por magnitud (choropleth) con leyenda. Rampa secuencial
// de oliva a amarillo sol (rampa canónica del portal, OKLCH L 0.37→0.88, pasos
// de luminosidad casi iguales) en 7 clases por cuantiles:
// población, superficie y densidad son distribuciones tan sesgadas que una
// escala lineal (o incluso log continua) deja casi todos los países en el
// mismo color; los cuantiles reparten los países por igual entre clases.
// El color se aplica al <g> del país; en modo datos el CSS fuerza a las piezas
// a heredarlo, de modo que los rellenos de bandera quedan intactos debajo.
import type { LoadedMap } from './geo';
import { METRICS, formatCompact, sourceLabel, type Metric, type StatsFile } from './stats';

const RAMP = ['#3b4234', '#565a3c', '#737244', '#918a4c', '#b0a255', '#d1bb62', '#f2d675'];

export interface Choropleth {
  /** Valor de la métrica por iso (solo países presentes en el mapa con datos). */
  values: Map<string, number>;
}

export function paintChoropleth(map: LoadedMap, stats: StatsFile, metric: Metric): Choropleth {
  const metricOf = METRICS[metric].value;
  const values = new Map<string, number>();
  for (const iso of map.countries.keys()) {
    const s = stats.countries[iso];
    if (s) values.set(iso, metricOf(s));
  }

  const sorted = [...values.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const classOf = (v: number): number => {
    let lo = 0;
    let hi = sorted.length; // primer índice con sorted[i] > v
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] <= v) lo = mid + 1;
      else hi = mid;
    }
    return Math.min(RAMP.length - 1, Math.floor(((lo - 1) / sorted.length) * RAMP.length));
  };

  for (const c of map.countries.values()) {
    const v = values.get(c.iso);
    // Sin datos (o cero): conserva el gris verdoso base del mapa (--land).
    c.el.style.fill = v ? RAMP[classOf(v)] : '';
  }
  return { values };
}

export function clearChoropleth(map: LoadedMap): void {
  for (const c of map.countries.values()) c.el.style.fill = '';
}

/** Contenido de la leyenda: lo comparten la de la página y la del export. */
export interface LegendInfo {
  title: string;
  ramp: readonly string[];
  labels: string[]; // mínimo, mediana y máximo
  note: string;
}

export function legendInfo(metric: Metric, ch: Choropleth, stats: StatsFile): LegendInfo {
  const sorted = [...ch.values.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const rows = [...ch.values.keys()].map((iso) => stats.countries[iso]);
  return {
    title: METRICS[metric].name,
    ramp: RAMP,
    labels: [sorted[0], median, sorted[sorted.length - 1]].map((v) => formatCompact(metric, v)),
    note: `cada color reúne un séptimo de los países · ${sourceLabel(metric, rows)}`,
  };
}

export function renderLegend(el: HTMLElement, info: LegendInfo): void {
  const title = document.createElement('div');
  title.className = 'legend-title';
  title.textContent = info.title;

  const bar = document.createElement('div');
  bar.className = 'legend-bar';
  for (const color of info.ramp) {
    const swatch = document.createElement('span');
    swatch.style.background = color;
    bar.appendChild(swatch);
  }

  const labels = document.createElement('div');
  labels.className = 'legend-labels';
  for (const text of info.labels) {
    const span = document.createElement('span');
    span.textContent = text;
    labels.appendChild(span);
  }

  const note = document.createElement('div');
  note.className = 'legend-source';
  note.textContent = info.note;

  el.replaceChildren(title, bar, labels, note);
  el.hidden = false;
}
