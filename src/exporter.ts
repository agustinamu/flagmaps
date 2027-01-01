// Export del mapa en versión clara apta para impresión:
// SVG vectorial (ideal para imprimir a cualquier tamaño) y PNG en alta resolución.
// Paleta propia, al margen del tema oscuro de la página: es para papel blanco. En
// modo datos viaja la rampa del choropleth tal cual; también se lee sobre blanco.
import type { LegendInfo } from './choropleth';

const PRINT_LAND = '#e9e5dc';
const PRINT_BORDER = '#8b8578';
const PRINT_OCEAN = '#ffffff';
const PRINT_INK = '#2a3732';
const PNG_SCALE = 5;
const SVG_NS = 'http://www.w3.org/2000/svg';
// Franja que se añade bajo el mapa para la leyenda (unidades del mapa).
const LEGEND_H = 64;

function el(name: string, attrs: Record<string, string | number>, text = ''): SVGElement {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  node.textContent = text;
  return node;
}

// Título y fuente a la izquierda; rampa con mínimo, mediana y máximo a la derecha.
function printLegend(info: LegendInfo, w: number, y: number): SVGElement {
  const g = el('g', { 'font-family': 'Archivo, Arial, sans-serif', fill: PRINT_INK });
  const pad = 20;
  const rampW = 300;
  const x = w - pad - rampW;
  g.append(
    el('text', { x: pad, y: y + 24, 'font-size': 18, 'font-weight': 700 }, info.title),
    el('text', { x: pad, y: y + 44, 'font-size': 9.5 }, info.note),
  );
  const step = rampW / info.ramp.length;
  info.ramp.forEach((color, i) =>
    g.append(el('rect', { x: x + i * step, y: y + 12, width: step, height: 12, fill: color })),
  );
  ['start', 'middle', 'end'].forEach((anchor, i) =>
    g.append(
      el(
        'text',
        { x: x + (i * rampW) / 2, y: y + 40, 'font-size': 11, 'text-anchor': anchor },
        info.labels[i],
      ),
    ),
  );
  return g;
}

function printClone(svg: SVGSVGElement, legend?: LegendInfo): SVGSVGElement {
  const clone = svg.cloneNode(true) as SVGSVGElement;

  // Encuadre completo original, sin el zoom/pan actual.
  const home = svg.dataset.homeViewbox;
  if (home) clone.setAttribute('viewBox', home);
  const [, , w, h] = (clone.getAttribute('viewBox') ?? '0 0 100 100').split(/\s+/).map(Number);
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

  // En el export el trazo vuelve a unidades del mapa: non-scaling-stroke
  // depende del tamaño de render y haría fronteras imprevisibles al rasterizar.
  for (const el of clone.querySelectorAll('[vector-effect]')) el.removeAttribute('vector-effect');

  // Fuera lo que solo sirve a la página interactiva (role, tabindex, aria-*).
  for (const el of [clone, ...clone.querySelectorAll('[role], [tabindex]')]) {
    for (const name of el.getAttributeNames()) {
      if (name === 'role' || name === 'tabindex' || name.startsWith('aria-')) {
        el.removeAttribute(name);
      }
    }
  }

  // El CSS de la página no viaja con el SVG: fijar estilos como atributos.
  const dataMode = svg.classList.contains('data-mode');
  for (const el of clone.querySelectorAll<SVGGraphicsElement>('.country, .land')) {
    if (dataMode) {
      // Export del choropleth: color de clase en el grupo, sin banderas debajo.
      const color = el.style.fill;
      for (const piece of el.querySelectorAll('path')) piece.style.fill = '';
      el.style.fill = '';
      el.setAttribute('fill', color || PRINT_LAND);
    } else if (!el.classList.contains('has-flag')) {
      el.setAttribute('fill', PRINT_LAND);
    }
    el.setAttribute('stroke', PRINT_BORDER);
    el.setAttribute('stroke-width', '0.3');
  }
  clone.querySelector('.sphere')?.setAttribute('fill', PRINT_OCEAN);
  clone.prepend(el('rect', { width: '100%', height: '100%', fill: PRINT_OCEAN }));
  if (legend) {
    clone.setAttribute('viewBox', `0 0 ${w} ${h + LEGEND_H}`);
    clone.setAttribute('height', String(h + LEGEND_H));
    clone.append(printLegend(legend, w, h));
  }
  return clone;
}

function download(blob: Blob, filename: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  // Revocar en el tick siguiente: en Firefox, revocar justo tras click() puede
  // cancelar la descarga antes de que arranque.
  const href = a.href;
  setTimeout(() => URL.revokeObjectURL(href));
}

function serialize(svg: SVGSVGElement): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}

export function exportSVG(svg: SVGSVGElement, name: string, legend?: LegendInfo): void {
  const text = serialize(printClone(svg, legend));
  download(new Blob([text], { type: 'image/svg+xml' }), `flagmap-${name}.svg`);
}

export async function exportPNG(
  svg: SVGSVGElement,
  name: string,
  legend?: LegendInfo,
): Promise<void> {
  const clone = printClone(svg, legend);
  const w = Number(clone.getAttribute('width'));
  const h = Number(clone.getAttribute('height'));

  const url = URL.createObjectURL(new Blob([serialize(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('No se pudo rasterizar el SVG'));
      img.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * PNG_SCALE);
    canvas.height = Math.round(h * PNG_SCALE);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas no disponible');
    ctx.fillStyle = PRINT_OCEAN;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No se pudo generar el PNG');
    download(blob, `flagmap-${name}.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}
